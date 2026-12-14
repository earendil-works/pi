# Installing Pi Roam from the command line (planned)

How a person installs Pi Roam with one command, `curl … | sh`, from `dl.earendil.com`. The command can install the
whole thing (the `p4` server and its machine) or only the machine (pi-env, enrolled with Radius). None of this is built
yet ([ERNDL-1827 Install Pi Roam from a terminal](https://linear.app/earendil/issue/ERNDL-1827)). The Mac app
(`apps/p4-mac`) and the Windows app (`apps/p4-windows`) keep their own packages and updaters; this is the install for
a terminal: macOS and Linux first, then Windows.

## The two modes

```sh
curl -fsSL https://pi.dev/roam/install.sh | sh                                          # both: the server and its machine
curl -fsSL https://pi.dev/roam/install.sh | PI_ENV_CODE=CODE sh -s -- --machine --gateway URL   # the machine only
```

- **Machine only** (`--machine`): this machine's pi-env daemon, then `pi-env install` with the options it takes today
  (`--gateway`, `--code`, `--code-stdin` or `PI_ENV_CODE`, `--name`; `packages/env/docs/agent.md`). This is what
  Radius's "Add machine" and "Re-enroll" commands run. No Node, no p4.
- **Both** (the default): Node, pi-env and p4 for this machine, the `p4` command on `PATH`, and the machine part as
  above, from the same pi-env piece, so the enrolled agent and the server's daemons are one version at install time.

The installer is a POSIX `sh` script served by pi.dev (`public/roam/install.sh` in the pi.dev repository), and a
PowerShell script beside it (`install.ps1`), the machine mode first. They download only from `dl.earendil.com`.

## The pieces

A build is three kinds of piece, so an update downloads only what changed, and a machine-only install downloads one
small file:

| Piece | File | One per | Changes when | Machine | Both |
| --- | --- | --- | --- | --- | --- |
| Node | `node-<node>-esbuild-<esbuild>-<os>-<arch>.tar.gz` | platform | the Node pin or p4's esbuild moves | no | its platform's |
| pi-env | `pi-env-<version>-<system>.tar.gz` | system pi-env ships for | the daemon pin moves | its system's | all eight |
| p4 | `p4-<build>.tar.gz` | build | every build | no | yes |

- **Node:** `bin/node` and `LICENSE` of the official build from nodejs.org, checked against the pinned hashes, the
  binary unchanged (Node signs its macOS binaries); and `bin/esbuild`, the native binary of the esbuild version p4
  depends on (`apps/p4/package.json`), for the platform. No npm: p4 never runs it, and starts every process of its own
  with `process.execPath` (the supervisor in `src/bin.ts`, the workers in `plugins/runner/worker-process.ts`). The
  Node version is the one `apps/p4-mac/scripts/node.env` pins, which gets each platform's hashes: the Mac app and the
  command run one Node.
- **pi-env:** one system's daemon in the layout of pi-env's `bin/`, `pi-env-<system>/pi-env`, so the pieces of one
  version unpack into one folder that `P4_PI_ENV_DAEMONS` names (`src/daemons.ts`). The version and the daemons are
  the ones `apps/p4-mac/scripts/pi-env-daemons.txt` pins. A server needs every system's daemon, because it deploys
  them to SSH hosts; a machine needs its own.
- **p4:** the `node_modules` of `npm run release:p4:local`'s install (`scripts/release-local.ts`), without npm's `.bin`
  links, pi-env's `bin/` and the `@esbuild/<platform>` package: what is left is JavaScript and the same for every
  platform. `<build>` is the build's version: its commit's committer time in UTC to the minute (`202612140837`), as
  the Mac app's (`apps/p4-mac/scripts/build-version.sh`).

A file's name says what is in it, and a name never comes back with other bytes: the Node pin, the esbuild version, the
pi-env version and the build are in the names. Archives are gzip, not xz: `tar -xzf` works on every system the machine
mode serves, including Termux and minimal containers, where `tar -J` often does not.

### Platforms

| System | Both | Machine only |
| --- | --- | --- |
| macOS arm64, x64 | yes | yes |
| Linux x64, arm64 with glibc | yes | yes |
| Linux with musl (Alpine) | no: nodejs.org has no official build | yes |
| Android (Termux) | no: nodejs.org has no official build | yes |
| Windows x64, arm64 | later: a `.zip` Node piece and `install.ps1`'s both mode | yes |

The installer refuses "both" where it has no Node piece, and says `--machine` works there. After unpacking, it runs
`node --version`: a Linux whose glibc is older than the official build needs fails there with a message, not at the
first start.

## The manifest

Each channel of the app on dl has a manifest, `https://dl.earendil.com/<app>/<channel>/manifest.json`, naming the
current build's pieces by exact file; there are no version ranges, so every install is a combination CI tested.

```json
{
	"format": 1,
	"build": "202612140837",
	"sha": "<the build's full commit SHA>",
	"node": "v26.13.1",
	"piEnv": "1.9.0",
	"pieces": {
		"p4": { "file": "p4-202612140837.tar.gz", "sha256": "<hex>", "size": 31457280 },
		"node": {
			"darwin-arm64": { "file": "node-v26.13.1-esbuild-0.28.2-darwin-arm64.tar.gz", "sha256": "<hex>", "size": 29360128 },
			"linux-x64": { "file": "node-v26.13.1-esbuild-0.28.2-linux-x64.tar.gz", "sha256": "<hex>", "size": 18874368 }
		},
		"piEnv": {
			"android-arm64": { "file": "pi-env-1.9.0-android-arm64.tar.gz", "sha256": "<hex>", "size": 4718592 },
			"linux-x64": { "file": "pi-env-1.9.0-linux-x64.tar.gz", "sha256": "<hex>", "size": 5242880 }
		}
	}
}
```

The keys of `node` and `piEnv` are systems as pi-env names them (`<platform>-<arch>`: `linux`, `android`, `darwin`,
`windows`; `x64`, `arm64`). Every file is `https://dl.earendil.com/<app>/<channel>/files/<file>`. The installer
checks each download's size and SHA-256 against the manifest before it unpacks anything.

## dl.earendil.com

dl (`src/dl/` in the earendil-pkg repository) serves desktop apps today: a channel's feed is a Sparkle appcast or an App
Installer file, its files are `.dmg`, `.delta`, `.msix` or `.msixbundle`, and a channel has one current file. The
command needs:

- **A JSON feed kind**, `manifest.json`, checked as the XML feeds are: it parses, has `format` 1, and every file it
  names is an uploaded file of the channel with the size the manifest gives.
- **`.tar.gz` files** (and `.zip` with the Windows pieces), served as downloads like the others.
- **The current build** of `GET /<app>/<channel>` is the p4 piece; `/download` has no use for a command install (the
  website shows the install command).

What dl does already holds: a file the published feed lists is never replaced, and an upload with that name and the
same SHA-256 answers `200` with `existing: true` without reading the body. CI then sends every piece of a build each
time, and dl stores only new bytes; a pin reused with other bytes is refused with `409`. Files no feed lists expire,
so the pieces the current manifest names stay. Each piece is well below the 100 MB a request body may carry.

## The build

A release workflow in this repository (as `p4-mac-release.yml` is for the Mac app) builds a commit newer than the
channel's (`apps/p4-mac/scripts/channel.sh`'s rule), after `p4-release.yml`'s release test passed on it:

1. the Node pieces from nodejs.org's archives, checked against `node.env`, with esbuild's binary of p4's version for
   each platform from npm, checked against the repository's `package-lock.json` integrity;
2. the pi-env pieces from the pinned pi-env release, checked against `pi-env-daemons.txt`;
3. the p4 piece from `release:p4:local`, which keeps refusing to build without every daemon (the release test needs
   them), with pi-env's `bin/` taken out afterwards;
4. the publish, one channel at a time, as `apps/p4-mac/scripts/publish.sh` does: every piece, then the manifest, each
   request with a GitHub Actions OIDC token for dl, from a job of the channel's environment.

## On disk

The pieces are kept apart, each once, and a build is a folder that points at the pieces it runs with. The folder's
place joins the layout in `packages/env/docs/paths.md` when it is built: `~/Library/Application Support/Pi/Install` on
macOS, `$XDG_DATA_HOME/pi/install` on Linux (default `~/.local/share/pi/install`). The Mac app's `Runtime` folder is
not used: a server started from there is the app's.

```
install/
  node/node-v26.13.1-esbuild-0.28.2-darwin-arm64/bin/{node,esbuild}
  pi-env/1.9.0/pi-env-<system>/pi-env           every system's daemon
  p4/202612140837/node_modules/…
  p4/202612140837/node   -> ../../node/node-v26.13.1-esbuild-0.28.2-darwin-arm64
  p4/202612140837/pi-env -> ../../pi-env/1.9.0
  current                -> p4/202612140837
```

- **The `p4` command** is a small `sh` launcher in `~/.local/bin` (the installer offers to add it to `PATH` in the
  shell's profile, as pi.dev's coding agent installer does). It resolves `current` once and runs that build's
  `node/bin/node` on `node_modules/@earendil-works/p4/dist/p4.js`, with `P4_PI_ENV_DAEMONS` set to the build's
  `pi-env` and `ESBUILD_BINARY_PATH` to its `node/bin/esbuild`. Node is never put on `PATH`: the person's own `node`,
  and what the agent's commands find, stay theirs.
- **An update** (the installer run again; later `p4 upgrade`, which reads the same manifest) downloads the pieces not
  there yet, unpacks the build, and then switches `current` by writing a new link beside it and renaming it over it. A
  running server keeps the paths it started with, its workers too, until `p4 restart`.
- **Pruning** keeps `current`'s build, the build before it, the build a running server runs from (`p4 status`' pid),
  and the pieces they point at; it removes the rest.
