//! The pseudo-terminal on Unix: `openpty`, the program leading a new session with the terminal as its controlling
//! terminal, and the master side polled for reads and writes.

use super::{Foreground, PtyRequest, Started};
use crate::errors::Failure;
use serde_json::Value;
use std::fs::File;
use std::io::{self, Read, Write};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::os::unix::process::CommandExt;
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

/// The terminal: its master side and the program leading its session.
pub struct Pty {
    master: Arc<File>,
    /// The program's process id, which is also its process group's (it leads the terminal's session).
    pid: u32,
}

/// The terminal's output, read on a thread of its own.
pub struct Reader(Arc<File>);

/// The terminal's input, written on a thread of its own.
pub struct Writer(Arc<File>);

/// Start the request's program in a new terminal of its size.
pub fn spawn(request: &PtyRequest) -> Result<Started, Failure> {
    let failed = |error: io::Error| Failure::new("spawn_error", error.to_string());
    let (master, child) = open(request).map_err(failed)?;
    let master = Arc::new(master);
    let group = crate::sys::group(&child);
    Ok(Started {
        pty: Pty {
            master: master.clone(),
            pid: child.id(),
        },
        reader: Reader(master.clone()),
        writer: Writer(master),
        child,
        group,
    })
}

impl Pty {
    /// Change the terminal's size; the program receives `SIGWINCH`.
    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), Failure> {
        let size = winsize(cols, rows);
        // SAFETY: TIOCSWINSZ reads one winsize from a valid pointer.
        check(unsafe { libc::ioctl(self.master.as_raw_fd(), libc::TIOCSWINSZ as _, &size) })
            .map_err(|error| Failure::io(&error, "ioctl", "pty"))?;
        Ok(())
    }

    /// The terminal's foreground process group when it is not the program's own.
    pub fn foreground(&self) -> Result<Option<Foreground>, Failure> {
        // SAFETY: tcgetpgrp on a descriptor the terminal owns.
        let group = unsafe { libc::tcgetpgrp(self.master.as_raw_fd()) };
        if group < 0 {
            return Err(Failure::io(&io::Error::last_os_error(), "tcgetpgrp", "pty"));
        }
        if group == 0 || group as u32 == self.pid {
            return Ok(None);
        }
        Ok(Some(Foreground {
            pid: group as u32,
            name: process_name(group),
        }))
    }
}

impl Reader {
    /// Read until the terminal closes (Linux reports `EIO` once no program holds it), `on_data` returns false, or
    /// `stop` is set.
    pub fn read(self, stop: &AtomicBool, mut on_data: impl FnMut(&[u8]) -> bool) {
        let master = &*self.0;
        let mut buffer = vec![0u8; 64 * 1024];
        while !stop.load(Ordering::SeqCst) {
            match poll(master.as_raw_fd(), libc::POLLIN) {
                Ok(false) => continue,
                Ok(true) => {}
                Err(_) => return,
            }
            match (&*master).read(&mut buffer) {
                Ok(0) => return,
                Ok(read) => {
                    if !on_data(&buffer[..read]) {
                        return;
                    }
                }
                Err(error)
                    if matches!(
                        error.kind(),
                        io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted
                    ) => {}
                Err(_) => return,
            }
        }
    }
}

impl Writer {
    /// Write all of `bytes`, waiting while the program does not read its input; false once the terminal is gone or
    /// `stop` is set.
    pub fn write_all(&mut self, mut bytes: &[u8], stop: &AtomicBool) -> bool {
        let master = &*self.0;
        while !bytes.is_empty() {
            if stop.load(Ordering::SeqCst) {
                return false;
            }
            match (&*master).write(bytes) {
                Ok(0) => return false,
                Ok(written) => bytes = &bytes[written..],
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                    if poll(master.as_raw_fd(), libc::POLLOUT).is_err() {
                        return false;
                    }
                }
                Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
                Err(_) => return false,
            }
        }
        true
    }
}

fn check(result: libc::c_int) -> io::Result<libc::c_int> {
    if result < 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(result)
    }
}

fn winsize(cols: u16, rows: u16) -> libc::winsize {
    libc::winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    }
}

/// A process's name, if it still runs and the system tells.
#[cfg(target_vendor = "apple")]
fn process_name(pid: libc::pid_t) -> Option<String> {
    let mut buffer = [0u8; 256];
    // SAFETY: proc_name writes at most `buffer.len()` bytes and returns how many.
    let length = unsafe { libc::proc_name(pid, buffer.as_mut_ptr().cast(), buffer.len() as u32) };
    (length > 0).then(|| String::from_utf8_lossy(&buffer[..length as usize]).into_owned())
}

