# Pi Roam

One Pi per person: a server on your machine with a worker per session, and the command `pi-roam` that runs it, built on
Chord and Durable, to the target API (`docs/target-api.md`). This is its base (the server, the session workers, the
command, the API plugins import) and its built-in plugins (`plugins/`, below). Further kinds and apps are plugins too. Node 26.15.1 or newer; the page needs a browser with the Navigation API (Chrome 102,
Safari 26.2, Firefox 147 or newer), and says so in one without it.

## The command

```text
pi-roam                 start the Pi's server in the background unless it runs; print its port (and, with a sign-in
                        plugin, an owner link)
pi-roam login           get into the Pi, started unless it runs: sign it in to Radius, which opens it from any browser
                        (--radius), or a fresh owner link for this machine (--link); asks which
pi-roam logout          sign the running Pi out of Radius
pi-roam server          run the server in the foreground
pi-roam status          whether it runs: its port, where it listens, pid, data directory, version, build, start time
                        and session workers
pi-roam stop            stop it; returns once it is gone (after --wait seconds, at least 1, it kills it and the workers
                        it names)
pi-roam restart         stop, then start this build in the background, listening as before unless a listen flag is given
pi-roam apply           build the plugins changed since the start or the last apply, roll them out, and name the base
                        files changed since the start ("restart needed": `pi-roam restart` applies them)
pi-roam list            the Pis on this machine and their state (--json: as one JSON object, for the apps that read it)
pi-roam paths           where the Pi keeps its files (--json: as one JSON object)
pi-roam config [check]  its config files: each layer's sources, what they may show, problems and what each owner did
                        with each entry; check reads everything again and waits for the owners (exit 1 on a problem);
                        --json
pi-roam plugin new      make a plugin repository in a new folder (--name, --description, [--title], [--release <release>]),
                        outside every plugin root, and add it to the running Pi as a plugin source (no Pi running: made
                        here, then `pi-roam plugin install <folder>` after a start); the guide is
                        docs/writing-plugins.md
pi-roam plugin check    check a plugin's repository (the working folder by default) as Pi Roam would load it, no Pi
                        asked: one line per finding (--json: the findings), exit 1 on an error
pi-roam plugin off|on   turn plugins off or on in the running Pi (--only: the named ones alone); refused with why when
                        another plugin needs one or one needs another; a stopped Pi takes pi.json's plugins.off and
                        plugins.on
pi-roam plugin list     the running Pi's plugins: where each comes from, on or off, what locks it, what it needs and
                        lacks (--json: for programs)
pi-roam plugin install <source> [--yes]
                        install a plugin source (npm:, git:, a git URL, a folder) on the running Pi, with the plugins it
                        requires that say where they come from: it shows all it found and asks once (--yes: doesn't)
pi-roam plugin remove|retry <source>
                        remove an added source (asking first where other plugins need its own), try one again
pi-roam plugin update [<source>] [--yes]
                        update one, or every source with an update; one whose new version requires more plugins shows
                        them and asks once (--yes: doesn't)
pi-roam plugin check-updates|sources [--json]
                        every plugin source with its version and state; check-updates asks their registries first
```

