# Installing Pi Roam from the command line (planned)

How a person installs Pi Roam with one command, `curl … | sh`, from `dl.earendil.com`. The command can install the
whole thing (the Pi Roam server and its machine) or only the machine (pi-env, enrolled with Radius). Built: the pieces
and their manifest and the release workflow that builds and publishes them ("The build"), dl's manifest kind and the
`sh` installer, and Radius's switch for macOS and Linux (its "Add machine" gives the machine mode's `sh` command);
Windows has server pieces, but Radius's enrollment command is still its own, marked experimental ([ERNDL-1827
Install Pi Roam from a terminal](https://linear.app/earendil/issue/ERNDL-1827)). The Mac app (`apps/roam-mac`) and the
Windows app (`apps/roam-windows`) keep their own packages and updaters; this is the install for a terminal: macOS and
Linux first, then Windows.

## The two modes

```sh
curl -fsSL https://pi.dev/roam/install.sh | sh                                          # both: the server and its machine
curl -fsSL https://pi.dev/roam/install.sh | PI_ENV_CODE=CODE sh -s -- --machine --gateway URL   # the machine only
```

- **Machine only** (`--machine`): this machine's pi-env daemon, then `pi-env install` with the options it takes
  (`--gateway`, `--code`, `--code-stdin` or `PI_ENV_CODE`, `--name`; `packages/env/docs/agent.md`). This is what
  Radius's "Add machine" and "Re-enroll" commands run. No Node, no Pi Roam.
- **Both** (the default): Node, pi-env and Pi Roam for this machine, the `pi-roam` command on `PATH`, and the machine
  part as above, from the same pi-env piece, so the enrolled agent and the server's daemons are one version at install
  time. The machine part runs only when the command names it (`--gateway`, `--code`, `--code-stdin`, `PI_ENV_CODE` or
  `--name`; `--gateway` alone is the device flow); otherwise the installer says how to enroll later and leaves the
  machine as it is, so a plain `curl … | sh` never waits on a browser.

The gateway defaults to production's, `https://radius.pi.dev`; Radius's commands always name theirs, so staging's
enroll with staging. `PI_INSTALLER_DL_BASE` points the installer at another dl origin, for tests.

The installer is a POSIX `sh` script served by pi.dev (`public/roam/install.sh` in the pi.dev repository), and a
PowerShell script beside it (`install.ps1`), the server first on Windows. They download only from `dl.earendil.com`.

## The pieces

A build is three kinds of piece, so an update downloads only what changed, and a machine-only install downloads one
small file:

| Piece | File | One per | Changes when | Machine | Both |
| --- | --- | --- | --- | --- | --- |
| Node | `node-<node>-npm-<npm>-esbuild-<esbuild>-<os>-<arch>` (Linux adds `-atomic-<digest>`) `.tar.gz` | platform | Node (its npm with it), esbuild or Linux runtime contents change | no | its platform's |
| pi-env | `pi-env-<version>-<system>.tar.gz` | system pi-env ships for | every build (its version names it) | its system's | all eight |
| Pi Roam | `pi-roam-<build>.tar.gz` | build | every build | no | yes |

- **Node:** `bin/node` and `LICENSE` of the official build from nodejs.org, checked against the pinned hashes, the
  binary unchanged on macOS (where Node signs it) and Windows; `lib/node_modules/npm`, the npm of that same archive,
  whole, as Node ships it, with the license files it has (npm's own is Artistic-2.0); and `bin/esbuild`, the native binary of
  the version Pi Roam depends on (`apps/roam/package.json`), for the platform. npm is JavaScript alone, the same place in
  every piece (the Windows archive has it beside `node.exe`), and adds about 3 MB to a piece, 14 MB unpacked. There is no
  `npm` command: Pi Roam runs it as a script of its own Node ("Plugin sources", below). Pi Roam starts every process of
  its own with `process.execPath` (the supervisor in `src/bin.ts`, the workers in `plugins/runner/worker-process.ts`). The
  Node version is the one `apps/roam-mac/scripts/pins/pins.env` pins with each platform's hashes (the unsuffixed ones
  darwin-arm64's, the Mac app's): the Mac app and the command run one Node. It pins Windows x64's and arm64's too
  (`_WINDOWS_X64`, `_WINDOWS_ARM64`: the official `.zip` and its `node.exe`). The build needs `unzip` for these;
  the piece itself is `.tar.gz` for the `tar` shipped with Windows.
- **Linux Node** needs `libatomic.so.1` even for `node --version`. A clean server may have glibc but no libatomic.
  Each Linux Node piece includes `lib/libatomic.so.1` from Debian 12's `libatomic1` for that architecture and
  `LICENSE.libatomic` with the notices, license and corresponding source links. After checking the official binary,
  the builder sets its ELF `RUNPATH` to `$ORIGIN/../lib`. The loader can find this copy before the system cache,
  even when the installer tests Node in staging or a worker runs it by real path. No launcher or shell sets
  `LD_LIBRARY_PATH` for the agent's commands. The Linux file name includes the first 24 hex digits of the archive's
  SHA-256, so a cached piece without the library cannot be reused. The manifest still checks the full digest.
- **Plugin sources** use Node's own npm and the system's git and tar. `nodeNpm` in `src/plugin-sources/commands.ts`
  checks `lib/node_modules/npm` under the installation root (the Node piece's, the Mac app's, nvm's), then
  `node_modules/npm` beside the executable (Node's own Windows installer). Only a `bin/node` layout also checks
  Homebrew's `libexec/lib/node_modules/npm` under that root. That npm fetches npm sources and installs the dependencies
  of both npm and git sources, whatever `npm` is on `PATH`; npm never runs in a folder source. Only a Node without an
  npm of its own refuses npm sources ("npm isn't available to this Pi") and uses the `npm` on `PATH` for git sources'
  dependencies. git is not in the pieces: without it on the machine a git source is refused, saying to install it
  first, and how on the system Pi runs on, with git's page for it, a link on the Plugins page
  (`src/plugin-sources/git-tool.ts`; Apple's stand-in `/usr/bin/git`, which opens a window offering the
  developer tools, runs only where `xcode-select -p` finds them), and the next try after installing it works; on Windows only once the Pi
  was restarted from a new terminal (with its own `--pi` or `--dir`), as a running process keeps its `PATH`. An npm source
  needs tar, and a dependency from a git repository needs git in an npm source too: its install then says the
  same of the dependency.
- **pi-env:** one system's daemon in the layout of pi-env's `bin/`, `pi-env-<system>/pi-env`, so the pieces of one
  version unpack into one folder, which the Pi Roam piece reaches as pi-env's `bin/` (below). The daemons are the
  build's own: CI builds them from the commit in the same run (`env-daemons.yml` with `stamp`), with the version
  `<pi-env's version>-build.<build>` (`1.10.0-build.202612140837`), which pi-env orders after that release and by the
  build, so an installed agent takes each newer build (`packages/env/docs/agent.md`); no npm release of pi-env is
  needed. A server needs every system's daemon, because it deploys them to SSH hosts; a machine needs its own.
- **Pi Roam:** the `node_modules` of `npm run release:roam:local`'s install (`scripts/release-local.ts`), without npm's
  `.bin` links and hidden lock, pi-env's `bin/` and the `@esbuild/<platform>` package: what is left is JavaScript and
  the same for every platform; `bin/pi-roam`, the launcher (`scripts/pi-roam-launcher.sh`, below), which belongs to the
  build it starts; and relative links where the platform's files were, into the build's folder ("On disk"):
  `node_modules/@earendil-works/pi-env/bin -> ../../../pi-env`, where `src/daemons.ts` finds the daemons, and for each
  macOS and Linux platform `node_modules/@esbuild/<platform>/` with the npm package's own `package.json` and
  `bin/esbuild -> ../../../../node/bin/esbuild`, which esbuild resolves (its `lib/main.js`, by
  `require.resolve("@esbuild/<platform>/bin/esbuild")`, through links). `<build>` is the build's version: its commit's
  committer time in UTC to the minute (`202612140837`), as the Mac app's (`apps/roam-mac/scripts/build-app.sh`). The
  piece says it in `node_modules/@earendil-works/pi-roam/build.json` (`{ "build": "202612140837" }`), which `pi-roam
  status` shows: several builds share one version.

A file's name says what is in it, and a name never comes back with other bytes: the Node pin, its npm's and the esbuild
version, the pi-env version and the build are in the names. A change to what a piece holds needs a new name: dl refuses
the old one, and an install that has the old piece would keep it. Archives are gzip, not xz: `tar -xzf` works on every
system the machine mode serves, including Termux and minimal containers, where `tar -J` often does not. An archive has
no top folder: the Node piece holds `bin/node`, `bin/esbuild` (both `.exe` on Windows), `lib/node_modules/npm`,
`LICENSE` and, on Linux, the library and its notice; a pi-env piece `pi-env-<system>/pi-env` (`pi-env.exe` on Windows, still `.tar.gz`: "both" unpacks every system's
with `tar`); the Pi Roam piece `bin/pi-roam` and `node_modules/`, its links dangling until the `sh` installer makes
the build's `node` and `pi-env` links. The archives are
always made on one runner (Linux x64, the Mac workflow's `build-pi-roam`, below); on that runner an archive's bytes
depend only on what it holds (`scripts/tar-gz.ts`): entries in byte order of their paths, one fixed time, owner and
group 0, modes 755 or 644, gzip level 9 by the pinned Node's zlib. For the same tar, the gzip header's OS byte (offset
9) is `0x03` on Linux and `0x13` on macOS, the only byte measured to differ.

### Platforms

| System | Both | Machine only |
| --- | --- | --- |
| macOS arm64, x64 | yes | yes |
| Linux x64, arm64 with glibc | yes | yes |
| Linux with musl (Alpine) | no: nodejs.org has no official build | yes |
| Android (Termux) | no: nodejs.org has no official build | yes |
| Windows x64, arm64 | server only for first launch; no enrollment | Radius's separate installer |

**Windows server:** format 2's `pieces.node["windows-<arch>"]` names
`node-<node>-npm-<npm>-esbuild-<esbuild>-windows-<arch>.tar.gz`. The build gets esbuild from the lock's `@esbuild/win32-<arch>`.
Under `%LOCALAPPDATA%\Pi\install\pi-roam\<build>`, PowerShell unpacks the shared Pi Roam piece without its POSIX
links, the Node piece into `node/` and the daemons into `node_modules/@earendil-works/pi-env/bin/`. It places
`esbuild.exe` at `node_modules/@esbuild/win32-<arch>/esbuild.exe`. `%LOCALAPPDATA%\Pi\install\bin\pi-roam.cmd`
runs `node_modules/@earendil-works/pi-roam/dist/pi-roam.js` with `node/bin/node.exe`. No symlink privileges are needed.

The installer refuses "both" where it has no Node piece, on Android, and on musl (`ldd --version` says so, or a
`/lib/ld-musl-*` loader exists; pi-env's `linux-*` daemons run there), and says `--machine` works there. After
unpacking, it runs `node --version`: a Linux whose glibc is older than the official build needs fails there with a
message, not at the first start.

## The manifest

dl's app is `pi-roam`, with two channels, `nightly` and `stable`, published with the Mac app's channels of the same
name. Each channel has a manifest, `https://dl.earendil.com/pi-roam/<channel>/manifest.json` (the nightly's:
`…/pi-roam/nightly/manifest.json`), naming the current build's pieces by exact file; there are no version ranges, so
every install is a combination CI tested.

```json
{
	"format": 2,
	"build": "202612140837",
	"sha": "<the build's full commit SHA>",
	"node": "v26.13.1",
	"piEnv": "1.10.0-build.202612140837",
	"pieces": {
		"pi-roam": { "file": "pi-roam-202612140837.tar.gz", "sha256": "<hex>", "size": 37910354 },
		"node": {
			"darwin-arm64": { "file": "node-v26.13.1-npm-11.21.3-esbuild-0.28.2-darwin-arm64.tar.gz", "sha256": "<hex>", "size": 49071233 },
			"linux-x64": { "file": "node-v26.13.1-npm-11.21.3-esbuild-0.28.2-linux-x64-atomic-<digest>.tar.gz", "sha256": "<hex>", "size": 53929869 }
		},
		"piEnv": {
			"android-arm64": { "file": "pi-env-1.10.0-build.202612140837-android-arm64.tar.gz", "sha256": "<hex>", "size": 2611216 },
			"linux-x64": { "file": "pi-env-1.10.0-build.202612140837-linux-x64.tar.gz", "sha256": "<hex>", "size": 2872168 }
		}
	}
}
```

The keys of `node` and `piEnv` are systems as pi-env names them (`<platform>-<arch>`: `linux`, `android`, `darwin`,
`windows`; `x64`, `arm64`). Every file is `https://dl.earendil.com/pi-roam/<channel>/files/<file>`. The installer
checks each download's size and SHA-256 against the manifest before it unpacks anything. A build of a checkout with
changes, or of one its build changed, has `-dirty` after its `sha`, which dl refuses: only a commit's build is
published.

CI writes the manifest as above: each piece's object on one line, its keys in the order `file`, `sha256`, `size`. The
`sh` installer reads it with `grep` and `sed`, as no JSON parser is on every machine it serves (no Node before the
Node piece, often no `python3` or `jq`); dl serves the manifest byte for byte, so the layout CI writes is the one the
installer reads. Any other reader parses it as JSON.

`format` changes when a reader must know: format 1 named the build's piece `p4` (`p4-<build>.tar.gz`), format 2 names it
`pi-roam`. Format 1 is no longer published: the channel holds a build of format 2, and a commit CI publishes is newer
than the channel's, so `publish-cli.sh` and `build-pi-roam` read only format 2 (`publish-cli.sh` refuses any
other). The installer, in pi.dev's repository, still reads both (the key by the format) and refuses any other with "run
the current one"; dl still takes both.

## dl.earendil.com

dl (`src/dl/` in the earendil-pkg repository, its README's "Pi Roam manifests") registers `pi-roam` with the channels
`nightly` and `stable`, published only by `pi-roam-mac-release.yml` on main from a job of the GitHub environment of the
Mac app's variant of that channel, as that variant's own app is: `nightly` from `pi-roam-mac-dev-release`, the dev
app's, `stable` from `pi-roam-mac-release`, the public app's, whose reviewers approve the job together with the app's
publish. A feed named `*.json` is a manifest, published through the path the XML feeds take (newest run wins, listed
files never change). A publish is refused unless:

- the body is UTF-8 JSON, one object; every object has exactly its keys, none twice (`JSON.parse` keeps the last of two,
  the installer's `grep` the first);
- `format` is 1 or 2, `build` 12 digits, `node` and `piEnv` versions, `sha` a full lowercase commit SHA equal to the
  publish's `?sha=`;
- `pieces["pi-roam"]` (`pieces.p4` in format 1) is one piece, `pieces.node` and `pieces.piEnv` one or more, keyed by
  system; each piece is `file`, a lowercase hex `sha256` and a positive `size`;
- every piece is an uploaded file of the channel with that size and that SHA-256 (dl keeps the hash R2 checked at the
  upload);
- every piece is on one line in exactly the form above (LF line endings, no escapes in a file name), and no other line
  names a piece's file: the layout the installer reads is the one dl checked.

`.tar.gz` files are served as `application/gzip` downloads, the manifest byte for byte as `application/json` with the
headers that keep a browser from running anything in it. `GET /pi-roam/<channel>` describes the build (its version
`build`, its file the Pi Roam piece); `/download` redirects to the Pi Roam piece, of no use to a command install.

Two rules of dl hold for the pieces: a file the published feed lists is never replaced, and an upload with that name and
the same SHA-256 answers `200` with `existing: true` without reading the body. CI then sends every piece of a build each
time, and dl stores only new bytes; a pin reused with other bytes is refused with `409`. A publish that wins deletes the
files its feed does not list once they are older than 30 days, so the pieces the current manifest names stay. Files
belong to a channel: `stable` stores its own copies of the Node and pi-env pieces. Each piece is well below
the 100 MB a request body may carry (a Node piece 43 to 60 MB, the Pi Roam piece 43 MB, a pi-env piece 3 MB).

## The build

A run of the Mac app's workflow, `pi-roam-mac-release.yml`, builds Pi Roam once for its own commit, and the Mac app and
the command ship that one build. Its job `build-pi-roam` (Linux x64, no environment, no key) runs steps 1 and 2, step 2
being the one run of Pi Roam's release test (the npm form is tested where it is published, `build-binaries.yml` with
`pi-roam-release.yml`), and hands the channel folder on as one tar, `pi-roam-build.tar`, which every job that takes it
checks by its sha256 and its entries before it unpacks it (`apps/roam-mac/scripts/unpack-build.sh`). Its `build-app` job
assembles the app's runtime from the tar (`apps/roam-mac/scripts/payload.sh`: the Pi Roam piece, the darwin-arm64 Node
piece and every pi-env piece, each checked against the manifest, the Pi Roam piece's links replaced by what they name);
for the nightly and stable channels, when its `plan` job says the run publishes (main, `ci.yml` passed, newer than the
channel's: `apps/roam-mac/scripts/channel.sh`'s rule) and the app's and the release scripts' tests and the signed app's
`verify` passed too, `publish-cli` runs step 3.

1. `npm run pieces:roam:local -- --out <dir>` (`scripts/install-pieces.ts`) writes the pieces and the manifest into a
   folder laid out as the channel (`manifest.json`, `files/<file>`):
   - the Node pieces from nodejs.org's archives, checked against `pins.env`, with their npm, and with esbuild's
     binary of Pi Roam's version for each platform from npm, checked against the repository's `package-lock.json` integrity. Building all pieces
     also needs `ar` and a C++17 compiler on the build host. `linuxTools` builds the pinned PatchELF source once for
     both Linux targets. The tool source and Debian packages are checked against pinned SHA-256s. If Debian's pool
     no longer has a package (404 or 410), the builder tries the same file at `snapshot.debian.org` under the same
     pin. A hash mismatch at either source fails the build. When updating the GCC pins, check that the snapshot
     contains both `libatomic1` packages and `gcc-12-base` and update its timestamp if needed;
   - the pi-env pieces from the daemons in `packages/env/bin/`: in CI the run's own build of them from the commit
     (`env-daemons.yml` with `stamp`, the artifacts `pi-env-*`, which `build-pi-roam` checks name this build),
     locally the latest nightly's (`apps/roam-mac/scripts/nightly-daemons.sh`);
   - the Pi Roam piece from `release:roam:local` built by the pinned Node, which keeps refusing to build without every
     daemon (the release test needs them); it refuses a native file, a link outside `.bin` and a file naming the
     release's folder;
2. `npm run pieces:roam:trial -- --pieces <dir> --out <dir>` (`scripts/install-trial.ts`) installs this machine's pieces
   in the layout below, runs `pi-roam` through its link (start, `apply`, a session's worker, a plugin installed from git
   with one it requires from npm and both's dependencies, by the piece's npm, stop; none of its processes
   has `PI_ROAM_PI_ENV_DAEMONS`, `ESBUILD_BINARY_PATH` or `LD_LIBRARY_PATH`) and Pi Roam's release test on its Node.
   On Linux it checks the server's memory map for the packaged libatomic, so a system copy can't hide a broken runtime;
3. the publish to the run's channel, one publish per channel at a time (concurrency group `dl-pi-roam-<channel>`, never
   cancelled): `channel.sh` asks pi-roam's channel under that lock (`plan` asked the app's; only a commit newer than
   pi-roam's publishes), then `apps/roam-mac/scripts/publish-cli.sh`, `publish-app.sh`'s sibling for a manifest, checks
   every piece against the manifest, uploads every piece, then the manifest, each request with a GitHub Actions OIDC
   token for dl, and checks that dl serves the manifest byte for byte. It is a job of its own in the environment of the
   channel's Mac app variant (`pi-roam-mac-dev-release` for `nightly`, `pi-roam-mac-release` for `stable`), as dl
   requires the token's `environment` claim, naming none of its secrets: an environment's secrets reach only a job that
   names them, so the Sparkle key stays out of it (the signing keys are in another environment). It waits for the app's
   `verify`, so on `stable` it waits for its approval together with the app's publish and one approval releases both
   (until the command line has a workflow of its own): a failed signing, notarization or check of the app holds back the
   pieces, a failed publish of one does not hold back the other.

## On disk

On macOS and Linux the pieces are kept apart, each once, and a build is a folder that points at the pieces it runs
with. The layout follows `packages/env/docs/paths.md`, the installer's row: `~/Library/Application Support/Pi/install` on
macOS, `$XDG_DATA_HOME/pi/install` on Linux (default `~/.local/share/pi/install`). The Mac app's `runtime` folder is
not used: a server started from there is the app's.

```
install/
  node/node-v26.13.1-npm-11.21.3-esbuild-0.28.2-darwin-arm64/{bin/{node,esbuild},lib/node_modules/npm}
  pi-env/1.10.0-build.202612140837/pi-env-<system>/pi-env   every system's daemon
  pi-roam/202612140837/{bin/pi-roam,node_modules/…}
  pi-roam/202612140837/node   -> ../../node/node-v26.13.1-npm-11.21.3-esbuild-0.28.2-darwin-arm64
  pi-roam/202612140837/pi-env -> ../../pi-env/1.10.0-build.202612140837
  current                     -> pi-roam/202612140837
  previous                    -> pi-roam/202612131015     the build current named before
```

- **The `pi-roam` command** is a link in `~/.local/bin` to `current/bin/pi-roam` (the installer offers to add the
  folder to `PATH` in the shell's profile, as pi.dev's coding agent installer does). The installer removes an older
  install's `~/.local/bin/p4`, the command's name before the rename, when it links into the install folder, never
  another file; while a build still has `bin/p4` (an older install's, or a nightly's from before the rename, as pi.dev
  ships the installer first), `pi-roam` links to that. The launcher, a small `sh` script, follows
  the links to its own path once, so it runs the build `current` named when it started: that build's `node/bin/node`
  on `node_modules/@earendil-works/pi-roam/dist/pi-roam.js`. It sets no variable: Pi Roam finds the daemons and esbuild's
  binary through the build's links (the Pi Roam piece's, above), so nothing of the install reaches the agent's commands,
  which inherit the server's environment (a project's own esbuild of another version would refuse an
  `ESBUILD_BINARY_PATH` of this one). Node is never put on `PATH`: the person's own `node`, and what the agent's
  commands find, stay theirs.
- **An update** (the installer run again; later `pi-roam upgrade`, which reads the same manifest) downloads and checks
  every piece not there yet before it unpacks any, unpacks each into `install/.staging-<pid>` and renames it into
  place (a piece's folder is whole or absent; one already there is trusted, as its name never comes back with other
  bytes), then points `previous` at the old build and switches `current`: a new link beside it renamed over it (`mv
  -T`, `mv -h` on macOS; a plain `mv` would move it into the folder the old link names). A running server keeps the
  paths it started with, its workers too, until `pi-roam restart`, run from the new build: it fetches the Pi Roam
  packages the plugins here were written for and that are missing ([base.md](base.md), "The Pi Roam a plugin was written
  for"), then replaces a server of any build (base.md, "`pi-roam restart`"). Nothing has to stop first, on Windows neither: a build is a folder of
  its own, put beside the running one's; only removing a build waits until nothing runs from it.
- **An install from before the pieces were renamed** has its builds in `install/p4/<build>/`, each in the same layout.
  The installer never moves one, as a Pi may run from its paths: a build there counts as installed, `current` and
  `previous` may name either folder, new builds go into `pi-roam/`, and so does a reinstalled one. Pruning treats both
  folders alike and removes `p4/` once it is empty; an uninstall removes the install folder, both with it.
- **Pruning** keeps `current`'s build, `previous`'s, every build a running process runs from (a command line in `ps`
  naming `install/pi-roam/<build>/`, or `install/p4/<build>/`: the launcher resolves its real path, so every Pi's
  supervisor, server and workers name their build), and the pieces they point at; it removes the rest, and staging
  folders whose installer is gone. When `ps` cannot be read it keeps every build.
- **The machine part** runs `pi-env install` from the build's own daemon; pi-env copies it into its data folder and runs
  its service from there (`packages/env/docs/agent.md`). The machine mode does the same from a temporary folder and
  keeps nothing else.

## What this replaces

Radius's control plane serves pi-env's installers today (`radius/packages/control-plane/src/web/views/pi/install.ts`,
`install-sh.ts`, `install-ps1.ts` at `/pi-env/install.sh` and `/pi-env/install.ps1`): they download the whole
`@earendil-works/pi-env` package (every system's daemon) from npm, check its integrity, take one daemon out and run
`pi-env install`. The switch:

1. `mintPiServerEnrollment` (`radius/packages/control-plane/src/pi-servers.ts`) gives pi.dev's commands: done for `sh`
   (`curl -fsSL https://pi.dev/roam/install.sh | PI_ENV_CODE=CODE sh -s -- --machine --gateway URL`); the PowerShell
   command stays Radius's `/pi-env/install.ps1`, shown as experimental in Pi and in Radius, until pi.dev has
   machine mode in `install.ps1`;
2. once both scripts support machine mode, Radius's two routes redirect to them (`curl -L` and `irm` follow redirects, so
   commands already shown keep working);
3. once the shown commands have expired with their enrollment codes, the routes, the scripts and their tests are
   removed.

The installer keeps what those scripts handle: Termux and Android, Rosetta (an x64 shell on Apple silicon gets the
arm64 daemon), a temporary folder in `~/.cache` (`/tmp` may be mounted `noexec`), SHA-256 with `sha256sum`, `shasum`
or `openssl`, and the enrollment code on standard input, never on a command line.

## Open

- **Signing the manifest.** The trust is TLS to dl and the SHA-256 the manifest gives, as Radius's script trusts
  npm. An Ed25519 signature of the manifest is checked by `pi-roam upgrade` in Node easily; in `sh` only with OpenSSL
  3, which macOS lacks.
- **Names:** the URL on pi.dev.
- **pi-env per system for the server:** "both" downloads all eight daemons; fetching a remote system's daemon from
  dl when an SSH host first needs it would leave seven out.
- **Analytics** (ERNDL-1795): pi.dev counts the script's downloads; dl's downloads do not reach pi.dev.
- **The old prefix `/_p4/`.** The base's routes live under `/_pi-roam/`, and the links the server makes name it (the
  owner link `/_pi-roam/sign-in/owner/#<token>`, invite links, the device link, Radius's `join_prefix`); the macOS and
  Windows apps ask there (`/_pi-roam/signed-in`, a Radius Pi's `/_pi-roam/sign-in/radius/`) and take an owner link or
  a route under either prefix. Every base route is served under the old `/_p4/` too (`baseRoutes`, the base's in
  `src/base-routes.ts`, the sign-in plugin's in its `base-routes.ts`; a page asked there names its addresses there,
  `asRequested`): desktop apps released before the rename ask there (`/_p4/signed-in`, `/_p4/sign-in/radius/`,
  `/_p4/sign-out`), and Radius's shell (another repository) still opens `/_p4/sign-in/radius/`. Once no desktop app
  from before the rename is in use and Radius's shell opens `/_pi-roam/sign-in/radius/`, `/_p4/` goes:
  `OLD_BASE_PREFIX` in `src/app.ts` and `src/base-routes.ts` (with `test/base-routes.test.ts`) and its uses in
  `src/server.ts` (`SIGNED_IN`, `pageFacet`); the sign-in plugin's `base-routes.ts` with its uses (`invite.ts`,
  `owner.ts`, `device-link.ts`, `providers.ts`, `sign-out.ts`) and its tests' cases for `/_p4/` (`base-routes.test.ts`,
  `invite.test.ts`, `owner.test.ts`, `providers.test.ts`, `sign-out.test.ts`), the boot test's and the Radius
  plugin's (`OLD_SIGN_IN_ROUTE` in `test/remote-world.ts`); the `_p4` segment
  `src/things/pi-relays.ts` refuses (`BASE_SEGMENTS`, with its cases in `test/things/pi-relays.test.ts`); the host
  bridge's rule (`known` in `plugins/host-bridge/spec/reference-window.ts`) and its conformance case for `/_p4/`; and
  `/_p4/` in the apps' own prefixes (`PageRoute.ownPrefixes` in the macOS app, `PageSignIn.OwnPrefixes` in the
  Windows app) and the macOS app's deep link refusal (`DeepLink.swift`).
