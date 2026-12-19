# Machines

Machines are where sessions work: the agents' coding tools and terminals run there, and people's Files and terminals
reach them. This plugin owns the machine interface every machine kind implements (This device, SSH hosts, Radius
machines), This device itself, and the machine rule that says who may use a machine: a person needs Use, an agent Work.

## What it adds

- **Machines** (interface `pi.environments.machine`): what every machine kind implements, each kind from its own
  plugin: `pi.environments.this-device` (this plugin), `pi.ssh.host` (`pi.ssh`), `pi.radius.machine` (`pi.radius`).
  Machines are configuration, shared through their place: their Settings have no Share of their own. Every machine
  has a status, `ready` or `unavailable` (after a failed connect, until one succeeds), and three ticks:
  - See (`read`, people, Viewer): see the machine and its status.
  - Use (`use`, people, Participant): start sessions and work there; includes See.
  - Work here (`work`, agents, Viewer): the session's agents run commands there.
- **This device** (kind `pi.environments.this-device`): the machine Pi's server runs on, one per Pi, at Global, named
  "This device". The plugin makes it (again, if it is deleted); nobody else makes one. It has no ticks of its own. It
  may also be one of the owner's machines at Radius, through the computer's own Radius agent (`pi.radius`: "Add this
  device to Radius" on its Settings): other Pis then reach it as a Radius machine, while this Pi keeps it as This
  device.
- **The machine rule**: the one check every plugin asks before a machine is used (a session's location, a scratch
  folder, Files, terminals, port forwards): a person needs Use on the machine at the place, a session's agents Work,
  Pi's server always may. Its refusals read "This machine is not available here.", "You may not use this machine
  here." and "Agents may not work on this machine here."
- **The machine list** (`Machines`): the machines a person or a session's agents present at a place are let in on, by
  name, each with whether they may use it, whether a new session's agents may work there, and its status. The start
  screen's and a session's location pickers and Home's Machines card show it.
- **Connections**: the server keeps one connection per machine, made at its first use and shared by everyone, closed
  when the machine is deleted or a change of its settings needs a new one. On a session's worker it gives the agents'
  tools their environment on the machine their conversation works on, and lets other plugins start programs, send HTTP
  requests and write uploads there (stdio MCP servers, `mcp.json` servers named by URL, generated images).
- **Shell for commands and Shell for terminals** (a part of every machine's Settings): the machine's shells (terminal
  profiles) as its pi-env daemon lists them, twice: the one its agents' commands run in, and the one a terminal opens
  when none is named (a person's New before they pick one, the agents' terminals), each checked, "Refresh shells" to have
  the daemon look anew. On Windows: PowerShell, Command Prompt, Git Bash and each WSL distribution; elsewhere bash and
  the person's own shell. One of each per machine, for every session: the daemon's defaults (for commands bash, for
  terminals the user's shell; on Windows PowerShell for both), saved the first time anything reads the machine's shells
  (its Settings, a terminal, the agents' first request there), until a person picks another. A shell saved that the
  machine no longer has fails what runs in it, and Settings marks it "Not found on the machine now".
- **A machine's Settings** end with the parts other plugins add to every machine (the terminals plugin's list of the
  machine's terminals). This device's Settings show those and the shells.

## For agents

No tools of their own: this plugin gives the coding tools (read, write, edit, bash; `pi.tools`) and terminals the place
they run, the machine and folder of your conversation's location, while your session's agents hold Work on that
machine. Your prompt's `machine` section says where, and which shell the bash tool's commands run in: "Tools run on
<machine>, in <folder>. The bash tool runs commands in PowerShell: write them in PowerShell 7.", or "No machine is
available here: commands cannot run." The tool keeps its name, `bash`, whatever the shell.

- Machines at a place: `pi__things__workspace__things({ kind: "pi__environments__machine" })` lists the things of
  every machine kind; a row's `thing` is what a `machine` parameter takes, its `may` holds `work` where you may work.
- Moving: `pi__sessions__session__configure({ location: { folder, machine } })` (`pi.sessions`) moves your conversation to
  a folder on another machine; it needs Work there and a folder the machine has.
- Some powers need Work on This device itself: every plugin tool (`pi.control`: apply, restart, config, list, switch,
  the plugin sources, a new plugin), the docs' file paths (`pi.docs`).

```ts
const machines = await tools.pi__things__workspace__things({ kind: "pi__environments__machine" });
const box = machines.find((m) => m.name === "build-box" && m.may.includes("work"));
if (box === undefined) return "no build-box I may work on here";
await tools.pi__sessions__session__configure({ location: { machine: box.thing, folder: "/home/ann/code/webshop" } });
```

## For people

- **Settings → Things** of a place lists its machines under the heading "Machines". This device is at Global; an SSH
  host is added with New (the add sheet groups machine kinds under "Machines", `pi.ssh`); Radius machines come from
  the Pi's Radius sign-in (`pi.radius`).
- **Share** of a place, or a role on a machine, decides who uses it: Participant gives people Use, any role gives a
  session's agents Work. To keep agents off a machine, take their role away there, or disable the machine at a place
  (Disable here).
- **The start screen** and a session's location picker offer the machines you may use; an offline machine shows as
  offline.
- **A machine's Settings → Shell for commands** picks the shell its agents' commands run in, **Shell for terminals** the
  one its terminals open (yours with New until you pick another in its menu, and the agents'), for every session
  there; only people with Use choose them. Both start as the machine's own defaults; after installing a shell, Refresh
  shells lists it to pick.

## Rules

- The rule is asked at every use: a role taken back stops the next command, file read or terminal open;
  a call already running finishes. A program the agents started keeps running when Work goes; its starter decides.
- Work is the agents' from Viewer up, so any role the session's agents have on a machine, or at a place above it,
  lets them work there; Use is people's from Participant up.
- A machine the device policy blocks is never connected to. Device policy may restrict machines as a whole (an entry
  for the interface binds every machine kind) or a kind that lets it (SSH hosts); This device is never restricted.
- Each machine has an uploads folder, one folder per session below it (files a message attaches, images the agents
  make), and a scratch root beside it for the scratch folders new sessions may start in, both in Pi's data folder on
  that machine (`~/.local/share/pi/uploads/<session>` on Linux; pi-env's `packages/env/docs/paths.md` for the others).

## Configuration

- `PI_ROAM_LOCAL_PI_ENV=1`: This device runs wholly through pi-env's daemon, as remote machines do (for tests). Without
  a daemon the server refuses to start. Without the flag This device's files are read and written on Node, and its
  commands, file listings and programs go through the daemon where one is found (on Windows the server refuses to start
  without one); with none (Linux, macOS) everything runs on Node, commands in bash.
- `PI_ROAM_PI_ENV_DAEMONS`: a folder laid out as pi-env's `bin/`, the only place the daemons are found when set
  (`pi:testing`).

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.

`pi:target-api` ("7. Interfaces: one contract, many kinds", "Interface-wide consumers"), `pi:harness` ("Models and
environments", "Prompt sections"), `pi:sessions` ("The session workspace", "Models and locations"), `pi:pi-roam`
("Sessions and agents"). Related plugins: `pi.ssh`, `pi.radius` (the other machine kinds), `pi.sessions`, `pi.tools`,
`pi.terminals`, `pi.files`, `pi.ports`, `pi.home`.
