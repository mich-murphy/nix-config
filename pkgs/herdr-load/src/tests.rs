use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::{self, BufRead, BufReader, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use hegel::extras::serde_json as gj;
use hegel::{Database, Generator, Settings, TestCase, generators as gs};
use serde_json::{Value, json};

use crate::container::{Container, parse_list, parse_stats, read_containers, session_id};
use crate::process::{Processes, Reading, System, Usage, read_tree, ticks_from_nanos};
use crate::{
    GB, INTERVAL, MAX_REPLY, POLL, Session, TIMEOUT, label, parse_agents, parse_reply,
    parse_shell_pid, percent_of_mac, read_reply, refresh,
};

const SHELL: i32 = 100;
const STRANGER: i32 = 200;
const GIB: u64 = 1 << 30;

fn settings(cases: u64) -> Settings {
    Settings::new()
        .test_cases(cases)
        .seed(Some(5))
        .database(Database::Disabled)
}

struct Process {
    parent: i32,
    hidden: bool,
    usage: Usage,
}

/// Processes that fork, work and exit, including between the calls that make up one reading.
/// As on macOS, an exiting process adds its CPU time to its parent. PIDs are reused at once, except
/// for hidden processes: a hidden PID reused between two readings can't be detected, and macOS
/// works through all the other PIDs first.
struct World<'a> {
    tc: &'a TestCase,
    processes: BTreeMap<i32, Process>,
    next_pid: i32,
    clock: u64,
    allow_hidden: bool,
    disturbances: u32,
    readable_work: u64,
    all_work: u64,
}

impl<'a> World<'a> {
    fn new(tc: &'a TestCase, allow_hidden: bool) -> Self {
        let root = || Process {
            parent: 1,
            hidden: false,
            usage: Usage {
                start: 1,
                cpu: 0,
                memory: 10,
            },
        };
        Self {
            tc,
            processes: BTreeMap::from([(SHELL, root()), (STRANGER, root())]),
            next_pid: 10_000,
            clock: 1,
            allow_hidden,
            disturbances: 0,
            readable_work: 0,
            all_work: 0,
        }
    }

    fn change_many(&mut self) {
        for _ in 0..self.tc.draw(gs::integers::<u8>().max_value(25)) {
            self.change();
        }
    }

    fn change(&mut self) {
        let pids: Vec<i32> = self.processes.keys().copied().collect();
        let pid = self.tc.draw(gs::sampled_from(pids));
        match self.tc.draw(gs::integers::<u8>().max_value(2)) {
            0 => self.fork(pid),
            1 => self.work(pid),
            _ => self.exit(pid),
        }
    }

    fn fork(&mut self, parent: i32) {
        let hidden = self.allow_hidden && self.tc.draw(gs::booleans());
        let memory = self.tc.draw(gs::integers::<u64>().max_value(1000));
        self.clock += 1;
        let usage = Usage {
            start: self.clock,
            cpu: 0,
            memory,
        };
        let pid = if hidden {
            self.next_pid
        } else {
            let mut pids = 300..;
            pids.find(|pid| !self.processes.contains_key(pid)).unwrap()
        };
        self.processes.insert(
            pid,
            Process {
                parent,
                hidden,
                usage,
            },
        );
        self.next_pid += 1;
    }

    fn work(&mut self, pid: i32) {
        let amount = self.tc.draw(gs::integers::<u64>().max_value(1000));
        self.processes.get_mut(&pid).unwrap().usage.cpu += amount;
        let line = self.ancestry(pid);
        if line.contains(&SHELL) {
            self.all_work += amount;
            if line.iter().all(|pid| !self.processes[pid].hidden) {
                self.readable_work += amount;
            }
        }
    }

    fn exit(&mut self, pid: i32) {
        let has_children = self.processes.values().any(|process| process.parent == pid);
        if pid == SHELL || pid == STRANGER || has_children {
            return;
        }
        let process = self.processes.remove(&pid).unwrap();
        self.processes.get_mut(&process.parent).unwrap().usage.cpu += process.usage.cpu;
    }

    fn ancestry(&self, pid: i32) -> Vec<i32> {
        std::iter::successors(Some(pid), |pid| Some(self.processes.get(pid)?.parent))
            .take_while(|pid| self.processes.contains_key(pid))
            .collect()
    }

    fn disturbed(&mut self) -> bool {
        let disturbed = self.disturbances > 0 && self.tc.draw(gs::booleans());
        self.disturbances -= u32::from(disturbed);
        disturbed
    }

    fn maybe_change(&mut self) {
        if self.disturbed() {
            self.change();
        }
    }

    /// Fewer changes and failures than attempts, so a reading must always succeed.
    fn read_while_changing(&mut self, at: u64) -> Session {
        self.disturbances = 4;
        let session = self.read(at).0;
        self.disturbances = 0;
        session
    }

