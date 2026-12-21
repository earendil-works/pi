//! Exposes the npm package version as `PI_ENV_VERSION`, so `hello` reports the release the daemon shipped with; a build
//! of CI's for dl (the Mac app and the command-line install, apps/roam/docs/install.md) gives `PI_ENV_BUILD`, its commit's
//! time in UTC to the minute, and is `<version>-build.<build>`, which pi-env orders after that release. For a
//! Windows daemon, also provides Microsoft's console host for pseudo-terminals (`src/pty/conpty.rs`): `conpty.dll` and
//! `OpenConsole.exe` from the pinned NuGet package `Microsoft.Windows.Console.ConPTY`, checked against its SHA-256 and
//! extracted to `OUT_DIR`, from where the daemon embeds them.

use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=../package.json");
    let package = std::fs::read_to_string("../package.json").expect("read ../package.json");
    let version = package
        .split("\"version\"")
        .nth(1)
        .and_then(|rest| rest.split('"').nth(1))
        .expect("version in ../package.json");
    println!("cargo:rerun-if-env-changed=PI_ENV_BUILD");
    let version = match std::env::var("PI_ENV_BUILD") {
        Ok(build) if !build.is_empty() => {
            assert!(
                build.len() == 12 && build.bytes().all(|byte| byte.is_ascii_digit()),
                "PI_ENV_BUILD is a commit time in UTC to the minute (YYYYMMDDhhmm), not {build:?}"
            );
            format!("{version}-build.{build}")
        }
        _ => version.to_string(),
    };
    println!("cargo:rustc-env=PI_ENV_VERSION={version}");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        console_host();
    }
}

/// The NuGet package with Microsoft's console host. A new version changes both lines; the hash is that of the
/// `.nupkg` file nuget.org serves.
const CONPTY_VERSION: &str = "1.25.261109001";
const CONPTY_SHA256: &str = "3d77f535df848e44225c2a8912ac844fecb23f3057732b639f3034b587496f09";

/// A local copy of the package instead of the download, for builds without network access. It is checked all the same.
const CONPTY_PACKAGE_VARIABLE: &str = "PI_ENV_CONPTY_PACKAGE";

/// Put the target's `conpty.dll` and `OpenConsole.exe` into `OUT_DIR`.
fn console_host() {
    println!("cargo:rerun-if-env-changed={CONPTY_PACKAGE_VARIABLE}");
    let out = PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"));
    let architecture = match std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() {
        Ok("x86_64") => "x64",
        Ok("aarch64") => "arm64",
        other => panic!("no console host for Windows on {other:?}"),
    };
    let package = match std::env::var_os(CONPTY_PACKAGE_VARIABLE) {
        Some(path) => std::fs::read(&path)
            .unwrap_or_else(|error| panic!("read {CONPTY_PACKAGE_VARIABLE} {path:?}: {error}")),
        None => download(&out),
    };
    let hash = hex(&Sha256::digest(&package));
    assert_eq!(
        hash, CONPTY_SHA256,
        "Microsoft.Windows.Console.ConPTY {CONPTY_VERSION} has the wrong SHA-256"
    );
    let entries = [
        (
            format!("runtimes/win-{architecture}/native/conpty.dll"),
            "conpty.dll",
        ),
        (
            format!("build/native/runtimes/{architecture}/OpenConsole.exe"),
            "OpenConsole.exe",
        ),
    ];
    // Names the folder the daemon writes them to, so a daemon with other ones never uses these.
    let mut both = Sha256::new();
    for (entry, name) in entries {
        let bytes = unzip(&package, &entry)
            .unwrap_or_else(|| panic!("{entry} is missing from the ConPTY package"));
        both.update(&bytes);
        std::fs::write(out.join(name), bytes).expect("write the console host into OUT_DIR");
    }
    println!(
        "cargo:rustc-env=PI_ENV_CONPTY_ID={}",
        &hex(&both.finalize())[..16]
    );
}

/// The package, downloaded once into `out` with the system's `curl` (Windows has it since 10 1803).
fn download(out: &Path) -> Vec<u8> {
    let file = out.join(format!("conpty-{CONPTY_VERSION}.nupkg"));
    if let Ok(bytes) = std::fs::read(&file)
        && hex(&Sha256::digest(&bytes)) == CONPTY_SHA256
    {
        return bytes;
    }
    let url = format!(
        "https://api.nuget.org/v3-flatcontainer/microsoft.windows.console.conpty/{CONPTY_VERSION}/microsoft.windows.console.conpty.{CONPTY_VERSION}.nupkg"
    );
    let status = Command::new("curl")
        .args(["--fail", "--location", "--silent", "--show-error", "--retry", "3", "--output"])
        .arg(&file)
        .arg(&url)
        .status()
        .unwrap_or_else(|error| {
            panic!("run curl to download {url} ({error}); or set {CONPTY_PACKAGE_VARIABLE} to a copy of it")
        });
    assert!(
        status.success(),
        "download {url} failed; or set {CONPTY_PACKAGE_VARIABLE} to a copy of it"
    );
    std::fs::read(&file).expect("read the downloaded ConPTY package")
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// The contents of `name` in the zip archive `archive` (a `.nupkg` is one), stored or deflated; `None` if it has no
/// such entry. Reads the central directory, which names every entry with its offset and sizes.
fn unzip(archive: &[u8], name: &str) -> Option<Vec<u8>> {
    let u16_at = |at: usize| u16::from_le_bytes([archive[at], archive[at + 1]]) as usize;
    let u32_at = |at: usize| u32::from_le_bytes(archive[at..at + 4].try_into().unwrap()) as usize;
    // The end of central directory record: its signature, searched from the end past a comment of up to 64 KiB.
    let end = (0..=archive.len().checked_sub(22)?)
        .rev()
        .take(65_557)
        .find(|&at| archive[at..at + 4] == [0x50, 0x4b, 0x05, 0x06])?;
    let (count, mut at) = (u16_at(end + 10), u32_at(end + 16));
    for _ in 0..count {
        if archive[at..at + 4] != [0x50, 0x4b, 0x01, 0x02] {
            return None;
        }
        let (method, compressed) = (u16_at(at + 10), u32_at(at + 20));
        let (name_length, extra_length, comment_length) =
            (u16_at(at + 28), u16_at(at + 30), u16_at(at + 32));
        let local = u32_at(at + 42);
        let entry = &archive[at + 46..at + 46 + name_length];
        at += 46 + name_length + extra_length + comment_length;
        if entry != name.as_bytes() {
            continue;
        }
        // The local header repeats the name and has an extra field of its own length before the data.
        let data = local + 30 + u16_at(local + 26) + u16_at(local + 28);
        let bytes = &archive[data..data + compressed];
        return match method {
            0 => Some(bytes.to_vec()),
            8 => miniz_oxide::inflate::decompress_to_vec(bytes).ok(),
            _ => None,
        };
    }
    None
}
