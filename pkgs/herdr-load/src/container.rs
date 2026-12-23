//! CPU and memory of the containers that mount an agent session's scratch folder.
//!
//! Containers run in a virtual machine, outside every session's process tree. A mounted scratch
//! folder is the only link back to a session, so containers without one are left out.

use std::io;
use std::path::Path;
use std::process::Command;
use std::time::Duration;

use serde_json::{Deserializer, Value};

use crate::process::ticks_from_nanos;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Container {
    pub id: String,
    /// ID of the session whose scratch folder it mounts.
    pub session: String,
    /// On the same clock as [`crate::process::Usage::cpu`].
    pub cpu: u64,
    pub memory: u64,
}

/// `timeout` applies to the list, and again to the first reading that fails.
pub fn read_containers(docker: &Path, timeout: Duration) -> io::Result<Vec<Container>> {
    let list = serde_json::from_slice(&get(docker, timeout, &["containers/json".to_owned()])?)?;
    let linked = parse_list(&list)?;
    if linked.is_empty() {
        return Ok(Vec::new());
    }
    let stats: Vec<String> = linked
        .iter()
        .map(|(id, _)| format!("containers/{id}/stats?stream=false&one-shot=true"))
        .collect();
    let replies = get(docker, timeout, &stats)?;
    let replies: Vec<Value> = Deserializer::from_slice(&replies)
        .into_iter()
        .collect::<Result<_, _>>()?;
    Ok(parse_stats(linked, &replies))
}

/// A container that has just exited gets an error reply, which must not stop the others, so HTTP
/// errors are not failures here.
fn get(docker: &Path, timeout: Duration, paths: &[String]) -> io::Result<Vec<u8>> {
    let output = Command::new("/usr/bin/curl")
        .args(["-q", "--silent", "--show-error", "--fail-early"])
        .args(["--max-time", &timeout.as_secs_f64().to_string()])
        .arg("--unix-socket")
        .arg(docker)
        .args(paths.iter().map(|path| format!("http://localhost/{path}")))
        .output()?;
    if output.status.success() {
        Ok(output.stdout)
    } else {
        let error = String::from_utf8_lossy(&output.stderr);
        Err(io::Error::other(format!("docker: {}", error.trim())))
    }
}

/// The IDs of each container and of the one session whose scratch folder it mounts. With two, there
/// is no telling which session it works for.
pub fn parse_list(list: &Value) -> io::Result<Vec<(String, String)>> {
    let Some(containers) = list.as_array() else {
        return Err(io::Error::other(format!("docker: {list}")));
    };
    let linked = containers.iter().filter_map(|container| {
        let mut sessions: Vec<&str> = container["Mounts"]
            .as_array()?
            .iter()
            .filter_map(|mount| scratch_owner(mount["Source"].as_str()?))
            .collect();
        sessions.dedup();
        let [session] = sessions[..] else {
            return None;
        };
        Some((container["Id"].as_str()?.to_owned(), session.to_owned()))
    });
    Ok(linked.collect())
}

/// Claude Code's scratch folders are `claude-<uid>/<project>/<session ID>`. The `pi-claude`
/// extension gives it Pi's session ID.
fn scratch_owner(source: &str) -> Option<&str> {
    let (_, rest) = source.split_once("/claude-")?;
    let mut parts = rest.split('/');
    parts.next()?.parse::<u32>().ok()?;
    parts.nth(1).filter(|session| !session.is_empty())
}

pub fn parse_stats(linked: Vec<(String, String)>, replies: &[Value]) -> Vec<Container> {
    let containers = linked.into_iter().filter_map(|(id, session)| {
        let stats = replies.iter().find(|reply| reply["id"] == *id)?;
        let memory = &stats["memory_stats"];
        let usage = memory["usage"].as_u64()?;
        // Leaves out the file cache, as `docker stats` does.
        let cache = memory["stats"]["inactive_file"].as_u64().unwrap_or(0);
        let nanos = stats["cpu_stats"]["cpu_usage"]["total_usage"].as_u64()?;
        Some(Container {
            id,
            session,
            cpu: ticks_from_nanos(nanos),
            memory: usage.checked_sub(cache).unwrap_or(usage),
        })
    });
    containers.collect()
}

/// Herdr identifies a session by its ID or its transcript, which Pi names `<time>_<ID>.jsonl` and
/// Claude Code `<ID>.jsonl`.
pub fn session_id(session: &str) -> Option<&str> {
    let name = Path::new(session).file_stem()?.to_str()?;
    Some(name.split_once('_').map_or(name, |(_, id)| id))
}