    fn read(&mut self, at: u64) -> (Session, u64) {
        let Reading::Tree { total, hidden } = read_tree(self, SHELL) else {
            panic!("no reading");
        };
        let session = Session {
            pid: SHELL,
            start: total.start,
            cpu: total.cpu,
            at,
            hidden,
            containers: Vec::new(),
        };
        (session, total.memory)
    }
}

impl Processes for World<'_> {
    fn now(&self) -> u64 {
        self.clock
    }

    fn children(&mut self, pid: i32) -> io::Result<Vec<i32>> {
        self.maybe_change();
        if self.disturbed() {
            return Err(io::Error::from_raw_os_error(libc::ENOMEM));
        }
        let children = self
            .processes
            .iter()
            .filter(|(_, child)| child.parent == pid);
        Ok(children.map(|(pid, _)| *pid).collect())
    }

    fn usage(&mut self, pid: i32) -> io::Result<Usage> {
        self.maybe_change();
        match self.processes.get(&pid) {
            None => Err(io::Error::from_raw_os_error(libc::ESRCH)),
            Some(process) if process.hidden => Err(io::Error::from_raw_os_error(libc::EPERM)),
            Some(process) => Ok(process.usage),
        }
    }
}

#[hegel::test(settings(2000))]
fn cpu_between_readings_is_exactly_the_work_done(tc: TestCase) {
    let mut world = World::new(&tc, false);
    world.change_many();
    let before = (world.read(0).0.cpu, world.all_work);
    world.change_many();
    let after = (world.read(1).0.cpu, world.all_work);
    assert_eq!(after.0 - before.0, after.1 - before.1);
}

#[hegel::test(settings(2000))]
fn memory_counts_each_process_in_the_tree_once(tc: TestCase) {
    let mut world = World::new(&tc, false);
    world.change_many();
    let pids: Vec<i32> = world.processes.keys().copied().collect();
    let expected: u64 = pids
        .iter()
        .filter(|pid| world.ancestry(**pid).contains(&SHELL))
        .map(|pid| world.processes[pid].usage.memory)
        .sum();
    assert_eq!(world.read(0).1, expected);
}

#[hegel::test(settings(5000))]
fn changes_during_a_reading_neither_lose_nor_invent_work(tc: TestCase) {
    let mut world = World::new(&tc, false);
    world.change_many();
    let before = world.all_work;
    let cpu = world.read_while_changing(0).cpu;
    assert!((before..=world.all_work).contains(&cpu));
}

#[hegel::test(settings(5000))]
fn hidden_processes_never_cause_a_spike(tc: TestCase) {
    const ELAPSED: u64 = 100_000;
    let mut world = World::new(&tc, true);
    world.change_many();
    let all_before = world.all_work;
    let previous = world.read_while_changing(0);
    let readable_before = world.readable_work;
    world.change_many();
    let least = world.readable_work - readable_before;
    let session = world.read_while_changing(ELAPSED);
    let most = world.all_work - all_before;
    let mut hidden_before = previous.hidden.iter();
    let hidden_exited = hidden_before.any(|pid| !session.hidden.contains(pid));
    let percent = session.percent_since(&previous, 1);
    assert_eq!(percent.is_none(), hidden_exited);
    if let Some(percent) = percent {
        let least = percent_of_mac(least, ELAPSED, 1);
        assert!((least..=percent_of_mac(most, ELAPSED, 1)).contains(&percent));
    }
}

#[hegel::test(settings(2000))]
fn percent_is_the_nearest_whole_share_of_all_cores(tc: TestCase) {
    let cores = tc.draw(gs::integers::<u64>().min_value(1).max_value(1024));
    let elapsed = tc.draw(
        gs::integers::<u64>()
            .min_value(1)
            .max_value(u64::MAX / cores),
    );
    let available = elapsed * cores;
    let used = tc.draw(gs::integers::<u64>().max_value(available));
    let shown = u128::from(percent_of_mac(used, elapsed, cores)) * u128::from(available);
    assert!((u128::from(used) * 100).abs_diff(shown) * 2 <= u128::from(available));
}

#[hegel::test(settings(2000))]
fn percent_never_exceeds_the_whole_mac(tc: TestCase) {
    let any = gs::integers::<u64>;
    assert!(percent_of_mac(tc.draw(any()), tc.draw(any()), tc.draw(any())) <= 100);
}

#[hegel::test(settings(2000))]
fn numbers_show_unless_both_are_quiet(tc: TestCase) {
    let percent = tc.draw(gs::integers::<u64>().max_value(100));
    let most = tc.draw(gs::sampled_from(vec![8 * GIB, u64::MAX]));
    let memory = tc.draw(gs::integers::<u64>().max_value(most));
    let displays_five_gb = u128::from(memory) * 20 >= GB * 99;
    let labelled = tc.draw(gs::booleans());
    let busy = percent >= 5 || (labelled && percent >= 3);
    assert_eq!(
        label(percent, memory, labelled).is_some(),
        busy || displays_five_gb
    );
}

