//! Shows each agent session's CPU and RAM in Herdr's sidebar, as the `$cpu` and `$ram` tokens.
//! Counts the session's processes, and the containers that can be linked to it.

mod container;
mod process;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use std::{env, thread};

use container::{Container, read_containers, session_id};
use process::{Processes, Reading, System, read_tree};
use serde_json::{Value, json};

const INTERVAL: Duration = Duration::from_secs(5);
const TIMEOUT: Duration = Duration::from_secs(2);
const POLL: Duration = Duration::from_millis(100);
const MAX_REPLY: usize = 1 << 24;
/// Longer than the gap between two updates when Herdr takes the whole [`TIMEOUT`] to answer each
/// request for ten sessions, and Docker takes it twice.
const EXPIRY_MS: u64 = 35_000;
const SHOW_PERCENT: u64 = 5;
const HIDE_PERCENT: u64 = 3;
const QUIET_TENTHS_OF_GB: u64 = 50;
const GB: u128 = 1 << 30;

struct Agent {
    /// Unlike `pane`, never reused when Herdr restarts.
    terminal: String,
    pane: String,
    labelled: bool,
    /// The agent's own ID for this session, which links containers to it.
    session: Option<String>,
}

struct Session {
    pid: i32,
    start: u64,
    cpu: u64,
    at: u64,
    hidden: Vec<i32>,
    containers: Vec<Container>,
}

impl Session {
    /// Unknown when a hidden process has exited: its whole lifetime was just added to `cpu`.
    fn percent_since(&self, previous: &Self, cores: u64) -> Option<u64> {
        let used = self.cpu.saturating_sub(previous.cpu) + self.container_cpu_since(previous);
        let elapsed = self.at.saturating_sub(previous.at);
        previous
            .hidden
            .iter()
            .all(|pid| self.hidden.contains(pid))
            .then(|| percent_of_mac(used, elapsed, cores))
    }

    /// A container counts from its second reading. One that is missing from `previous` may be old,
    /// if Docker failed to answer then, and its whole lifetime would look like new work.
    fn container_cpu_since(&self, previous: &Self) -> u64 {
        let used = self.containers.iter().filter_map(|container| {
            let mut before = previous.containers.iter();
            let before = before.find(|before| before.id == container.id)?;
            Some(container.cpu.saturating_sub(before.cpu))
        });
        used.sum()
    }
}

fn main() {
    let mut sockets = env::args_os().skip(1).map(PathBuf::from);
    let (Some(socket), Some(docker)) = (sockets.next(), sockets.next()) else {
        eprintln!("usage: herdr-load <herdr-socket> <docker-socket>");
        std::process::exit(2);
    };
    let cores = thread::available_parallelism().expect("core count").get() as u64;
    let mut system = System::new();
    let mut sessions = HashMap::new();
    let mut last_error = String::new();
    loop {
        let (containers, docker_error) = match read_containers(&docker, TIMEOUT) {
            Ok(containers) => (containers, None),
            Err(error) => (Vec::new(), Some(error)),
        };
        let error = refresh(&socket, cores, &mut system, &containers, &mut sessions)
            .err()
            .or(docker_error)
            .map_or_else(String::new, |error| error.to_string());
        if !error.is_empty() && error != last_error {
            eprintln!("{error}");
        }
        last_error = error;
        thread::sleep(INTERVAL);
    }
}

fn refresh(
    socket: &Path,
    cores: u64,
    system: &mut impl Processes,
    containers: &[Container],
    sessions: &mut HashMap<String, Session>,
) -> io::Result<()> {
    let agents = parse_agents(&request(socket, "agent.list", &json!({}))?);
    sessions.retain(|terminal, _| agents.iter().any(|agent| agent.terminal == *terminal));
    let mut result = Ok(());
    for agent in &agents {
        if let Err(error) = refresh_agent(socket, cores, system, containers, sessions, agent) {
            result = Err(error);
        }
    }
    result
}

