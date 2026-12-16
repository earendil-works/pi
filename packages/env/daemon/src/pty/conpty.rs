//! Microsoft's console host for pseudo-consoles, bundled with the daemon: `conpty.dll` and `OpenConsole.exe` from the
//! NuGet package `Microsoft.Windows.Console.ConPTY` (build.rs pins it; MIT, signed by Microsoft). Windows' own
//! `conhost.exe` is as old as the system and re-renders the program's output from its screen buffer: it clears the
//! screen, rewrites links and wraps long lines. The bundled one passes the program's VT output through as written,
//! the same on every Windows release from 10 1809 on.
//!
//! `OpenConsole.exe` runs as a process of its own, so both files are written once to a folder named by their hash in
//! the Tools folder (docs/paths.md); `conpty.dll` starts the `OpenConsole.exe` next to it.

use crate::errors::Failure;
use std::io;
use std::os::windows::io::AsRawHandle;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use windows_sys::Win32::Foundation::HANDLE;
use windows_sys::Win32::System::Console::{COORD, HPCON};
use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW};
use windows_sys::core::HRESULT;

/// The two files, as build.rs extracted them for the target's architecture.
const CONPTY_DLL: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/conpty.dll"));
const OPEN_CONSOLE: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/OpenConsole.exe"));

/// What `GetProcAddress` finds, before it is given its signature.
type Export = unsafe extern "system" fn() -> isize;
type Create = unsafe extern "system" fn(COORD, HANDLE, HANDLE, u32, *mut HPCON) -> HRESULT;
type Resize = unsafe extern "system" fn(HPCON, COORD) -> HRESULT;
type Release = unsafe extern "system" fn(HPCON) -> HRESULT;
type Close = unsafe extern "system" fn(HPCON);

/// The bundled host's functions (`ConptyCreatePseudoConsole` and its siblings, which take what kernel32's
/// `CreatePseudoConsole` and its siblings take).
pub struct ConsoleHost {
    create: Create,
    resize: Resize,
    release: Release,
    close: Close,
}

/// The console host, written out and loaded on first use. A failure is not kept: the next terminal tries again (a
/// full disk may have room by then).
pub fn console_host() -> Result<&'static ConsoleHost, Failure> {
    static HOST: Mutex<Option<&'static ConsoleHost>> = Mutex::new(None);
    let mut host = HOST.lock().unwrap();
    if let Some(host) = *host {
        return Ok(host);
    }
    let folder = folder();
    let loaded = place(&folder, "OpenConsole.exe", OPEN_CONSOLE)
        .and_then(|_| place(&folder, "conpty.dll", CONPTY_DLL))
        .and_then(|dll| load(&dll))
        .map_err(|error| {
            Failure::new(
                "spawn_error",
                format!(
                    "Cannot set up the console host in {}: {error}",
                    folder.display()
                ),
            )
        })?;
    let loaded: &'static ConsoleHost = Box::leak(Box::new(loaded));
    *host = Some(loaded);
    Ok(loaded)
}

/// `conpty-<hash>` in the Tools folder (`%LOCALAPPDATA%\Pi\tools`).
fn folder() -> PathBuf {
    PathBuf::from(crate::paths::this_machine().tools)
        .join(concat!("conpty-", env!("PI_ENV_CONPTY_ID")))
}

/// Make `folder\name` hold `bytes`, unless it already does: written under a draft name and renamed into place, so a
/// daemon starting at the same time never loads half a file. A file in use by another daemon cannot be replaced; it
/// has the right contents then, or the error stands.
fn place(folder: &Path, name: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    let path = folder.join(name);
    let holds = |path: &Path| std::fs::read(path).is_ok_and(|held| held == bytes);
    if holds(&path) {
        return Ok(path);
    }
    std::fs::create_dir_all(folder)?;
    let random = u128::from_le_bytes(crate::sys::random_bytes());
    let draft = folder.join(format!(".{name}.{random:x}.tmp"));
    let placed = std::fs::write(&draft, bytes)
        .and_then(|()| crate::sys::rename(&draft.to_string_lossy(), &path.to_string_lossy()));
    if let Err(error) = placed {
        let _ = std::fs::remove_file(&draft);
        if !holds(&path) {
            return Err(error);
        }
    }
    Ok(path)
}