#[hegel::test(settings(2000))]
fn shown_numbers_are_the_nearest_ones(tc: TestCase) {
    let percent = tc.draw(gs::integers::<u64>().max_value(100));
    let least = if percent < 5 { 5 * GIB } else { 0 };
    let memory = tc.draw(gs::integers::<u64>().min_value(least));
    let (cpu, ram) = label(percent, memory, tc.draw(gs::booleans())).unwrap();
    assert_eq!(cpu, format!("{percent}%"));
    let (whole, tenth) = ram.strip_suffix('G').unwrap().split_once('.').unwrap();
    assert_eq!(tenth.len(), 1);
    let tenths: u128 = format!("{whole}{tenth}").parse().unwrap();
    assert!((u128::from(memory) * 10).abs_diff(tenths * GB) * 2 <= GB);
}

#[test]
fn label_matches_the_chosen_format() {
    let shown =
        |percent, memory| label(percent, memory, false).map(|(cpu, ram)| format!("{cpu} {ram}"));
    assert_eq!(shown(39, GIB * 82 / 10).as_deref(), Some("39% 8.2G"));
    assert_eq!(shown(0, 5 * GIB).as_deref(), Some("0% 5.0G"));
    assert_eq!(shown(5, 0).as_deref(), Some("5% 0.0G"));
    assert_eq!(shown(4, GIB * 49 / 10), None);
}

#[hegel::test(settings(1000))]
fn malformed_agents_are_skipped_and_the_rest_kept(tc: TestCase) {
    let mut entries = Vec::new();
    let mut expected = Vec::new();
    for _ in 0..tc.draw(gs::integers::<u8>().max_value(8)) {
        let (pane, terminal) = (tc.draw(gs::text()), tc.draw(gs::text()));
        let mut entry = json!({ "pane_id": pane, "terminal_id": terminal });
        let field = tc.draw(gs::sampled_from(vec!["pane_id", "terminal_id"]));
        match tc.draw(gs::integers::<u8>().max_value(3)) {
            0 => entry = json!([tc.draw(gj::values())]),
            1 => drop(entry.as_object_mut().unwrap().remove(field)),
            2 => entry[field] = json!([tc.draw(gj::values())]),
            _ => expected.push((pane, terminal)),
        }
        entries.push(entry);
    }
    let found = parse_agents(&json!({ "agents": entries })).into_iter();
    let found: Vec<_> = found.map(|agent| (agent.pane, agent.terminal)).collect();
    assert_eq!(found, expected);
}

#[hegel::test(settings(2000))]
fn only_a_real_process_id_is_accepted(tc: TestCase) {
    let pid = tc.draw(gs::integers::<i64>());
    let near = tc.draw(gs::integers::<i64>().min_value(-3).max_value(3));
    for pid in [pid, near, i64::from(i32::MAX) + near] {
        let accepted = parse_shell_pid(&json!({ "process_info": { "shell_pid": pid } }));
        let valid = (2..=i64::from(i32::MAX)).contains(&pid);
        assert_eq!(accepted.map(i64::from), valid.then_some(pid));
    }
}

#[hegel::test(settings(2000))]
fn a_cut_off_reply_is_an_error(tc: TestCase) {
    let line = json!({ "id": "x", "result": tc.draw(gj::values()) }).to_string();
    let cut = tc.draw(gs::integers::<usize>().max_value(line.len() - 1));
    assert!(parse_reply("test", &line.as_bytes()[..cut]).is_err());
}

struct FakeHerdr {
    socket: PathBuf,
    reports: Arc<Mutex<Vec<Value>>>,
    requests: Arc<AtomicUsize>,
    server: Option<JoinHandle<()>>,
}

