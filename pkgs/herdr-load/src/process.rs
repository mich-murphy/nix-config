//! CPU and memory of a process and everything it started.

use std::io;

const ATTEMPTS: usize = 5;
const MAX_CHILDREN: usize = 16_384;

/// `cpu` includes finished children: macOS adds a child's time to its parent when the child is
/// reaped. Two exceptions, measured on macOS 27.3: it adds the time twice if the parent ignores
/// `SIGCHLD`, and `exec` resets the finished children's time to zero. `start` and `cpu` use the
/// same clock as [`now`].
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Usage {
    pub start: u64,
    pub cpu: u64,
    pub memory: u64,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Reading {
    /// `hidden` lists processes macOS won't let us read, such as `sudo`. What they start is not
    /// followed. When one exits, its parent is credited with its whole lifetime at once.
    Tree {
        total: Usage,
        hidden: Vec<i32>,
    },
    /// Processes kept exiting mid-read, so no total was consistent.
    Changing,
    Gone,
}

pub trait Processes {
    fn children(&mut self, pid: i32) -> Vec<i32>;
    fn usage(&mut self, pid: i32) -> io::Result<Usage>;
}

/// A process that exits mid-read may be missing from both its own entry and its parent's, and its
/// whole lifetime would then look like new work in the next reading. Start again instead.
pub fn read_tree(processes: &mut impl Processes, root: i32) -> Reading {
    'attempt: for _ in 0..ATTEMPTS {
        let mut pids = vec![root];
        let mut total = Usage::default();
        let mut hidden = Vec::new();
        let mut next = 0;
        while let Some(&pid) = pids.get(next) {
            next += 1;
            let children = processes.children(pid);
            match processes.usage(pid) {
                Ok(usage) => {
                    if pid == root {
                        total.start = usage.start;
                    }
                    total.cpu += usage.cpu;
                    total.memory += usage.memory;
                    for child in children {
                        if !pids.contains(&child) {
                            pids.push(child);
                        }
                    }
                }
                Err(_) if pid == root => return Reading::Gone,
                Err(error) if error.raw_os_error() == Some(libc::EPERM) => hidden.push(pid),
                Err(_) => continue 'attempt,
            }
        }
        return Reading::Tree { total, hidden };
    }
    Reading::Changing
}

pub struct System {
    buffer: Vec<libc::pid_t>,
}

impl System {
    pub fn new() -> Self {
        Self {
            buffer: vec![0; MAX_CHILDREN],
        }
    }
}

impl Processes for System {
    fn children(&mut self, pid: i32) -> Vec<i32> {
        let bytes = i32::try_from(size_of_val(self.buffer.as_slice())).unwrap_or(i32::MAX);
        // SAFETY: the buffer is writable for `bytes` bytes.
        let count =
            unsafe { libc::proc_listchildpids(pid, self.buffer.as_mut_ptr().cast(), bytes) };
        let count = usize::try_from(count).unwrap_or(0).min(MAX_CHILDREN);
        self.buffer[..count].to_vec()
    }

    fn usage(&mut self, pid: i32) -> io::Result<Usage> {
        // SAFETY: the struct holds only integers, so all zeroes is a valid value.
        let mut info: libc::rusage_info_v4 = unsafe { std::mem::zeroed() };
        // SAFETY: `RUSAGE_INFO_V4` makes the kernel write exactly one `rusage_info_v4`.
        let status =
            unsafe { libc::proc_pid_rusage(pid, libc::RUSAGE_INFO_V4, (&raw mut info).cast()) };
        if status != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(Usage {
            start: info.ri_proc_start_abstime,
            cpu: info.ri_user_time
                + info.ri_system_time
                + info.ri_child_user_time
                + info.ri_child_system_time,
            memory: info.ri_phys_footprint,
        })
    }
}

/// The clock that `proc_pid_rusage` counts in. It stops while the Mac sleeps, as CPU time does.
pub fn now() -> u64 {
    unsafe extern "C" {
        safe fn mach_absolute_time() -> u64;
    }
    mach_absolute_time()
}
