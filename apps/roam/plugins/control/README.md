# Plugins

The owner's view of plugins: their state, Apply and restart, for people and agents; and the plugin sources (npm, git, a
folder): looked up, installed, updated, removed and retried, their updates checked (`pi.control.sources`). This doc
says what the owner, `pi-roam` and a session's agents can do with the Pi's plugins, and who may. The agents' tools
(`pi__control__plugins`) come through the plugin tools thing in effect (`pi.control.tools`, one of the agent tools: a
switch per tool), and each call still needs Work on This device.

## What it adds

- **The owner's view of plugins** (`pi.control.plugins`, on the server, owners only): every plugin with its state
  (needs install, failed, changed, loaded; refused and shadowed folders), the chip's status, Apply, Restart, the
  switches, each plugin's details, files and topics, Check again, and the device policy over plugins. The Plugins page
  draws it.
- **The plugin sources** (`pi.control.sources`, on the server): the npm packages, git repositories and folders the Pi
  installs plugins from, as the owner, the command and the agents see them; their update checks run once a day (and
  at the server's start), reading registries and remotes only, never installing.
- **The agents' tools** (namespace `pi__control__plugins`, behind code mode, where the plugin tools thing in effect has
  their switches on; its own `make`, `config` and `switch` in `pi__control__tools`), over
  `pi.control.agent-plugins`, admitted for a session's own worker only, and their cards in the transcript.
- **Server commands** for `pi-roam`, the owner's alone over the data directory's socket: `stop`, `apply`, `config`,
  `config-check`, `plugin-switch`, `plugin-list`, the plugin sources' (`plugin-preview`, `plugin-look-up` for older commands, `plugin-cancel`, and
  `pi-roam plugin install|remove|update|retry|check-updates|sources`) and `plugin-new`.

## For agents

`pi__control__plugins`; every tool needs Work on This device (the server's machine) for the session's agents, asked
at each call:

- `apply({})`: builds the plugins whose files changed and loads them on the server and in every session's worker (this
  one too: the call goes on), as `pi-roam apply`; open pages load the new web scripts by themselves, nobody reloads
  them. Answers `{ kind: "applied", plugins, record }`: the plugins it added, changed or removed (`name (path)`), and
  the record: each step's hosts with what failed and Chord's `file:line:column: text` lines, and `restartNeeded` with
  the base files changed. A failure is an error result, its value still the record. Not run again after a crash.
- `restart({})`: restarts the server, which loads changed base files; the main agent's only (a subagent restarts no
  server). Your run goes on after it, and the call answers `{ restarted: true }` only after the restart (at most 2
  minutes). Refused, the server running on, where no
  supervisor runs it (`pi-roam server`) or where it would not start on the checkout as it is (packages not installed as
  `package-lock.json` says, built files older than their sources, code not loading): the error says what to run
  (`npm ci --ignore-scripts`, `npm run build`). After a restart whose new server died before serving, it says how
  many starts died, their exits and the server's log.
- `config({ check? })`: the server's config files (`pi.json`, `mcp.json`, `models.json`, `keybindings.json` and the
  plugins' own) as `pi-roam config` prints them: per file its layers, its sources, the values it lets show (others
  `(set)`), its problems, each owner's entries with why. `check: true` reads every file again and waits for every
  owner's report. Nothing of a credential is shown.
- `list({})`: every plugin as `pi-roam plugin list --json` prints it: `name`, `title`, `description`, `origin`
  (earendil, installed, yours), `switch` (`required`; `free`; `locked` and by what), `state` (off, off_pending,
  on_pending, loaded, changed, failed, needs_install, refused, refused_running, shadowed), `requires`, `needs` (those of
  them missing, off or too old) and `lacking` (what each of those lacks, and where to install a missing one from).
- `switch({ plugins, on, others? })`: turns plugins on or off, as the Plugins page's switch and `pi-roam plugin on|off`,
  rolled out to the server, every worker and the pages. Refused whole for a required, locked or unknown plugin, and for
  one other plugins need (off) or needing plugins that are off (on): name them too, or send `others: "leave"`. A
  refusal and an `owed` answer (written, not everywhere yet) are error results. Turning off a plugin this session runs
  on ends this run; `list` says where the change stands.
- `sources({})`: the plugin sources: where each is listed (added here, `pi.json`, device policy), its version running,
  what it asks for, its plugins, its state, its last update check. `check_updates({})`: checks every source that
  follows something now.
- `install({ source, turnOn? })`: looks up, installs and rolls out a source (`npm:<package>[@<version|range|tag>]`,
  `git:<host>/<path>[@<ref>]`, a git URL, or a full folder path or `~/…`). Its server code runs on the server's machine
  with access to all of this Pi's data: install only what the person asked for. No confirm: the call shows in the
  transcript. `turnOn`: plugins the source's plugins require that are off, turned on after the install (the answer's
  `switched`); any other name refuses the install. With it come the plugins it requires that its `plugin.json` gives a
  source for (`requiresFrom`): one that isn't here is installed, one too old updated, all of it or nothing; the answer's
  `with` names each with its outcome and plugins, `notes` what was removed, stays off or came on: tell the person both.