impl FakeHerdr {
    fn start(panes: &'static [&'static str]) -> Self {
        Self::start_broken(panes, "", Vec::new())
    }

    /// Lists `panes`, whose shell PIDs are their positions plus 10. Answers `method` with `broken`
    /// for the pane named `bad`.
    fn start_broken(panes: &'static [&'static str], method: &'static str, broken: Vec<u8>) -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let socket = std::env::temp_dir().join(format!("hl{}-{id}", std::process::id()));
        let _ = std::fs::remove_file(&socket);
        let listener = UnixListener::bind(&socket).unwrap();
        let reports = Arc::new(Mutex::new(Vec::new()));
        let log = Arc::clone(&reports);
        let requests = Arc::new(AtomicUsize::new(0));
        let count = Arc::clone(&requests);
        let server = thread::spawn(move || {
            let mut shown = HashMap::new();
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut line = String::new();
                BufReader::new(&stream).read_line(&mut line).unwrap();
                let Ok(request) = serde_json::from_str::<Value>(&line) else {
                    break;
                };
                count.fetch_add(1, Ordering::Relaxed);
                let params = &request["params"];
                let pane = params["pane_id"].as_str().unwrap_or_default();
                let result = match request["method"].as_str().unwrap() {
                    name if pane == "bad" && name == method => {
                        let _ = stream.write_all(&broken);
                        continue;
                    }
                    "agent.list" => {
                        let agents = panes.iter().map(|pane| {
                            json!({
                                "pane_id": pane,
                                "terminal_id": format!("{id}-{pane}"),
                                "tokens": shown.get(*pane),
                                "agent_session": { "value": transcript(pane) },
                            })
                        });
                        json!({ "agents": agents.collect::<Vec<_>>() })
                    }
                    "pane.process_info" => {
                        let pid = 10 + panes.iter().position(|name| *name == pane).unwrap();
                        json!({ "process_info": { "shell_pid": pid } })
                    }
                    _ => {
                        shown.insert(pane.to_owned(), params["tokens"].clone());
                        log.lock().unwrap().push(params.clone());
                        json!({ "type": "ok" })
                    }
                };
                let _ = writeln!(stream, "{}", json!({ "result": result }));
            }
        });
        Self {
            socket,
            reports,
            requests,
            server: Some(server),
        }
    }

    fn take_reports(&self) -> Vec<Value> {
        std::mem::take(&mut *self.reports.lock().unwrap())
    }
}

impl Drop for FakeHerdr {
    fn drop(&mut self) {
        let _ = UnixStream::connect(&self.socket).and_then(|mut stream| stream.write_all(b"\n"));
        let _ = self.server.take().unwrap().join();
        let _ = std::fs::remove_file(&self.socket);
    }
}

/// Every PID is a lone process with this usage.
struct Same(Usage);

impl Processes for Same {
    fn now(&self) -> u64 {
        self.0.start
    }

    fn children(&mut self, _: i32) -> io::Result<Vec<i32>> {
        Ok(Vec::new())
    }

    fn usage(&mut self, _: i32) -> io::Result<Usage> {
        Ok(self.0)
    }
}

const BIG: Usage = Usage {
    start: 1,
    cpu: 0,
    memory: 6 * GIB,
};

#[hegel::test(settings(200))]
fn a_bad_reply_for_one_session_does_not_stop_the_others(tc: TestCase) {
    let mut broken = tc.draw(gs::one_of([
        gs::binary().boxed(),
        gj::values()
            .map(|value| value.to_string().into_bytes())
            .boxed(),
        gj::values()
            .map(|value| json!({ "result": value }).to_string().into_bytes())
            .boxed(),
    ]));
    if tc.draw(gs::booleans()) {
        broken.push(b'\n');
    }
    let methods = vec!["pane.process_info", "pane.report_metadata"];
    let method = tc.draw(gs::sampled_from(methods));
    let herdr = FakeHerdr::start_broken(&["first", "bad", "last"], method, broken);
    let mut sessions = HashMap::new();
    for _ in 0..2 {
        let _ = refresh(&herdr.socket, 1, &mut Same(BIG), &[], &mut sessions);
    }
    let expected = ["first", "last"].map(|pane| {
        json!({
            "pane_id": pane,
            "source": "herdr-load",
            "tokens": { "cpu": "0%", "ram": "6.0G" },
            "ttl_ms": 35_000,
        })
    });
    assert_eq!(herdr.take_reports(), expected);
}

#[test]
fn a_reused_process_id_starts_again_without_a_reading() {
    let herdr = FakeHerdr::start(&["pane"]);
    let mut sessions = HashMap::new();
    let mut reports_after = |usage| {
        refresh(&herdr.socket, 1, &mut Same(usage), &[], &mut sessions).unwrap();
        herdr.take_reports().len()
    };
    let reused = Usage {
        start: 2,
        cpu: u64::MAX / 2,
        ..BIG
    };
    let seen = [BIG, BIG, reused, reused, reused].map(&mut reports_after);
    assert_eq!(seen, [0, 1, 0, 0, 1]);
}

#[test]
fn a_restarted_herdr_starts_every_session_again() {
    let mut sessions = HashMap::new();
    let mut reports_from_new_herdr = || {
        let herdr = FakeHerdr::start(&["pane"]);
        [(); 2].map(|()| {
            refresh(&herdr.socket, 1, &mut Same(BIG), &[], &mut sessions).unwrap();
            herdr.take_reports().len()
        })
    };
    assert_eq!(reports_from_new_herdr(), [0, 1]);
    assert_eq!(reports_from_new_herdr(), [0, 1]);
}