/// Load `conpty.dll` by its full path and find its functions.
fn load(dll: &Path) -> io::Result<ConsoleHost> {
    let path: Vec<u16> = dll
        .as_os_str()
        .to_string_lossy()
        .encode_utf16()
        .chain(Some(0))
        .collect();
    // SAFETY: a NUL-terminated wide path; the module stays loaded for the daemon's life.
    let module = unsafe { LoadLibraryExW(path.as_ptr(), std::ptr::null_mut(), 0) };
    if module.is_null() {
        return Err(io::Error::last_os_error());
    }
    let find = |name: &[u8]| {
        // SAFETY: a NUL-terminated name in a loaded module.
        unsafe { GetProcAddress(module, name.as_ptr()) }.ok_or_else(io::Error::last_os_error)
    };
    // SAFETY: each export has the signature of the kernel32 function it mirrors (conpty.h in the package).
    unsafe {
        Ok(ConsoleHost {
            create: std::mem::transmute::<Export, Create>(find(b"ConptyCreatePseudoConsole\0")?),
            resize: std::mem::transmute::<Export, Resize>(find(b"ConptyResizePseudoConsole\0")?),
            release: std::mem::transmute::<Export, Release>(find(b"ConptyReleasePseudoConsole\0")?),
            close: std::mem::transmute::<Export, Close>(find(b"ConptyClosePseudoConsole\0")?),
        })
    }
}

fn coord(cols: u16, rows: u16) -> COORD {
    // Sizes are at most 4096 cells (`pty`), well within i16.
    COORD {
        X: cols as i16,
        Y: rows as i16,
    }
}

/// A failed HRESULT as the Win32 error it wraps (`HRESULT_FROM_WIN32`), so it gets its libuv name.
fn result(hresult: HRESULT) -> io::Result<()> {
    if hresult >= 0 {
        return Ok(());
    }
    const FACILITY_WIN32: u32 = 7;
    let code = if (hresult as u32 >> 16) & 0x1fff == FACILITY_WIN32 {
        hresult & 0xffff
    } else {
        hresult
    };
    Err(io::Error::from_raw_os_error(code))
}

impl ConsoleHost {
    /// A new pseudo-console of `cols` × `rows`, reading its input from `input` and writing its output to `output` (it
    /// keeps copies of both).
    pub fn create(
        &self,
        cols: u16,
        rows: u16,
        input: &impl AsRawHandle,
        output: &impl AsRawHandle,
    ) -> io::Result<HPCON> {
        let mut console: HPCON = 0;
        // SAFETY: valid pipe handles; the call writes the console's handle.
        result(unsafe {
            (self.create)(
                coord(cols, rows),
                input.as_raw_handle() as HANDLE,
                output.as_raw_handle() as HANDLE,
                0,
                &mut console,
            )
        })?;
        Ok(console)
    }

    pub fn resize(&self, console: HPCON, cols: u16, rows: u16) -> io::Result<()> {
        // SAFETY: a console `create` made and nobody closed yet.
        result(unsafe { (self.resize)(console, coord(cols, rows)) })
    }

    /// Let the console end on its own once the last program attached to it exits, which closes its output, as a Unix
    /// terminal reports `EIO` once no program holds it. Before, the console lives until closed.
    pub fn release(&self, console: HPCON) -> io::Result<()> {
        // SAFETY: as above.
        result(unsafe { (self.release)(console) })
    }

    /// Close the console; programs still attached to it are told their console closed.
    pub fn close(&self, console: HPCON) {
        // SAFETY: as above; called once.
        unsafe { (self.close)(console) }
    }
}
