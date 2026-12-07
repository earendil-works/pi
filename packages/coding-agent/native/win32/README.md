# Windows native prebuilds

`pi-job.exe` runs the bash and PowerShell tools' commands in a named job object, so pi can kill a command's whole process tree on abort or timeout, including background processes whose parent shell already exited (`taskkill /T` cannot find those). Background processes left when a command finishes keep running, as they do on Unix; a small holder process keeps their job alive until they exit, so a later abort can still end them. Killing the holder does not kill them. The holder runs from a copy in the temp directory (`%TEMP%\pi-job-holder-*.exe`), so it does not keep pi's installation in use; an existing copy is used only after checking that it is byte for byte the installed helper. Without a good copy, the holder runs from the installed helper, which then stays in use until the background processes exit. See the header of `src/pi-job.c` for the modes. Links to `kernel32` only, without the C runtime.

If the helper cannot run (for example blocked by security software, also when it is quarantined while pi runs) or cannot create a job, commands run as they did before, and pi falls back to `taskkill /T`. pi stops using it only when a new check of the helper fails too, not when a command fails to start for its own reasons. Commands that are not an absolute path to an executable (a batch file, a shell command line) run through Node's spawn directly.

The shell inherits only its standard handles, as with Node's direct spawn, so a background process that redirected its own output does not keep pi's pipes open.

Processes started by a Store (MSIX) app leave every job by default: Windows starts them outside the app's package environment. When the shell is the Microsoft Store's PowerShell (`pwsh.exe` or `pwsh-preview.exe` under a `WindowsApps` directory, also through its execution alias), pi-job starts it with `PROC_THREAD_ATTRIBUTE_DESKTOP_APP_POLICY` = `DISABLE_PROCESS_TREE`, which keeps its children in the package environment and so in the job. Store PowerShell turns off file system and registry write virtualization in its manifest, so its children see the same files and registry as elsewhere. This is a workaround for [PowerShell/PowerShell#27565](https://github.com/PowerShell/PowerShell/issues/27565), to be removed once MSIX PowerShell keeps its children in the caller's jobs. The policy is inherited, so only Store PowerShell gets it. A Store app started inside the command (for example Store Python) still loses its children; while it runs, `taskkill /T` reaches them through it, so pi runs it before terminating the job.

## Building

The committed prebuilds are built with [zig](https://ziglang.org/download/) 0.17.1 (`zig cc`), which cross-compiles both architectures from any OS and links deterministically: rebuilding from the same source gives identical bytes. From the repository root:

```sh
npm --prefix packages/coding-agent run build:native:win32
```

zig is used when it is on `PATH` (or `ZIG=/path/to/zig` is set). Otherwise the script uses Visual Studio's "Desktop development with C++" workload on Windows, or MinGW-compatible compilers:

```sh
PI_WIN32_TOOLCHAIN=mingw \
CC_X64=/path/to/x86_64-w64-mingw32-clang \
CC_ARM64=/path/to/aarch64-w64-mingw32-clang \
npm --prefix packages/coding-agent run build:native:win32
```