- `remove({ source, anyway? })`: removes a source added here (one in `pi.json` is the file's to edit; the device policy's
  can't be): its plugins stop, their data stays. Refused, naming them, while other plugins need its own: ask the person,
  then send `anyway: true`. `update({ source? })`: to what the last check found, or every source with
  an update, with what the new version requires, as an install: tell the person what `changed.sources` and `notes` say.
  `retry({ source })`: the install or link again (it fetches, installs and rolls out code).
- `new({ folder, name, description, title? })`: writes a plugin repository into a new folder on the server's machine
  (plugin.json, a starter kind with a view and two tests, README, CHANGELOG, tsconfig and Biome config) and installs it
  as a folder source, as `pi-roam plugin new`. Answers `{ kind: "made", folder, files, install, lines, failed }`, or
  `{ kind: "replaced", folder }` when the control object was replaced before it answered (the folder may have been
  made: check it, never make it again). Read `pi__docs__tools__read({ doc: "pi:writing-plugins" })` first.

```ts
// after editing a plugin's files
const applied = await tools.pi__control__plugins__apply({});
if (applied.kind === "applied" && applied.record.restartNeeded.length > 0)
  await tools.pi__control__plugins__restart({}); // answers { restarted: true } after the restart
```

Not `pi-roam restart` from the agent's own shell: the Pi restarts, but the command is cut off with the session's worker,
where the tool answers after the restart. It is for moving to another build, which the tool never does (it runs the same
one again); on Windows the first time from a terminal outside the Pi (`docs/base.md`, "`pi-roam restart`").

## For people

- **The Plugins page** (owners only; the title bar's Plugins chip, Settings' "This Pi → Plugins", ⌘K's Plugins): the
  plugins in two groups, Yours (folders, npm and git) and Earendil, each with its switch and state; a plugin's view
  with its state, version, origin, failures per host, requirements, README, Changelog and topics, and **Check again**.
  Above the list, **Apply** while there is something to apply, and "Restart needed" with the files while base code
  changed, with **Restart** (confirmed) where a supervisor runs the server; "What changed" lists each plugin an Apply
  would take and why (`changes()`, read on demand). Plugin sources are added there ("Add plugin", under
  "Add and update"). The chip says what changed or failed ("1 plugin failed"). Anyone but an owner is told it isn't available.
- **The transcript** shows the agents' calls as cards: "Applied plugin changes" or "Apply failed", "Restarted the
  server" or "Restart failed", "Turned off pi.ssh", "Installed npm:@acme/polls", "Made a new plugin", and alike; an
  apply, a restart, a switch, a source change and a new plugin each are a row of their own. The row's title and
  **Open Plugins** icon both go to the Plugins page.

## Rules

- The agents' tools need Work on This device for the session's agents, asked at each call: a role taken back or This
  device disabled in the session refuses the next call. No person's approval per call: an agent with Work on the
  server's machine has a shell there already.
- The owner's view (`pi.control.plugins`) is the owners' alone; a session's agents never hold it.
- Any plugin that isn't required can be turned off and on again without a restart; required plugins and plugins
  locked by `pi.json`, the device policy or the base can't be switched.
- A failed build keeps the old code: every view keeps its last good code, and the failure shows on the Plugins page.
- An apply that reloads this plugin's own server code may lose its answer when its rollout outlasts the old object's
  drain (5 s): the tool answers `{ kind: "replaced" }`, no failure; a rollout that already started goes on. Check the
  Plugins page for the latest record and apply again if something is still changed.
- A source's credential is refused, never stored: credentials go in git's credential helper or the ssh agent.
- A plugin package declares the versions of Pi Roam it runs on; a range that doesn't admit the running Pi's version
  refuses the install.

## Configuration

- `pi.json` (`~/.config/pi/server/<name>/pi.json`): `plugins.off` and `plugins.on` switch plugins (read at the start
  and live after it; such a switch is disabled on the page, "Set in pi.json"); `plugins.sources` lists plugin sources
  (a relative folder from the file's folder); `plugins.updateChecks` turns the update checks off or on. The device
  policy may add required sources and deny plugins.
- `pi-roam apply`, `pi-roam restart`, `pi-roam stop`, `pi-roam config`, `pi-roam config check`, `pi-roam plugin list`,
  `pi-roam plugin on|off`, `pi-roam plugin install|remove|update|retry|check-updates|sources`, `pi-roam plugin new`: the
  same as the page and the tools, from a shell on the server's machine.

## More

`pi:target-api` sections "The control plugin's tools: apply, restart, config and plugin sources", "Plugins" and
"Plugin sources"; `pi:plugins` (where plugins come from, on and off); `pi:writing-plugins` (a new plugin). Related:
`pi.docs` (the plugins' docs and states), `pi.chrome` (the Plugins page).
