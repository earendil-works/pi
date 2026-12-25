# Prompt

What reaches the agents' prompt beside their tools: instructions people write at a place, AGENTS.md files read from
the machines, and the skills found where the agents work; and the prompt templates a person picks with `/` at the start
of a message. Each is a configuration a place sets for the sessions below it.

## What it adds

- **Instructions** (thing kind `pi.prompt.instructions`, a configuration): a text for the agents at and below its place,
  no length limit. They add up: every one from Global down reaches a session's agents, the farthest place's first,
  each place's by name, unless one is disabled at a place on the way. Any number per place; none ships.
- **Instructions tools** (kind `pi.prompt.instructions-tools`) in a place's Settings under Agent tools: one switch per
  tool the agents get over instructions. Pi has one at Global with every tool on; a place overrides or disables it.
  The texts reach the prompt whatever is off.
- **AGENTS.md files** (`pi.prompt.agents-files`, a configuration): three switches, all on unless set, for which files
  reach the prompt: Home folder on this Pi's machine, Home folder on the session's machine (each `~/.config/pi`), and
  Working folder and parents. Pi has one, seeded at Global (fixed there); a nearer one replaces it for its subtree
  (Override here).
- **Skills** (`pi.prompt.skills`, a configuration): two switches, Home folder skills and Project skills, for the skills offered
  to the agents. Seeded at Global; Override here.
- **Prompt templates** (`pi.prompt.templates`, a configuration): two switches, Home folder templates and Project templates,
  for the templates a person picks with `/`. Seeded at Global; Override here. Templates never reach the agents' prompt.
- **Skill mentions** (mention type `pi.prompt.skill`): `@` names a skill in a message, and the agent gets the skill's
  text with it.
- For each kind, Read (Viewer) shows it and gives it to the agents holding it; Edit (people at Editor, agents at Admin)
  changes it. Making one needs the same rungs.

## For agents

What this plugin gives arrives in the prompt:
- `workspace_instructions`: "Project specific instructions:", then each instructions text as `<instructions id name>`.
- AGENTS.md files: "Project-specific instructions and guidelines:", then each file as `<project_instructions path>`,
  globals first, the nearest folder last, read again when a file changes.
- `skills`: the skills offered where your conversation works, each with its `name`, `description` and `location` (its
  `SKILL.md`'s full path). Load a skill by reading its file with `read`; a skill a person mentions comes inline as
  `<skill name location>` with its text.
- A message starting with `/name args` that names a template reaches you already filled in.

The kinds' tools (`agent-tools.ts`), making and changing any of them only at Admin of the place; read them with
Viewer:
- `pi__prompt__instructions`: `make({ workspace?, name, text })`, `read({ instructions })`, `write({ instructions,
  text })` (the whole text replaced: read it first), each given while its switch is on in the instructions tools in
  effect; the set's own `pi__prompt__instructions_tools__make`, `__config` and `__switch` stand beside them.
- `pi__prompt__agents_files`, `pi__prompt__skills`, `pi__prompt__templates`: `make({ workspace?, switches?, manage? })` (one per
  place: Override here, starting from the one in effect, `switches` given replacing its), `config({ <id> })` and
  `configure({ <id>, switches?, manage? })` (only the switches given change; it answers `{}`), the id named `agentsFiles`, `skills`,
  `templates`.

The files you can write for this, on the machine you work on:
- AGENTS.md: in `~/.config/pi` (the global file) and in each folder from `/` down to the working folder, the first of
  `AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD`.
- Skills: a folder holding a `SKILL.md` (frontmatter `name`, else the folder's name; `description`, required;
  `disable-model-invocation: true` offers it only when mentioned). Home folder skills in `~/.config/pi/skills` and
  `~/.agents/skills`; project skills in the working folder's `.pi/skills`, and `.agents/skills` in it and each folder
  above it up to the git root. Project ones come first; of one name the first is kept.
- Prompt templates: the direct `.md` files of `~/.config/pi/prompts` (user) and the working folder's `.pi/prompts`
  (project); the name is the file's less `.md`; frontmatter `description` (else the first line) and `argument-hint`;
  the body takes `$1`, `$@`, `$ARGUMENTS`, `${@:N}` and `${N:-default}`.

```markdown
---
name: release
description: Cut a release: bump the version, write the changelog, tag.
---
1. Run `npm version` ...
```

## For people

- A place's Settings, under Instructions ("What the agents here are told, inherited ones first."): the instructions
  in effect, each opening its editor in a sheet; it saves as you type.
- Under AGENTS.md files, Skills and Prompt templates, each switch saves immediately. The lists show the files, skills
  or templates for this session (where its main conversation works now) or for new sessions (where they start at a
  project or Global). Each file has its full path. Skills and templates show their source and list skipped files
  separately with the reason (no description, a name taken, a name `/` can't type).
- In the composer, `@` lists the skills where the agent works; `/` at the very start of a message lists the prompt
  templates, a pick inserting `/name ` with its arguments typed after it.
- Disable here on AGENTS.md files, Skills or Prompt templates: none are read or offered at that place and below.

## Rules

- Instructions add up; AGENTS.md files, skills and prompt templates override (the nearest one in effect applies).
- An agent edits these only at Admin (a setup agent), since they change what agents get.
- Skills and templates come only from the machine the conversation works on, never the server's unless that is the
  machine. Listing them needs a person's Use on the machine, or Read, or the agents' Work. With Read alone (a session's
  Participant or Viewer) a list shows only what lies inside the place's folders: the lists of where the session works,
  without a parent folder's AGENTS.md, the global one or a machine-wide skill or template, and nothing for the
  machine's home or another folder; a folder whose path now leads elsewhere through a link shows as not readable (Use
  and the agents look through it). Only Read's lists read the place's folders from `pi.files` (its `PlaceFoldersOf`),
  so only they wait while it is off; the owner's, Use's and the agents' never do, which is why `pi.prompt` does not
  require `pi.files`.
- A template named `compact` is left out: `/compact` is the composer's own command. A name with a space is never
  offered. An unknown template, a file that can't be read or no machine: the text is sent as typed.
- Not read: pi's `~/.pi/agent/skills` and `~/.pi/agent/prompts`, settings' paths, packages, ignore files.

## Configuration

The three also have **Agents in here can change this** (`manage`, on unless set) as their last switch: off, or where no thing of the
kind is in effect, agents sitting there have none of its own tools; one elsewhere that is Admin there still changes it.

`pi.json`'s `kinds` entries set the switches of Pi's seeded things: `"pi.prompt.agents-files"` (`serverGlobal`,
`machineGlobal`, `workingFolder`), `"pi.prompt.skills"` and `"pi.prompt.templates"` (`user`, `project`), each a
boolean; `lock: true` withholds Edit while it is in force.

## More

`pi:target-api` ("Built-in kinds an app makes", "Mentions"), `pi:harness` ("Prompt sections"). Related plugins:
`pi.harness` (the prompt's other sections), `pi.mentions` (`@`), `pi.transcript` (the composer), `pi.sessions` (where
new sessions start), `pi.environments` (machines and the machine rule).
