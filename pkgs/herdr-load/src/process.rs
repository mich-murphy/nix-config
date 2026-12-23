//! CPU and memory of a process and everything it started.

use std::io;

const ATTEMPTS: usize = 5;
const MAX_CHILDREN: usize = 16_384;

/// `cpu` includes finished children: macOS adds a child's time to its parent when the child is
/// reaped. Two exceptions, measured on macOS 27.3: it adds the time twice if the parent ignores
/// `SIGCHLD`, and `exec` resets the finished children's time to zero. `start` and `cpu` use the
/// same clock as [`Processes::now`].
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
    /// Processes kept changing mid-read, or could not be listed, so no total was reliable.
    Changing,
    Gone,
}

pub trait Processes {
    fn now(&self) -> u64;
    fn children(&mut self, pid: i32) -> io::Result<Vec<i32>>;
    fn usage(&mut self, pid: i32) -> io::Result<Usage>;
}

/// A process that exits mid-read may be missing from both its own entry and its parent's, and its
/// whole lifetime would then look like new work in the next reading. The same goes for children
/// that could not be listed. Start again instead, and also when a process is younger than the list
/// it came from, because its PID may have been reused.
pub fn read_tree(processes: &mut impl Processes, root: i32) -> Reading {
    'attempt: for _ in 0..ATTEMPTS {
        let mut pids = vec![(root, u64::MAX)];
        let mut total = Usage::default();
        let mut hidden = Vec::new();
        let mut next = 0;
        while let Some(&(pid, listed)) = pids.get(next) {
            next += 1;
            let now = processes.now();
            let Ok(children) = processes.children(pid) else {
                continue 'attempt;
            };
            match processes.usage(pid) {
                Ok(usage) if usage.start > listed => continue 'attempt,
                Ok(usage) => {
                    if pid == root {
                        total.start = usage.start;
                    }
                    total.cpu += usage.cpu;
                    total.memory += usage.memory;
                    for child in children {
                        if !pids.iter().any(|(pid, _)| *pid == child) {
                            pids.push((child, now));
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

/// Docker counts CPU time in nanoseconds, and macOS in ticks of [`Processes::now`].
pub fn ticks_from_nanos(nanos: u64) -> u64 {
    #[repr(C)]
    struct Timebase {
        numer: u32,
        denom: u32,
    }
    unsafe extern "C" {
        fn mach_timebase_info(info: *mut Timebase) -> i32;
    }
    let mut timebase = Timebase { numer: 1, denom: 1 };
    // SAFETY: `Timebase` has the layout of `mach_timebase_info_data_t`, and is writable.
    unsafe { mach_timebase_info(&raw mut timebase) };
    let ticks = u128::from(nanos) * u128::from(timebase.denom) / u128::from(timebase.numer);
    u64::try_from(ticks).unwrap_or(u64::MAX)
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
    /// This clock stops while the Mac sleeps, as CPU time does.
    fn now(&self) -> u64 {
        unsafe extern "C" {
            safe fn mach_absolute_time() -> u64;
        }
        mach_absolute_time()
    }

    /// macOS returns zero both for no children and for a failure. Only `errno` tells them apart.
    fn children(&mut self, pid: i32) -> io::Result<Vec<i32>> {
        let bytes = i32::try_from(size_of_val(self.buffer.as_slice())).unwrap_or(i32::MAX);
        // SAFETY: `__error` points to this thread's `errno`.
        unsafe { *libc::__error() = 0 };
        // SAFETY: the buffer is writable for `bytes` bytes.
        let count =
            unsafe { libc::proc_listchildpids(pid, self.buffer.as_mut_ptr().cast(), bytes) };
        let error = io::Error::last_os_error();
        if count <= 0 && error.raw_os_error() != Some(0) {
            return Err(error);
        }
        let count = usize::try_from(count).unwrap_or(0).min(MAX_CHILDREN);
        Ok(self.buffer[..count].to_vec())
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