#[cfg(any(target_os = "linux", target_os = "android"))]
fn process_name(pid: libc::pid_t) -> Option<String> {
    let name = std::fs::read_to_string(format!("/proc/{pid}/comm")).ok()?;
    Some(name.trim_end().to_string()).filter(|name| !name.is_empty())
}

#[cfg(not(any(target_vendor = "apple", target_os = "linux", target_os = "android")))]
fn process_name(_pid: libc::pid_t) -> Option<String> {
    None
}

fn cloexec(fd: libc::c_int) -> io::Result<()> {
    // SAFETY: fcntl on a descriptor this function's caller owns.
    unsafe {
        let flags = check(libc::fcntl(fd, libc::F_GETFD))?;
        check(libc::fcntl(fd, libc::F_SETFD, flags | libc::FD_CLOEXEC))?;
    }
    Ok(())
}

/// The program to run: `argv`, or the user's shell as a login shell (`-` before its name, as `login` does).
fn command(request: &PtyRequest) -> Command {
    match &request.argv {
        Some(argv) => {
            let mut command = Command::new(&argv[0]);
            command.args(&argv[1..]);
            command
        }
        None => {
            let shell = request
                .env
                .get("SHELL")
                .and_then(Value::as_str)
                .map(str::to_string)
                .or_else(|| std::env::var("SHELL").ok())
                .filter(|shell| !shell.is_empty() && crate::sys::path_exists(shell))
                .unwrap_or_else(|| "/bin/sh".into());
            let name = shell.rsplit('/').next().unwrap_or("sh").to_string();
            let mut command = Command::new(&shell);
            command.arg0(format!("-{name}"));
            command
        }
    }
}

/// Open the terminal and start the program in it; the master side, non-blocking.
fn open(request: &PtyRequest) -> io::Result<(File, std::process::Child)> {
    let mut master: libc::c_int = -1;
    let mut slave: libc::c_int = -1;
    let mut size = winsize(request.cols, request.rows);
    // SAFETY: openpty writes two descriptors; the name and termios are not requested.
    check(unsafe {
        libc::openpty(
            &mut master,
            &mut slave,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &raw mut size,
        )
    })?;
    // SAFETY: openpty returned two new descriptors this function now owns.
    let (master, slave) = unsafe { (OwnedFd::from_raw_fd(master), OwnedFd::from_raw_fd(slave)) };
    cloexec(master.as_raw_fd())?;
    cloexec(slave.as_raw_fd())?;
    let slave = File::from(slave);
    let mut command = command(request);
    command
        .current_dir(&request.cwd)
        .stdin(Stdio::from(slave.try_clone()?))
        .stdout(Stdio::from(slave.try_clone()?))
        .stderr(Stdio::from(slave.try_clone()?));
    if !request.inherit_env {
        command.env_clear();
    }
    for (key, value) in &request.env {
        if let Some(value) = value.as_str() {
            command.env(key, value);
        }
    }
    // SAFETY: only async-signal-safe calls between fork and exec.
    unsafe {
        command.pre_exec(|| {
            // A new session whose controlling terminal is the pty (stdin), so job control and SIGHUP work; default
            // signal handling and an empty mask, as for `exec`.
            if libc::setsid() < 0 {
                return Err(io::Error::last_os_error());
            }
            if libc::ioctl(0, libc::TIOCSCTTY as _, 0) < 0 {
                return Err(io::Error::last_os_error());
            }
            for signal in 1..32 {
                if signal != libc::SIGKILL && signal != libc::SIGSTOP {
                    libc::signal(signal, libc::SIG_DFL);
                }
            }
            let mut mask: libc::sigset_t = std::mem::zeroed();
            libc::sigemptyset(&mut mask);
            libc::sigprocmask(libc::SIG_SETMASK, &mask, std::ptr::null_mut());
            Ok(())
        });
    }
    let child = command.spawn()?;
    // Only the program holds the terminal now, so reads end once it and its descendants close it.
    drop(slave);
    let master = File::from(master);
    // SAFETY: fcntl on the descriptor owned above; reads and writes poll instead of blocking.
    unsafe {
        let flags = check(libc::fcntl(master.as_raw_fd(), libc::F_GETFL))?;
        check(libc::fcntl(
            master.as_raw_fd(),
            libc::F_SETFL,
            flags | libc::O_NONBLOCK,
        ))?;
    }
    Ok((master, child))
}

fn poll(fd: libc::c_int, events: libc::c_short) -> io::Result<bool> {
    let mut poll = libc::pollfd {
        fd,
        events,
        revents: 0,
    };
    // SAFETY: one valid pollfd.
    let ready = unsafe { libc::poll(&mut poll, 1, 100) };
    if ready < 0 {
        let error = io::Error::last_os_error();
        return if error.kind() == io::ErrorKind::Interrupted {
            Ok(false)
        } else {
            Err(error)
        };
    }
    Ok(ready > 0)
}