#[test]
fn numbers_are_removed_once_when_a_session_goes_quiet() {
    let herdr = FakeHerdr::start(&["pane"]);
    let mut sessions = HashMap::new();
    let mut tokens_after = |usage| {
        refresh(&herdr.socket, 1, &mut Same(usage), &[], &mut sessions).unwrap();
        let reports = herdr.take_reports();
        let tokens = reports.iter().map(|report| report["tokens"].clone());
        tokens.collect::<Vec<_>>()
    };
    let quiet = Usage { memory: GIB, ..BIG };
    let seen = [BIG, BIG, quiet, quiet].map(&mut tokens_after);
    let shown = json!({ "cpu": "0%", "ram": "6.0G" });
    let removed = json!({ "cpu": null, "ram": null });
    assert_eq!(seen, [vec![], vec![shown], vec![removed], vec![]]);
}

/// A lone process, which can't be listed at all while `failing`.
struct Flaky {
    now: u64,
    cpu: u64,
    failing: bool,
}

impl Processes for Flaky {
    fn now(&self) -> u64 {
        self.now
    }

    fn children(&mut self, _: i32) -> io::Result<Vec<i32>> {
        if self.failing {
            return Err(io::Error::from_raw_os_error(libc::ENOMEM));
        }
        Ok(Vec::new())
    }

    fn usage(&mut self, _: i32) -> io::Result<Usage> {
        Ok(Usage {
            cpu: self.cpu,
            memory: GIB,
            ..BIG
        })
    }
}

#[test]
fn a_failed_reading_is_skipped_and_the_next_covers_the_gap() {
    let herdr = FakeHerdr::start(&["pane"]);
    let mut sessions = HashMap::new();
    let readings = [(100, 50, false), (200, 90, true), (300, 150, false)];
    let seen = readings.map(|(now, cpu, failing)| {
        let mut system = Flaky { now, cpu, failing };
        refresh(&herdr.socket, 1, &mut system, &[], &mut sessions).unwrap();
        let reports = herdr.take_reports();
        let shown = reports.iter().map(|report| report["tokens"]["cpu"].clone());
        shown.collect::<Vec<_>>()
    });
    assert_eq!(seen, [vec![], vec![], vec![json!("50%")]]);
}