- **The machine part** runs `pi-env install` from the build's own daemon; pi-env copies it into its data folder and runs
  its service from there (`packages/env/docs/agent.md`). The machine mode does the same from a temporary folder and
  keeps nothing else.

`P4_PI_ENV_DAEMONS` and `ESBUILD_BINARY_PATH` are p4's own. They must not reach the commands the agent runs: a
project's own esbuild of another version refuses a binary of another version. Check what the agent's command
environment inherits from the server's before the launcher sets them.

## What this replaces

Radius's control plane serves pi-env's installers today (`radius/packages/control-plane/src/web/views/pi/install.ts`,
`install-sh.ts`, `install-ps1.ts` at `/pi-env/install.sh` and `/pi-env/install.ps1`): they download the whole
`@earendil-works/pi-env` package (every system's daemon) from npm, check its integrity, take one daemon out and run
`pi-env install`. Once the machine mode ships, in `sh` and in PowerShell:

1. `mintPiServerEnrollment` (`radius/packages/control-plane/src/pi-servers.ts`) gives pi.dev's commands;
2. Radius's two routes redirect to pi.dev's scripts (`curl -L` and `irm` follow redirects, so commands already shown
   keep working);
3. once the shown commands have expired with their enrollment codes, the routes, the scripts and their tests are
   removed.

The installer keeps what those scripts handle: Termux and Android, Rosetta (an x64 shell on Apple silicon gets the
arm64 daemon), a temporary folder in `~/.cache` (`/tmp` may be mounted `noexec`), SHA-256 with `sha256sum`, `shasum`
or `openssl`, and the enrollment code on standard input, never on a command line.

## Open

- **Signing the manifest.** Today the trust is TLS to dl and the SHA-256 the manifest gives, as Radius's script trusts
  npm. An Ed25519 signature of the manifest is checked by `p4 upgrade` in Node easily; in `sh` only with OpenSSL 3,
  which macOS lacks.
- **Names:** dl's app (`pi-roam`?), the channels (`nightly` first), the command (`p4` for now; `pi` is the coding
  agent), and the URL on pi.dev.
- **The default gateway.** Radius's scripts take it from the deployment serving them, so staging enrolls with staging;
  pi.dev's script defaults to production, and Radius's commands keep naming the gateway.
- **Enrolling in "both"**: at install, as the machine mode (a device flow without a code), or later from the Pi's
  Radius sign-in.
- **pi-env per system for the server:** "both" downloads all eight daemons now; fetching a remote system's daemon from
  dl when an SSH host first needs it would leave seven out.
- **Analytics** (ERNDL-1795): pi.dev counts the script's downloads; dl's downloads do not reach pi.dev.
