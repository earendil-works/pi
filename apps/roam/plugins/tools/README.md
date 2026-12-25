# Coding tools

The coding tools give a session's agents `read`, `write`, `edit` and `bash` on the machine and folder their
conversation works in, and draw their calls as cards in the transcript. A coding tools thing at a place says which of
the four the agents at and below it get; this doc says where that switch lives, who may flip it, and how agents read
and change it.

## What it adds

- **Coding tools** (kind `pi.tools.coding`): a configuration thing holding which of `read`, `write`, `edit`, `bash`
  and `manage` (the agents get the kind's own tools) are switched off (`disabled`; a switch not listed is on), and the
  most output read and bash return (`maxLines`, `maxBytes`). Pi has one at Global, "Coding tools", every tool on. A place
  overrides it with one of its own (Override here): people at Editor make one, agents only at Admin, since it changes
  what agents may do. One per place.
- **The four tools**, `read`, `write`, `edit` and `bash`: pi's own coding tools (names and arguments unchanged), their
  output limits the thing's `maxLines` and `maxBytes` (Durable's 2,000 lines and 50 KB by default), given as direct tools (not behind code mode). They act on the conversation's location (its machine and
  folder), never on the thing.
- **Tool cards** in the transcript for each of the four: a command with its terminal output and exit code, an edit's
  changes as a diff with links to the file's lines, a write's content, a read's lines. All four fold into the run's
  line: a written file shows no chip after the answer (most writes are scratch work); an answer names the files it
  means.

## For agents

The four tools are direct tools: call them as `read`, `write`, `edit` and `bash`, in a script as `tools.read()` and so
on.

The switches are behind code mode, in `pi__tools__coding`:

- `make({ workspace?, disabled?, maxLines?, maxBytes? })`: coding tools in your session, or in a place (`workspace` from
  `pi__things__workspace__workspaces`), starting from the ones in effect there; agents need Admin where it goes (they
  get no role of their own on what they make). `disabled` lists the switches off (tools, and `manage`); each field left
  out starts from the one in effect there. A place holding one already refuses: switch its tools instead. Answers
  `{ thing, applies }`: `in-effect` (your next request has them), `overridden` (a nearer one applies to you), `not-yet`
  (they apply at a later request, or are hidden in your session) or `elsewhere` (not on your session's path).
- `config({ thing })`: the switches off (tools, and `manage`) and the most output read and bash return (Read,
  Viewer). Answers `{ disabled, maxLines, maxBytes }`.
- `switch({ thing, tool, on })`: one tool on or off, the others kept (Edit: Admin for agents). Answers
  `{ disabled }`, the tools switched off now. `tool: "manage"` is the switch of these tools themselves: off where
  the coding tools are in effect, the agents there don't get `make`, `config`, `switch` and `configure` (a call is
  refused) until a person switches it on again.
- `configure({ thing, maxLines?, maxBytes? })`: the values given, the others kept (Edit: Admin for agents).
  `maxLines` 100 to 100,000, `maxBytes` 4 KB to 10 MB: the most output read and bash return. A script's
  `tools.bash()` gets at least 1 MiB before it cuts, whatever they are (more when `maxBytes` is higher). Answers
  `{ maxLines, maxBytes }`.

A coding tools thing's id comes from `pi__things__workspace__things` (`thing`) or a make's answer.

```ts
const { disabled } = await tools.pi__tools__coding__switch({ thing: id, tool: "bash", on: false });
```

## For people

Open a call in Steps to see its code. Long blocks show the first 12 lines, or the last 10 for command output.
**Show all** expands the block; the same button returns to the first or last lines. Copy always takes the full block.

Coding tools show in a place's Settings: a short note and one switch per tool ("Read files",
"Write files", "Edit files", "Run commands", the last noting it can also change files), then "Agents in here can
change this" (`manage`: off, the agents can't make, read, switch or configure these), then "Output lines" and "Output size"
(the most a read or a command returns). Each change to an existing configuration saves its own field at once.
Override here starts its checkboxes from the configuration in effect and submits the selection with Make.
Disable here on the one from above leaves the agents there and below with no coding tools at all.

## Rules

- **Ticks:** Read (Viewer) shows the switches and limits; Use (agents, Viewer) gives the agents the tools switched on; Edit
  (people at Editor, agents at Admin) flips them and changes the limits, as does making one: a session's own agents, Editor of their session,
  don't; a setup agent (Admin at a place) does.
- **Override, one per place:** the nearest coding tools shown at a session apply. Disable here on one from above hides
  every coding tools thing from above, there and below, with no fallback to one further up.
- **A quiet place** (Inherit things off) shows none from above, and "Make one here" starts from the kind's defaults:
  every tool on, `bash` included, even where Global's have `bash` off. Enable the one above first to start from it.
- **Switched off means refused:** a tool switched off leaves the agents' next request, and a call the model emitted
  before that is refused; a call already running finishes. The same holds when the thing stops being the one in effect
  or the agents lose Use.

## Configuration

Global's coding tools take `disabled` from a `pi.json` (the Pi's own, `~/.config/pi/server/<name>/pi.json`, or the
device policy's, `/etc/pi/pi.json`), and a layer may lock it:

```jsonc
{ "kinds": { "pi.tools.coding": { "value": { "disabled": ["bash"] }, "lock": true } } }
```

A value without a lock is a default: a person's later change stands until the file's value changes. A lock fixes the
switches and withholds Edit from everyone while it is in force; Settings shows the lock's line ("Set in pi.json", "Set
by device policy") and no Disable here for it. Another coding tools thing below is then not applied. `pi-roam config
check` reports each value and the lock.

## More

`pi:target-api` ("Device policy: a seeded kind's values and locks", "Built-in kinds an app makes"), `pi:harness`,
`pi:plugins` ("2. A kind: `<plugin>Plugin.thing`", its `override`), `pi:apps` ("Settings screens", a quiet place).
Related: `pi.model-tools` (the same switches over image and classifier models), `pi.environments` (the machines and
folders the tools act on), `pi.terminals`.