/// Works out the longest gap from the number of requests, because waiting for real would take half
/// a minute.
#[test]
fn labels_outlast_slow_replies_for_ten_sessions() {
    let herdr = FakeHerdr::start(&["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]);
    let mut sessions = HashMap::new();
    let longest_gap = [(); 3].map(|()| {
        let before = herdr.requests.load(Ordering::Relaxed);
        refresh(&herdr.socket, 1, &mut Same(BIG), &[], &mut sessions).unwrap();
        let requests = herdr.requests.load(Ordering::Relaxed) - before;
        INTERVAL + 2 * TIMEOUT + (TIMEOUT + POLL) * u32::try_from(requests).unwrap()
    });
    let longest_gap = longest_gap.into_iter().max().unwrap();
    let reports = herdr.take_reports();
    assert_eq!(reports.len(), 20);
    for report in reports {
        let expiry = Duration::from_millis(report["ttl_ms"].as_u64().unwrap());
        assert!(expiry > longest_gap, "{expiry:?} <= {longest_gap:?}");
    }
}

#[test]
fn numbers_appear_at_five_percent_and_stay_until_under_three() {
    let herdr = FakeHerdr::start(&["pane"]);
    let mut sessions = HashMap::new();
    let (mut now, mut cpu) = (0, 0);
    let seen = [0, 4, 5, 4, 3, 2, 4, 5].map(|percent| {
        now += 100;
        cpu += percent;
        let failing = false;
        let mut system = Flaky { now, cpu, failing };
        refresh(&herdr.socket, 1, &mut system, &[], &mut sessions).unwrap();
        let reports = herdr.take_reports();
        let shown = reports.iter().map(|report| report["tokens"]["cpu"].clone());
        shown.collect::<Vec<_>>()
    });
    let [five, four, three] = ["5%", "4%", "3%"].map(|cpu| vec![json!(cpu)]);
    let removed = vec![Value::Null];
    let blank = Vec::new;
    let expected = [
        blank(),
        blank(),
        five.clone(),
        four,
        three,
        removed,
        blank(),
        five,
    ];
    assert_eq!(seen, expected);
}

/// The shell's child exits just after it is listed, and a stranger takes its PID.
struct Replaced {
    listed: bool,
}

impl Processes for Replaced {
    fn now(&self) -> u64 {
        BIG.start
    }

    fn children(&mut self, pid: i32) -> io::Result<Vec<i32>> {
        let first = pid == SHELL && !self.listed;
        self.listed = true;
        Ok(if first { vec![STRANGER] } else { Vec::new() })
    }

    fn usage(&mut self, pid: i32) -> io::Result<Usage> {
        let start = BIG.start + u64::from(pid == STRANGER);
        Ok(Usage { start, ..BIG })
    }
}

#[test]
fn a_stranger_with_a_reused_process_id_is_not_counted() {
    let reading = read_tree(&mut Replaced { listed: false }, SHELL);
    let hidden = Vec::new();
    assert_eq!(reading, Reading::Tree { total: BIG, hidden });
}

/// macOS lists a traced process under both its debugger and its original parent.
struct Traced;

impl Processes for Traced {
    fn now(&self) -> u64 {
        BIG.start
    }

    fn children(&mut self, pid: i32) -> io::Result<Vec<i32>> {
        Ok(match pid {
            SHELL => vec![101, 102],
            101 => vec![102],
            _ => Vec::new(),
        })
    }

    fn usage(&mut self, _: i32) -> io::Result<Usage> {
        Ok(BIG)
    }
}

#[test]
fn a_process_listed_under_two_parents_counts_once() {
    let Reading::Tree { total, .. } = read_tree(&mut Traced, SHELL) else {
        panic!("no reading");
    };
    assert_eq!(total.memory, 3 * BIG.memory);
}

/// A child must not look younger than the list it came from, or no session would ever be read.
#[test]
fn macos_reports_a_real_child_on_the_same_clock() {
    let mut child = std::process::Command::new("sleep")
        .arg("60")
        .spawn()
        .unwrap();
    let mut system = System::new();
    let now = system.now();
    let own = i32::try_from(std::process::id()).unwrap();
    let pid = i32::try_from(child.id()).unwrap();
    let children = system.children(own).unwrap();
    // SAFETY: `__error` points to this thread's `errno`.
    unsafe { *libc::__error() = libc::EPERM };
    let grandchildren = system.children(pid);
    let (parent, usage) = (system.usage(own).unwrap(), system.usage(pid).unwrap());
    child.kill().unwrap();
    child.wait().unwrap();
    assert!(children.contains(&pid));
    assert_eq!(grandchildren.unwrap(), Vec::<i32>::new());
    assert!((parent.start..=now).contains(&usage.start));
}

fn connection() -> (UnixStream, UnixStream) {
    let (ours, theirs) = UnixStream::pair().unwrap();
    ours.set_read_timeout(Some(POLL)).unwrap();
    (ours, theirs)
}

#[hegel::test(settings(300))]
fn a_reply_split_anywhere_is_read_whole(tc: TestCase) {
    let text = tc
        .draw(gs::text())
        .repeat(tc.draw(gs::integers::<usize>().max_value(3000)));
    let line = format!("{}\n", json!({ "result": text })).into_bytes();
    let cut = gs::integers::<usize>().max_value(line.len());
    let mut cuts = tc.draw(gs::vecs(cut).max_size(10));
    cuts.extend([0, line.len()]);
    cuts.sort_unstable();
    let (mut ours, mut theirs) = connection();
    let sent = line.clone();
    let sender = thread::spawn(move || {
        for ends in cuts.windows(2) {
            theirs.write_all(&sent[ends[0]..ends[1]]).unwrap();
        }
    });
    let reply = read_reply(&mut ours, TIMEOUT).unwrap();
    sender.join().unwrap();
    assert_eq!(reply, line);
}

#[test]
fn a_reply_that_trickles_in_times_out() {
    let (mut ours, mut theirs) = connection();
    thread::spawn(move || {
        for _ in 0..500 {
            if theirs.write_all(b"x").is_err() {
                break;
            }
            thread::sleep(Duration::from_millis(10));
        }
    });
    let started = Instant::now();
    let error = read_reply(&mut ours, Duration::from_millis(200)).unwrap_err();
    assert_eq!(error.kind(), io::ErrorKind::TimedOut);
    assert!(started.elapsed() < Duration::from_secs(2));
}

#[test]
fn a_reply_that_ends_too_late_times_out() {
    let (mut ours, mut theirs) = connection();
    theirs.write_all(b"{}").unwrap();
    let sender = thread::spawn(move || {
        thread::sleep(Duration::from_secs(1));
        let _ = theirs.write_all(b"\n");
    });
    let error = read_reply(&mut ours, Duration::from_millis(200)).unwrap_err();
    assert_eq!(error.kind(), io::ErrorKind::TimedOut);
    sender.join().unwrap();
}

#[test]
fn an_oversized_reply_is_refused() {
    let (mut ours, mut theirs) = connection();
    thread::spawn(move || theirs.write_all(&vec![b'x'; 2 * MAX_REPLY]));
    let error = read_reply(&mut ours, Duration::from_secs(30)).unwrap_err();
    assert_eq!(error.kind(), io::ErrorKind::FileTooLarge);
}

#[test]
fn a_missing_herdr_is_an_error() {
    let socket = std::env::temp_dir().join("herdr-load-missing.sock");
    assert!(refresh(&socket, 1, &mut Same(BIG), &[], &mut HashMap::new()).is_err());
}

fn transcript(pane: &str) -> String {
    format!("/sessions/2026-12-20T23-32-01-401Z_id-{pane}.jsonl")
}

fn container(id: &str, pane: &str, cpu: u64, memory: u64) -> Container {
    Container {
        id: id.to_owned(),
        session: format!("id-{pane}"),
        cpu,
        memory,
    }
}

#[test]
fn a_session_is_known_by_its_id_or_either_transcript_name() {
    let id = "01a295cc-42f9-71f6-9afa-8b256f4b293c";
    let pi =
        format!("/Users/me/.pi/agent/sessions/--Users-me_x--/2026-12-20T23-32-01-401Z_{id}.jsonl");
    let claude = format!("/Users/me/.claude/projects/-Users-me_x/{id}.jsonl");
    for session in [id, &pi, &claude] {
        assert_eq!(session_id(session), Some(id));
    }
}

#[hegel::test(settings(2000))]
fn a_container_is_linked_only_by_the_folder_of_a_single_session(tc: TestCase) {
    let sessions = [
        "01a295cc-42f9-71f6-9afa-8b256f4b293c",
        "01a2a002-699c-735f-8bd7-1b968c3a9bb3",
    ];
    let mut list = Vec::new();
    let mut expected = Vec::new();
    for id in 0..tc.draw(gs::integers::<u8>().max_value(6)) {
        let mut seen = BTreeSet::new();
        let mut mounts = Vec::new();
        for _ in 0..tc.draw(gs::integers::<u8>().max_value(5)) {
            let session = tc.draw(gs::sampled_from(sessions.to_vec()));
            let (source, linked) = match tc.draw(gs::integers::<u8>().max_value(8)) {
                0 => (format!("/private/tmp/claude-501/-Users-me/{session}"), true),
                1 => (
                    format!("/tmp/claude-501/-Users-me/{session}/scratchpad/src"),
                    true,
                ),
                2 => ("/private/tmp/claude-501/-Users-me".to_owned(), false),
                3 => ("/private/tmp/claude-501/-Users-me/".to_owned(), false),
                4 => (format!("/private/tmp/pi-claude-501/x/{session}"), false),
                5 => (format!("/Users/me/claude-work/x/{session}"), false),
                6 => (format!("/Users/me/{session}/src"), false),
                7 => (String::new(), false),
                _ => (tc.draw(gs::text()).replace("/claude-", ""), false),
            };
            if linked {
                seen.insert(session);
            }
            mounts.push(json!({ "Source": source }));
        }
        list.push(json!({ "Id": id.to_string(), "Mounts": mounts }));
        if seen.len() == 1 {
            let session = seen.into_iter().next().unwrap();
            expected.push((id.to_string(), session.to_owned()));
        }
    }
    assert_eq!(parse_list(&json!(list)).unwrap(), expected);
}

#[hegel::test(settings(2000))]
fn unusable_readings_are_skipped_and_the_rest_kept(tc: TestCase) {
    let (mut linked, mut replies, mut expected) = (Vec::new(), Vec::new(), Vec::new());
    for id in 0..tc.draw(gs::integers::<u8>().max_value(6)) {
        let id = id.to_string();
        linked.push((id.clone(), "session".to_owned()));
        let (nanos, usage) = (tc.draw(gs::integers()), tc.draw(gs::integers::<u64>()));
        let cache = tc.draw(gs::integers::<u64>());
        let mut reply = json!({
            "id": id,
            "cpu_stats": { "cpu_usage": { "total_usage": nanos } },
            "memory_stats": { "usage": usage, "stats": { "inactive_file": cache } },
        });
        match tc.draw(gs::integers::<u8>().max_value(3)) {
            0 => reply = json!({ "message": format!("No such container: {id}") }),
            1 => reply["memory_stats"] = json!({}),
            _ => expected.push(Container {
                id,
                session: "session".to_owned(),
                cpu: ticks_from_nanos(nanos),
                memory: if cache > usage { usage } else { usage - cache },
            }),
        }
        let at = tc.draw(gs::integers::<usize>().max_value(replies.len()));
        replies.insert(at, reply);
    }
    assert_eq!(parse_stats(linked, &replies), expected);
}

/// `Instant` counts nanoseconds on the same clock.
#[test]
fn nanoseconds_convert_to_the_ticks_of_the_process_clock() {
    let system = System::new();
    let nanos = |instant: Instant| u64::try_from(instant.elapsed().as_nanos()).unwrap();
    let outer = Instant::now();
    let first = system.now();
    let inner = Instant::now();
    thread::sleep(Duration::from_millis(50));
    let least = ticks_from_nanos(nanos(inner));
    let ticks = system.now() - first;
    // One more tick, because both clocks round down.
    let most = ticks_from_nanos(nanos(outer)) + 1;
    assert!((least.saturating_sub(1)..=most).contains(&ticks));
}

#[test]
fn a_container_counts_for_its_own_session_from_its_second_reading() {
    let herdr = FakeHerdr::start(&["owner", "other"]);
    let mut sessions = HashMap::new();
    let old = |cpu| vec![container("old", "owner", cpu, 6 * GIB)];
    let both = |cpu, new| [old(cpu), vec![container("new", "owner", new, GIB)]].concat();
    // Each process uses 1% throughout.
    let readings = [
        old(1_000_000),
        old(1_000_040),
        both(1_000_060, 5_000_000),
        both(1_000_070, 5_000_030),
        Vec::new(),
        old(1_000_200),
        old(1_000_210),
    ];
    let mut now = 0;
    let seen = readings.map(|containers| {
        now += 100;
        let mut system = Flaky {
            now,
            cpu: now / 100,
            failing: false,
        };
        refresh(&herdr.socket, 1, &mut system, &containers, &mut sessions).unwrap();
        let reports = herdr.take_reports().into_iter();
        let shown = reports.map(|report| {
            let part = |name: &str| report["tokens"][name].as_str().unwrap_or("-").to_owned();
            let pane = report["pane_id"].as_str().unwrap();
            format!("{pane} {} {}", part("cpu"), part("ram"))
        });
        shown.collect::<Vec<_>>().join(", ")
    });
    let expected = [
        "",
        "owner 41% 7.0G",
        "owner 21% 8.0G",
        "owner 41% 8.0G",
        "owner - -",
        "owner 1% 7.0G",
        "owner 11% 7.0G",
    ];
    assert_eq!(seen, expected);
}

/// Answers each request for a path containing a key with that key's raw HTTP reply.
fn fake_docker(name: &str, replies: Vec<(&'static str, String)>) -> PathBuf {
    let socket = std::env::temp_dir().join(format!("hd{}-{name}", std::process::id()));
    let _ = std::fs::remove_file(&socket);
    let listener = UnixListener::bind(&socket).unwrap();
    thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
            let request = lines.next().unwrap().unwrap();
            while lines.next().is_some_and(|line| !line.unwrap().is_empty()) {}
            match replies.iter().find(|(path, _)| request.contains(path)) {
                Some((_, reply)) => stream.write_all(reply.as_bytes()).unwrap(),
                None => thread::sleep(Duration::from_secs(5)),
            }
        }
    });
    socket
}

