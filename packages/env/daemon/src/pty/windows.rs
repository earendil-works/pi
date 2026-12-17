//! The pseudo-terminal on Windows: a pseudo-console of the bundled console host (`conpty.rs`), the program started
//! attached to it in a job of its own (`sys::spawn_in_console`), and its input and output as overlapped pipes.

use super::conpty::{ConsoleHost, console_host};
use super::{Foreground, PtyRequest, Started};
use crate::errors::Failure;
use crate::sys::{self, Flow, Launch, PipeWriter};
use serde_json::{Map, Value};
use std::io;
use std::path::PathBuf;
use windows_sys::Win32::Foundation::ERROR_SUCCESS;
use windows_sys::Win32::System::Console::HPCON;
use windows_sys::Win32::System::Registry::{HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RegGetValueW};

/// The pseudo-console, closed when dropped.
pub struct Pty {
    console: HPCON,
    host: &'static ConsoleHost,
}

/// Start the request's program attached to a new pseudo-console of its size.
pub fn spawn(request: &PtyRequest) -> Result<Started, Failure> {
    let host = console_host()?;
    let (program, args) = program(request)?;
    let failed = |error: io::Error| Failure::new("spawn_error", error.to_string());
    let (input, console_input) = sys::pipe(Flow::ToChild).map_err(failed)?;
    let input = PipeWriter::new(input).map_err(failed)?;
    let (output, console_output) = sys::pipe(Flow::FromChild).map_err(failed)?;
    let console = host
        .create(request.cols, request.rows, &console_input, &console_output)
        .map_err(failed)?;
    // The console host has its own copies; ours would keep the output open after it ended.
    drop((console_input, console_output));
    let pty = Pty { console, host };
    let launch = Launch {
        cwd: &request.cwd,
        env: &request.env,
        inherit_env: request.inherit_env,
    };
    let (child, group) =
        sys::spawn_in_console(&program, &args, &launch, console).map_err(failed)?;
    host.release(console).map_err(failed)?;
    Ok(Started {
        pty,
        reader: output,
        writer: input,
        child,
        group,
    })
}

impl Pty {
    /// Change the console's size; the program sees a buffer size event, or `SIGWINCH` under a POSIX layer.
    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), Failure> {
        self.host
            .resize(self.console, cols, rows)
            .map_err(|error| Failure::io(&error, "resize", "pty"))
    }

    /// Always unknown: Windows has no process groups, so nothing tells whether a job is in front of the shell. A later
    /// version may guess from the processes in the program's job (the newest one attached to the console that is not
    /// the shell).
    pub fn foreground(&self) -> Result<Foreground, Failure> {
        Ok(Foreground::Unknown)
    }
}

impl Drop for Pty {
    fn drop(&mut self) {
        self.host.close(self.console);
    }
}

/// The program and its arguments: `argv`, found as an `exec` argv command is, or the default shell.
fn program(request: &PtyRequest) -> Result<(String, Vec<String>), Failure> {
    match &request.argv {
        Some(argv) => Ok((
            sys::resolve_program(&argv[0], &request.cwd, &request.env)?,
            argv[1..].to_vec(),
        )),
        None => Ok((default_shell(&request.env), Vec::new())),
    }
}

/// The shell a terminal runs without `argv`, without arguments (PowerShell reads the profile anyway; Windows has no
/// login shells): OpenSSH's `DefaultShell` if set, as `ssh` to this machine starts it; else PowerShell 7 on `PATH`,
/// Windows PowerShell, and `cmd.exe`. `PATH` alone is searched, not the working directory, which may hold anything.
fn default_shell(env: &Map<String, Value>) -> String {
    let variable = |name: &str| sys::variable(env, name).filter(|value| !value.is_empty());
    let system_root = variable("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
    openssh_default_shell()
        .filter(|shell| sys::path_exists(shell))
        .or_else(|| {
            sys::path_directories(env)
                .into_iter()
                .map(|directory| directory.join("pwsh.exe"))
                .find(|path| path.is_file())
                .map(|path| path.to_string_lossy().into_owned())
        })
        .or_else(|| {
            let path =
                PathBuf::from(&system_root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
            path.is_file().then(|| path.to_string_lossy().into_owned())
        })
        .or_else(|| variable("ComSpec"))
        .unwrap_or_else(|| format!(r"{system_root}\System32\cmd.exe"))
}

/// `HKLM\SOFTWARE\OpenSSH\DefaultShell`, the shell Windows' OpenSSH server starts for interactive sessions.
fn openssh_default_shell() -> Option<String> {
    let (key, name) = (
        sys::wide(r"SOFTWARE\OpenSSH").ok()?,
        sys::wide("DefaultShell").ok()?,
    );
    let mut buffer = vec![0u16; 1024];
    let mut size = (buffer.len() * 2) as u32;
    // SAFETY: NUL-terminated names and a buffer of `size` bytes; the call writes a NUL-terminated string.
    let read = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            key.as_ptr(),
            name.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buffer.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if read != ERROR_SUCCESS {
        return None;
    }
    let length = (size as usize / 2).saturating_sub(1);
    Some(String::from_utf16_lossy(&buffer[..length])).filter(|shell| !shell.is_empty())
}
