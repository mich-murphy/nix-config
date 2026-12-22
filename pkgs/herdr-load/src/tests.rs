use std::collections::{BTreeMap, HashMap};
use std::io::{self, BufRead, BufReader, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

use hegel::extras::serde_json as gj;
use hegel::{Database, Generator, Settings, TestCase, generators as gs};
use serde_json::{Value, json};

use crate::process::{Processes, Reading, Usage, read_tree};
use crate::{
    GB, Session, label, parse_agents, parse_reply, parse_shell_pid, percent_of_mac, refresh,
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
/// As on macOS, an exiting process adds its CPU time to its parent.
struct World<'a> {
    tc: &'a TestCase,
    processes: BTreeMap<i32, Process>,
    next_pid: i32,
    allow_hidden: bool,
    changes_during_reads: u32,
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
            next_pid: 300,
            allow_hidden,
            changes_during_reads: 0,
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
        let usage = Usage {
            start: 2,
            cpu: 0,
            memory,
        };
        self.processes.insert(
            self.next_pid,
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

    fn maybe_change(&mut self) {
        if self.changes_during_reads > 0 && self.tc.draw(gs::booleans()) {
            self.changes_during_reads -= 1;
            self.change();
        }
    }

    /// Fewer changes than attempts, so a reading must always succeed.
    fn read_while_changing(&mut self, at: u64) -> Session {
        self.changes_during_reads = 4;
        let session = self.read(at).0;
        self.changes_during_reads = 0;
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
        };
        (session, total.memory)
    }
}

impl Processes for World<'_> {
    fn children(&mut self, pid: i32) -> Vec<i32> {
        self.maybe_change();
        let children = self
            .processes
            .iter()
            .filter(|(_, child)| child.parent == pid);
        children.map(|(pid, _)| *pid).collect()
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
    match session.percent_since(&previous, 1) {
        Some(percent) => {
            let least = percent_of_mac(least, ELAPSED, 1);
            assert!((least..=percent_of_mac(most, ELAPSED, 1)).contains(&percent));
        }
        None => assert!(
            previous
                .hidden
                .iter()
                .any(|pid| !session.hidden.contains(pid))
        ),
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
    let memory = tc.draw(gs::integers::<u64>().max_value(64 * GIB));
    let displays_five_gb = u128::from(memory) * 20 >= GB * 99;
    assert_eq!(
        label(percent, memory).is_some(),
        percent >= 5 || displays_five_gb
    );
}

#[hegel::test(settings(2000))]
fn shown_numbers_are_the_nearest_ones(tc: TestCase) {
    let percent = tc.draw(gs::integers::<u64>().min_value(5).max_value(100));
    let memory = tc.draw(gs::integers::<u64>());
    let (cpu, ram) = label(percent, memory).unwrap();
    assert_eq!(cpu, format!("{percent}%"));
    let (whole, tenth) = ram.strip_suffix('G').unwrap().split_once('.').unwrap();
    assert_eq!(tenth.len(), 1);
    let tenths: u128 = format!("{whole}{tenth}").parse().unwrap();
    assert!((u128::from(memory) * 10).abs_diff(tenths * GB) * 2 <= GB);
}

#[test]
fn label_matches_the_chosen_format() {
    let shown = |percent, memory| label(percent, memory).map(|(cpu, ram)| format!("{cpu} {ram}"));
    assert_eq!(shown(39, GIB * 82 / 10).as_deref(), Some("39% 8.2G"));
    assert_eq!(shown(0, 5 * GIB).as_deref(), Some("0% 5.0G"));
    assert_eq!(shown(5, 0).as_deref(), Some("5% 0.0G"));
    assert_eq!(shown(4, GIB * 49 / 10), None);
}

#[hegel::test(settings(1000))]
fn malformed_agents_are_skipped_and_the_rest_kept(tc: TestCase) {
    let mut entries = tc.draw(gs::vecs(gj::values()).max_size(5));
    let panes = tc.draw(gs::vecs(gs::text()).max_size(5));
    for pane in &panes {
        let at = tc.draw(gs::integers::<usize>().max_value(entries.len()));
        entries.insert(at, json!({ "pane_id": pane, "terminal_id": "t" }));
    }
    let expected: Vec<String> = entries
        .iter()
        .filter_map(|entry| Some(entry.get("pane_id")?.as_str()?.to_owned()))
        .collect();
    let found = parse_agents(&json!({ "agents": entries }));
    let found: Vec<String> = found.into_iter().map(|agent| agent.pane).collect();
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
    server: Option<JoinHandle<()>>,
}

impl FakeHerdr {
    /// Lists `panes`, whose shell PIDs are their positions plus 10. `broken` replies for the pane
    /// named `bad`.
    fn start(panes: &'static [&'static str], broken: Vec<u8>) -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let socket = std::env::temp_dir().join(format!("hl{}-{id}", std::process::id()));
        let _ = std::fs::remove_file(&socket);
        let listener = UnixListener::bind(&socket).unwrap();
        let reports = Arc::new(Mutex::new(Vec::new()));
        let log = Arc::clone(&reports);
        let server = thread::spawn(move || {
            let mut shown = HashMap::new();
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut line = String::new();
                BufReader::new(&stream).read_line(&mut line).unwrap();
                let Ok(request) = serde_json::from_str::<Value>(&line) else {
                    break;
                };
                let params = &request["params"];
                let pane = params["pane_id"].as_str().unwrap_or_default();
                let result = match request["method"].as_str().unwrap() {
                    _ if pane == "bad" => {
                        let _ = stream.write_all(&broken);
                        continue;
                    }
                    "agent.list" => {
                        let agents = panes.iter().map(|pane| {
                            json!({
                                "pane_id": pane,
                                "terminal_id": format!("{id}-{pane}"),
                                "tokens": shown.get(*pane),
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
    fn children(&mut self, _: i32) -> Vec<i32> {
        Vec::new()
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
    let herdr = FakeHerdr::start(&["first", "bad", "last"], broken);
    let mut sessions = HashMap::new();
    for _ in 0..2 {
        let _ = refresh(&herdr.socket, 1, &mut Same(BIG), &mut sessions);
    }
    let reports = herdr.take_reports();
    let labels: Vec<_> = reports
        .iter()
        .map(|report| (report["pane_id"].as_str(), report["tokens"]["ram"].as_str()))
        .collect();
    let expected = [(Some("first"), Some("6.0G")), (Some("last"), Some("6.0G"))];
    assert_eq!(labels, expected);
}

#[test]
fn a_reused_process_id_starts_again_without_a_reading() {
    let herdr = FakeHerdr::start(&["pane"], Vec::new());
    let mut sessions = HashMap::new();
    let mut reports_after = |usage| {
        refresh(&herdr.socket, 1, &mut Same(usage), &mut sessions).unwrap();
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
        let herdr = FakeHerdr::start(&["pane"], Vec::new());
        [(); 2].map(|()| {
            refresh(&herdr.socket, 1, &mut Same(BIG), &mut sessions).unwrap();
            herdr.take_reports().len()
        })
    };
    assert_eq!(reports_from_new_herdr(), [0, 1]);
    assert_eq!(reports_from_new_herdr(), [0, 1]);
}

#[test]
fn numbers_are_removed_once_when_a_session_goes_quiet() {
    let herdr = FakeHerdr::start(&["pane"], Vec::new());
    let mut sessions = HashMap::new();
    let mut tokens_after = |usage| {
        refresh(&herdr.socket, 1, &mut Same(usage), &mut sessions).unwrap();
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

/// macOS lists a traced process under both its debugger and its original parent.
struct Traced;

impl Processes for Traced {
    fn children(&mut self, pid: i32) -> Vec<i32> {
        match pid {
            SHELL => vec![101, 102],
            101 => vec![102],
            _ => Vec::new(),
        }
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

#[test]
fn a_missing_herdr_is_an_error() {
    let socket = std::env::temp_dir().join("herdr-load-missing.sock");
    assert!(refresh(&socket, 1, &mut Same(BIG), &mut HashMap::new()).is_err());
}