fn http(status: &str, body: &Value) -> String {
    let body = body.to_string();
    let length = body.len();
    format!("HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {length}\r\n\r\n{body}")
}

fn linked_list(ids: &[&str]) -> String {
    let mounts = json!([{ "Source": "/private/tmp/claude-501/project/session/scratchpad" }]);
    let list = ids.iter().map(|id| json!({ "Id": id, "Mounts": mounts }));
    let body = json!(list.collect::<Vec<_>>()).to_string();
    // Docker sends the list in chunks.
    let (head, tail) = body.split_at(body.len() / 2);
    let chunks = [head, tail, ""].map(|part| format!("{:x}\r\n{part}\r\n", part.len()));
    let headers = "HTTP/1.1 200 OK\r\nConnection: close\r\nTransfer-Encoding: chunked";
    format!("{headers}\r\n\r\n{}", chunks.concat())
}

#[test]
fn a_container_that_exits_after_being_listed_does_not_stop_the_others() {
    let stats = |id| {
        let body = json!({
            "id": id,
            "cpu_stats": { "cpu_usage": { "total_usage": 1_000 } },
            "memory_stats": { "usage": 50, "stats": { "inactive_file": 20 } },
        });
        http("200 OK", &body)
    };
    let gone = http("404 Not Found", &json!({ "message": "No such container" }));
    let replies = vec![
        ("/containers/json", linked_list(&["first", "gone", "last"])),
        ("/first/stats?stream=false&one-shot=true", stats("first")),
        ("/gone/", gone),
        ("/last/stats?stream=false&one-shot=true", stats("last")),
    ];
    let socket = fake_docker("exits", replies);
    let found = read_containers(&socket, TIMEOUT).unwrap();
    let _ = std::fs::remove_file(&socket);
    let expected = ["first", "last"].map(|id| Container {
        id: id.to_owned(),
        session: "session".to_owned(),
        cpu: ticks_from_nanos(1_000),
        memory: 30,
    });
    assert_eq!(found, expected);
}

#[test]
fn a_docker_that_fails_or_hangs_is_an_error() {
    let missing = std::env::temp_dir().join("herdr-load-missing-docker.sock");
    assert!(read_containers(&missing, TIMEOUT).is_err());
    let error = http("500 Internal Server Error", &json!({ "message": "broken" }));
    let broken = fake_docker("broken", vec![("/containers/json", error)]);
    assert!(read_containers(&broken, TIMEOUT).is_err());
    let list = linked_list(&["stuck", "stuck-too"]);
    let hanging = fake_docker("hanging", vec![("/containers/json", list)]);
    let started = Instant::now();
    assert!(read_containers(&hanging, Duration::from_millis(300)).is_err());
    assert!(started.elapsed() < Duration::from_secs(2));
    for socket in [broken, hanging] {
        let _ = std::fs::remove_file(socket);
    }
}