fn refresh_agent(
    socket: &Path,
    cores: u64,
    system: &mut impl Processes,
    containers: &[Container],
    sessions: &mut HashMap<String, Session>,
    agent: &Agent,
) -> io::Result<()> {
    let pane = &agent.pane;
    let previous = sessions.get(&agent.terminal);
    let pid = if let Some(session) = previous {
        session.pid
    } else {
        let reply = request(socket, "pane.process_info", &json!({ "pane_id": pane }))?;
        let Some(pid) = parse_shell_pid(&reply) else {
            return Ok(());
        };
        pid
    };
    let at = system.now();
    let (total, hidden) = match read_tree(system, pid) {
        Reading::Tree { total, hidden }
            if previous.is_none_or(|session| session.start == total.start) =>
        {
            (total, hidden)
        }
        Reading::Changing => return Ok(()),
        Reading::Tree { .. } | Reading::Gone => {
            sessions.remove(&agent.terminal);
            return Ok(());
        }
    };
    let containers: Vec<Container> = containers
        .iter()
        .filter(|container| agent.session.as_ref() == Some(&container.session))
        .cloned()
        .collect();
    let memory = total.memory + containers.iter().map(|it| it.memory).sum::<u64>();
    let session = Session {
        pid,
        start: total.start,
        cpu: total.cpu,
        at,
        hidden,
        containers,
    };
    let percent = previous.and_then(|previous| session.percent_since(previous, cores));
    sessions.insert(agent.terminal.clone(), session);
    let Some(percent) = percent else {
        return Ok(());
    };
    let tokens = match label(percent, memory, agent.labelled) {
        Some((cpu, ram)) => json!({ "cpu": cpu, "ram": ram }),
        None if agent.labelled => json!({ "cpu": null, "ram": null }),
        None => return Ok(()),
    };
    let report = json!({
        "pane_id": pane,
        "source": "herdr-load",
        "tokens": tokens,
        "ttl_ms": EXPIRY_MS,
    });
    request(socket, "pane.report_metadata", &report).map(drop)
}

fn percent_of_mac(used: u64, elapsed: u64, cores: u64) -> u64 {
    let available = (u128::from(elapsed) * u128::from(cores)).max(1);
    let percent = (u128::from(used) * 100 + available / 2) / available;
    u64::try_from(percent).unwrap_or(u64::MAX).min(100)
}

/// Nothing for a quiet session: one that would show both under 5% and under 5.0G. Once `labelled`,
/// it must drop under 3% instead, so that a session hovering around 5% doesn't flicker.
fn label(percent: u64, memory: u64, labelled: bool) -> Option<(String, String)> {
    let quiet_percent = if labelled { HIDE_PERCENT } else { SHOW_PERCENT };
    let tenths = u64::try_from((u128::from(memory) * 10 + GB / 2) / GB).unwrap_or(u64::MAX);
    (percent >= quiet_percent || tenths >= QUIET_TENTHS_OF_GB).then(|| {
        (
            format!("{percent}%"),
            format!("{}.{}G", tenths / 10, tenths % 10),
        )
    })
}

fn parse_agents(result: &Value) -> Vec<Agent> {
    let agents = result["agents"].as_array().map_or(&[][..], Vec::as_slice);
    agents
        .iter()
        .filter_map(|agent| {
            let tokens = &agent["tokens"];
            Some(Agent {
                terminal: agent["terminal_id"].as_str()?.to_owned(),
                pane: agent["pane_id"].as_str()?.to_owned(),
                labelled: tokens["cpu"].is_string() || tokens["ram"].is_string(),
                session: agent["agent_session"]["value"]
                    .as_str()
                    .and_then(session_id)
                    .map(str::to_owned),
            })
        })
        .collect()
}

fn parse_shell_pid(result: &Value) -> Option<i32> {
    let pid = result["process_info"]["shell_pid"].as_i64()?;
    i32::try_from(pid).ok().filter(|pid| *pid > 1)
}

/// Herdr answers one request per connection, with one line of JSON.
fn request(socket: &Path, method: &str, params: &Value) -> io::Result<Value> {
    let mut stream = UnixStream::connect(socket)?;
    stream.set_read_timeout(Some(POLL))?;
    stream.set_write_timeout(Some(TIMEOUT))?;
    let body = json!({ "id": "herdr-load", "method": method, "params": params });
    stream.write_all(format!("{body}\n").as_bytes())?;
    parse_reply(method, &read_reply(&mut stream, TIMEOUT)?)
}

/// `timeout` covers the whole reply, so one that trickles in can't stall every session. The stream's
/// own read timeout must be [`POLL`], so that the deadline is checked that often. It is set before
/// the request because macOS refuses to set one after Herdr hangs up.
fn read_reply(stream: &mut UnixStream, timeout: Duration) -> io::Result<Vec<u8>> {
    let deadline = Instant::now() + timeout;
    let mut reply = Vec::new();
    let mut chunk = [0; 16 * 1024];
    while !reply.ends_with(b"\n") {
        if Instant::now() >= deadline {
            return Err(io::ErrorKind::TimedOut.into());
        }
        let count = match stream.read(&mut chunk) {
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => continue,
            result => result?,
        };
        if count == 0 {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        reply.extend_from_slice(&chunk[..count]);
        if reply.len() > MAX_REPLY {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
    }
    Ok(reply)
}

fn parse_reply(method: &str, line: &[u8]) -> io::Result<Value> {
    let mut reply: Value = serde_json::from_slice(line)?;
    match reply.get_mut("result") {
        Some(result) => Ok(result.take()),
        None => Err(io::Error::other(format!("{method}: {}", reply["error"]))),
    }
}