`--pi <name>` names a Pi; without an option it is the default Pi, named `default`, on port 8799. A Pi keeps each kind
of file where its system puts it (the layout every Pi tool shares:
[pi-env's docs/paths.md](../../packages/env/docs/paths.md)); `pi-roam paths [--pi <name>] [--json]` says where:

| What | macOS | Linux |
| --- | --- | --- |
| config: `pi.json`, `plugins/` (what you write) | `~/.config/pi/server/<name>` | `$XDG_CONFIG_HOME/pi/server/<name>` |
| data: its stores, sign-ins and sockets (the data directory); `plugin-sources/` and `plugin-copies/` (`sources`, `copies`) | `~/Library/Application Support/Pi/pis/<name>` | `$XDG_DATA_HOME/pi/pis/<name>` |
| state: `logs/server.log` | `~/Library/Logs/Pi/pis/<name>` | `$XDG_STATE_HOME/pi/pis/<name>` |
| cache: Node's compile cache | `~/Library/Caches/Pi/pis/<name>` | `$XDG_CACHE_HOME/pi/pis/<name>` |

On Linux (and every other POSIX system but macOS) an `XDG_*` variable that is an absolute path moves its kind; unset,
its default is `~/.config`, `~/.local/share`, `~/.local/state` or `~/.cache`. On macOS no variable is read (an app
started from Finder does not see a shell's variables, and the command and the Mac app must find a Pi in one place).
Every Pi also loads the plugins of `~/.config/pi/plugins` (the config family folder, which every Pi tool may read);
of two plugins with one name, the Pi's own loads and the other is listed as a problem on the Plugins page (Chord's
discovery reports every copy it leaves out). The agents' files (`AGENTS.md`, `mcp.json`, `skills/`, `prompts/`) are in
`~/.config/pi` in the home of every machine the agents work on, on Linux too (`%USERPROFILE%\.config\pi` on
Windows). `--dir <path>` keeps all of a Pi in one directory (its log in `logs/`,
its cache in `cache/`), its plugins in `plugins/` there alone. An agent's tools on this device are told to leave the
data and state directories alone; the config is not hidden, so an agent can work on your plugins (with `--dir` it is in
the data directory, so hidden too).

Every directory of a Pi but its config is made private at each start and refused when its parent is not the owner's
or root's, or writable by every user without the sticky bit (only that parent is checked, no ancestor above it:
ERNDL-1059). The config is yours: Pi Roam reads it and never writes, makes or `chmod`s anything there (a read-only
folder home-manager made is fine); the one thing it makes is a missing plugin root, 0700, under a folder of yours it may
write to. A config folder, config file or plugin root others may write to, or a group other than your own private
group, is refused: it holds what the server reads and runs, so check what is in it, then `chmod o-w` (or `g-w`) it. A
socket path holds at most 103 bytes on macOS and 108 on Linux and Android; when the data
directory's sockets (`<data directory>/supervisor.sock`, the longest) are longer, Pi Roam binds and connects them
through a short link to the data directory, in the user's temporary folder on macOS and in `$XDG_RUNTIME_DIR` elsewhere
(without it such a data directory is refused). A Pi listens on `pi.json`'s `port` when it names one; else every Pi but
the default takes a free port at its first start and keeps it in its data directory (`port.json`). `--port <n>` names
the port for one start.

By default a Pi listens on 127.0.0.1 alone. For a reverse proxy on another machine or outside a container, `--host 0.0.0.0` (one
start) or `pi.json`'s `"host": "0.0.0.0"` listens on every IPv4 interface, loopback included (no IPv6 listener yet).
The admission is the same either way: a request on another address is admitted only for a host name the Pi allows
(Public address's, `--public-host`), never as local, so `localhost` and an IP address you didn't list are refused.
What that means for the setup:

- Pi treats those requests as https and can't tell whether TLS was used: the proxy terminates TLS and passes the
  browser's `Host` with its port, and WebSocket upgrades (`/chord`). Caddy does both as is; nginx needs
  `proxy_set_header Host $http_host`, `proxy_http_version 1.1` and the `Upgrade` and `Connection` headers.
- The hop from the proxy to Pi is clear text, sign-in tokens included: keep it on a private network or a tunnel
  (WireGuard, SSH), never across one others can read.
- The page's and the plugins' addresses also answer with `/pwa` in front (`/pwa/x/<plugin>/…` is `/x/<plugin>/…`: where
  the app on an Android phone lives). A proxy that blocks or protects one of them has to do the same for it under
  `/pwa`. Pi's own (`/_pi-roam/…`: sign-in, invites) have one address.
- A host name is no secret and no access control: anyone who reaches the port skips the proxy and whatever it checks
  (a login, a client certificate, a rate limit). Firewall the port to the proxy.

`--public-host <name>` admits one more host name, so the first sign-in works through the proxy before any is listed:
the start prints the owner link at `https://<name>` too. It lasts through restarts until `pi-roam stop`, or a `pi-roam
restart` with other listen flags; Public address's Settings show it among the other allowed names,
and removing it there doesn't end it. Add it under Public address to keep it across starts. A start that asks a running
Pi for a `--host` or `--public-host` it doesn't have is refused: restart it with them. `pi-roam status` says where it
listens.

**Config files** (`pi.json`, and the files plugins declare: `mcp.json`, `models.json`, `keybindings.json`) are read
from the Pi's config folder and from the machine's device policy: `/etc/pi/<file>` then `/etc/pi/<stem>.d/*.json` on
Linux, `/Library/Application Support/Pi/…` and the managed preferences `com.earendil.pi` (key `Policy`, for
`pi.json`) on macOS, the registry value `HKLM\SOFTWARE\Policies\Pi\Policy` on Windows. Device policy files must be
root's (macOS: also the `admin` group's) and writable by nobody else, every link and folder on the way included. A
device policy `pi.json` that doesn't read or validate refuses the start, with the file, the place in it and why. Its
`plugins` section says which plugins load (`ownFolder`, `sources`, `allowSources`, `required`, `deny`; target §28): it
is read at each start, so an edit applies at the next restart (the Plugins page says what would change). An admin's
folder source must be root's alone on its whole path. The device policy's npm and git sources are installed at the
start, before anything loads: the first start with a new one needs the network, and with none (and no earlier copy) it
fails, saying which. NixOS writes the file with `environment.etc."pi/pi.json".text = builtins.toJSON { … };`.
Admins replace files atomically (a rename, a link swap, as NixOS and home-manager do): an edit seen half-written is
waited out for half a second, never longer. `pi.json`, `keybindings.json` and `models.json` take `//` comments and
trailing commas.

A session that names no folder works in This device's home folder: the server user's home (`os.homedir()`, so `$HOME`
on POSIX systems, `%USERPROFILE%` on Windows). Folders keep their machine's spelling (`/home/anna`, `C:\Users\anna`).

A Pi of the earlier layout (`~/.pi/p4/<name>`) is not moved for you: stop it, then move `pi.json` and `plugins/` to its
config directory, `logs/` to its state directory, the vault's key folders (`~/.pi/p4/.<name>.secrets-key-*`) beside
its data directory, and the rest to its data directory itself, as `pi-roam paths --pi <name>` names them; its cache can
go. The Mac app then signs in once more (it keeps its website data per data directory). The agents' files in
`~/.pi/p4` (`AGENTS.md`, `mcp.json`, `skills/`, `prompts/`) move by hand too, to `~/.config/pi` on each machine the
agents work on.

The command talks to its Pi's server over a socket in the data directory (`server.sock`; the directory is private),
not over HTTP, and sends no token: the trust boundary is the OS user. Every process of the owner's user may stop or
apply (the owner's programs, plugins, an agent's tools); no other user can. On Windows the socket is a named pipe,
whose name any local user could take: there the server proves itself with a key in the data directory before the
command asks, so another user can keep a Pi from starting but never answer as it. Pi Roam runs on Windows, and every
command says first that "Pi Roam on Windows is in progress (ERNDL-1059)": a stop that has to kill ends each process at
once (no process groups, no graceful signals there), and SSH hosts refuse with those same words. The built-in key vault
works there, its key unencrypted beside the data directory and protected only by the profile's access list, which the
command says too.

A stop that has to kill a server that does not stop kills the session workers its status names. A server that does not
answer at all names none: its workers end once it is gone, unless they are stuck too.

The background server runs under a supervisor that starts it again after a crash (a server whose store failed exits
with an error for that), and at once when the server asks for a restart (the owner's Restart on the Plugins page);
what it prints is in `logs/server.log` in the state directory (`pi-roam paths` names it; `<dir>/logs/server.log` with
`--dir`).

## Session workers

A session's worker starts when someone holds an object on it and the route admits them: the server's own code always,
anyone else only while the session's agent thing lets them in (`SessionAccess`, declared by the base, served by the
sessions plugin; `docs/sessions.md`). A worker never reaches another session's worker. The runner plugin forks one
process per session, stops it after its idle time, and fails a session whose worker crashed (or lost its link) until a
retry or an apply; a stopped session stays stopped until a retry, an apply included.

## Plugins

A plugin imports Pi Roam only through its API: the base's entry points `@earendil-works/pi-roam/v1` (every host kind),
`/v1/server`, `/v1/worker`, `/v1/web` (with `/v1/web/kit` beside it for the base's component implementations), and the
built-in plugins' contracts, `@earendil-works/pi-roam/v1/<plugin>` and
`/v1/<facet>/<plugin>` (`package.json`'s `exports` patterns onto `plugins/<plugin>/contract*.ts`), each bundled into
its importer as a copy, so an edit of one is a reload; a web facet also the page's host packages, at Pi Roam's versions
(`docs/plugins.md`); its
own tests also `/v1/testing` (`testPlugin`: one facet built as production builds it, on a host of its own; `testServer`:
the real server with the built-in plugins and the plugins under test, workers as processes, clients signed in as any
principal the test names; `workerScripts`: a root's worker scripts as a Pi builds them, for a runner's or a wrap's
tests; `openPage`: a page test's server and headless browser, signed in as a person). The package ships the API's types
and source, and the host packages' types, so a plugin outside this repository type-checks against an installed Pi Roam
and runs its tests against it. `pi-roam apply` loads a changed plugin. An edit of the base (`src/`, the API's modules
included) is never loaded live: the apply names its files as restart needed (a checkout's bases are recorded at the
first apply; a release records none, its code changes by an upgrade).

## In the repository

- `docs/`: start at `docs/README.md`; how we work, `docs/process.md`; developing Pi Roam from a Pi that runs from your
  checkout and changes it, `docs/developing.md`.
- `src/`: base code (a restart changes it), only what must exist before plugins load: the process entries (`bin.ts`,
  `server.ts`, `worker.ts`, `supervisor.ts`), the Pis and their data directories (`files.ts`), the sockets that are the
  locks and the command's channel (`local-socket.ts`), what Pi Roam is (`app.ts`: its API, kinds and principals), the
  API (`src/api/v1/`), and the things layer (`src/things/`: kinds, workspaces, people and groups, ticks, the World,
  the lists, and the page's registries, view host and view order, served by the core facets `pi.things`;
  `docs/things.md`).
- `plugins/`: everything else, one directory per plugin: `runner` (a process per session); `control` (the command's
  `apply` and the owner's `ControlPlugins`); `things` (the things layer's pages and components: Settings, Share, the
  add, invite, manage and move dialogs, the person and group pages); `sign-in` (sign-ins by token, never a
  cookie, the owner link and the invite page); `auth` (external sign-in flows, attempts and their form, browser
  returns caught on Pi's own callback); `harness` (the agent's runtime on a session's worker: Durable with the
  kinds' parts and tools, `thingHarness` and `thingTools`, and the agents' things tools; the agent tools interface,
  under whose heading a place's Settings groups every kind giving the agents tools, and code mode's kind);
  `context` (the context tools: the agents' search and read of their conversation's earlier messages, and handoff);
  `sessions` (the session workspace kind and its agent thing); `transcript` (a conversation, and on the page the
  transcript and the composer, with its parts: buttons, completions and how files attach; the conversation's drop
  zone for files); `mentions` (mention types: `@` in the composer,
  mentions stored in an input and expanded for the agent at send, people and agents as the first type);
  `markdown-documents` (Markdown documents the agents and people write and edit live at once, and a
  person's comments on one sent to the session's agent); `canvas` (shared boards people and agents sketch on together:
  items with a box, a rotation and a style, who has a board open through Chord's presence, cursors and what is being
  drawn as events, snapshots its admins keep, a person's selection sent to the session's agent); `tools` (the coding tools: read, write, edit, bash, their output limits, and the file tools' cards); `model-tools` (the agents'
  `classify` and `generate_images` over the image and classifier models their model providers offer, with `models`
  listing them, by two switches; Pi ships none); `files` (a machine's
  files from a session: `Files` on the server, the download, page and upload routes, the Files pane and the File pane,
  the viewers any plugin adds, `FileViewers`; the composer's attachments, uploaded to the
  session's uploads folder; on a new-session screen held until the first send, then uploaded into the session it
  makes);
  `html-widgets` (HTML widgets the agent writes, every version kept, each shown in a sandboxed frame of its own origin
  through the widget route, the HTML itself the agents' only; the agents' `frames` (who has a widget open) and `run`
  (code in an open frame); a widget's `pi.send` to the session's agent, drawn in the transcript; its
  `pi.download`, a file saved once the person said so in Pi's question; errors an open widget
  hits reach the agents' next request, with who reported them);
  `terminals` (a session's terminals, kept by the machine's pi-env daemon so programs outlive the page, an apply and a
  restart: `Terminals` and the attach socket on the server, the agents' `terminal__*` tools, the Terminals pane below
  the chat, the running terminals in a machine's Settings);
  `vcs` (version control as a review: a session's repository stack from its base branch to the working copy, a range's
  files and diffs in the Changes pane, colored with the page's Shiki, word changes marked, unified or split; the
  session's review comments, a person's drafts sent to the agent as one message, the agents' `review__*` tools; the
  backends' registry, `VcsBackends`); `git` (the git backend: hardened `git` runs on the session's machine);
  `prompt` (instructions: a text people write that reaches the agents' prompt; AGENTS.md files: `AGENTS.md` files from
  the server's and the session's machine in the agents' prompt, by three switches, one seeded in Pi; skills: the
  skills on the session's machine listed in the agents' prompt and offered by `@`, by two switches, one seeded in Pi;
  prompt templates: the templates on the session's machine a person picks, by two switches, one seeded in Pi; Settings
  lists the files, the skills and the templates at the place);
  `docs` (the agents' `identity` section, what Pi and Pi Roam are, and their `pi__docs__tools__list` and `pi__docs__tools__read` tools over
  Pi Roam's shipped docs, `pi:<topic>`, and every plugin's README and `docs/`);
  `environments` (the machine interface, This device, the machine rule, the keeper of machine connections, HTTP
  requests sent from a machine); `ssh` (the SSH host machine kind: its connections, keys, the owners' ssh aliases);
  `mcp` (the MCP server kind: a Model Context Protocol server Pi's server connects to over HTTP or as a program on This
  device, its status and tools, its alias naming its tools, an HTTP server's OAuth sign-in kept in Secrets, its tools in
  the agents' code mode; the MCP files kind ("mcp.json" in Settings): the servers of `mcp.json` files, the session's
  machine's `~/.config/pi/mcp.json` and the project's `.pi/mcp.json`, run where the agents work (a program started there,
  or an address reached from there, its sign-in the MCP files thing's, made from the session's Settings, an MCP server
  added in Settings for the same server used instead), by two switches, one seeded in Pi; a session's Settings lists
  them with their status, and the entries not loaded with why; for both, a server whose tools are still coming is
  listed as connecting, and a script's call to one waits for it); `radius`
  (the Pi's one sign-in to Radius by browser or device code, Global → Radius connection, `RadiusAccess`; separate switches
  for Radius's models, a model provider kind of the plugin's own listing the gateway's models for the organization
  (refreshed every four hours and by Refresh), and its MCP server, both using that sign-in;
  Radius model providers with their own sign-in sign in independently; the Radius machines, synced from the owner's
  machines at Radius; remote access, this Pi opened through Radius by its owner, once switched on; the forward
  carriers of This device, its forwards kept in the plugin's store and carried on that link, and of the Radius
  machines); `ports` (port forwards: a program on a port of a machine reached at an address of its own, private to the
  owner or public; the carriers registry by machine kind, which knows no relay); `public-address` (the host names the
  Pi answers on besides localhost, one Public address seeded in Pi, followed by the HTTP admission); `providers`
  (the model provider interface and its kinds); `shell-env` (the login shell's environment on the server's machine,
  followed as its startup files change, for owners' `$NAME` key and header values); `secrets` (encrypted and sealed
  values, the default file vault and migration to macOS Keychain or a plugin vault); `backup` (backup targets, uploads,
  restore, and what a restore carries over on top of
  the restored Pi);
  `search` (the derived transcript index in `server/search.sqlite` under the data directory, created or replaced only
  at server startup and kept out of Radius backups; a person's session search and a worker's history search over it);
  `layout` (the pane grid); `preferences` (versioned personal values, their controls and the sections plugins add to the person's settings); `chrome` (the page's
  frame, the title bar and the app tiles, the person's settings, personal appearance and language); `home` (the home app: a
  fresh Pi's home, the Pi Roam intro, the app tiles and the first-start cards); `host-bridge` (the page's side of the channel to the desktop
  apps and the Radius shell, the script a page with no sign-in runs to tell its host, `signed-out.ts`, and the fixture
  every host's tests load, `spec/fixture/`); `coding` (the coding app and its workspace kinds);
  `debug` (Session Info: a session's pane with its worker's overview, a trace of its runs, the prompt
  and context in effect, its live tasks and every document and entry it stores);
  `translations` (the built-in plugins' catalogs in other languages, one folder per language).
- `test/`: tests of the base and of the whole (the topology of hosts in one process, end to end against real
  processes, the command, the release, an apply after an edit of a copy's base), their harness (`topology.ts`,
  `support.ts`, `until.ts`, `copied.ts`, `mutate.ts`: the mutation check's runner) and the tests' plugins (`test/plugins/`); a plugin's own tests sit in its
  `test/` folder.
- `bench/`: the benches (`skeleton.ts`, `runner.ts`, `route.ts`, `apply.ts`, `things.ts`, `lists.ts`, `archive.ts`,
  `environments.ts`, `providers.ts`, `harness.ts`, `codemode.ts`, `sessions.ts`, `session-lists.ts`, `transcript.ts`,
  `backup.ts`), their result format and readings (`bench/support/`),
  their plugins (`bench/plugins/`) and `npm run bench:compare`, the A/B of a base ref against this checkout
  (`bench/compare/`); their tests in `bench/test/` (`npm run test:bench`).

The languages besides English are offered automatically in the language preference by the built-in `translations`
plugin. Its web facet contributes catalogs for other plugins to `Translations`, leaving their English catalogs
untouched. `npm run check:translations` lists each language's untranslated keys in the built-in catalogs; `npm run
translations:english` prints the English texts (`-- --missing <locale>`: only those a language lacks).

From this directory, with Node 26.15.1 or newer: `npm run check`, `npm test`, `npm run bench:compare`
(`docs/testing.md`); `node --conditions=source --disable-warning=ExperimentalWarning src/bin.ts
start --pi <name>` runs a Pi from source under its supervisor (`server` in the foreground), the loop of
`docs/developing.md`. A local release
(Pi Roam built, packed and installed outside the repository as it would ship, then tested): from the repository root,
`npm run release:roam:local -- --out /tmp/pi-roam-release --force [--bench]`; the command is then
`/tmp/pi-roam-release/pi-roam`.
