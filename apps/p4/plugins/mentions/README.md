# Mentions

Mentions let a message name people, agents, workspaces, files, models and things with `@`: the composer finds them as
you type and shows each as a chip, and the session's agent reads each one expanded, as a `<mention>` block with its ids
and what it held when sent. This plugin owns the mention types' registries, the composer's `@` list and the expansion;
other plugins add their own types.

## What it adds

- **The `@` list** in a session's composer (and on the start screen before a session exists): suggestions grouped by
  type, people and agents first, then "Things here", then each other type. The command menu (`mod+k`) ranks matches from
  openable sources alongside commands. Its session source searches titles across projects and supplies the
  containing workspace name as the result's `hint` for sessions outside Global.
- **People and agents** (mention type `pi.mentions.party`): a person by id, or the session's own agent (`@pi`).
  Always readable; the agent is told whether it is the one meant.
- **Workspaces** (mention type `pi.mentions.workspace`): a place (never a session), so a message names where to work
  ("work in @webshop"). The `@` list offers the workspaces the person has a role in, anywhere, each with its path; a
  chip of one makes the other suggestions look there too.
- **Things here**: things of every kind that opts in (Markdown documents, boards, widgets), linked at the composer's
  place or coming down to it. Each kind's mention type is named as the kind.
- **The expansion** on each session's worker, run as the session's agents when a message is sent, and the composer's
  check of whether they may read each mention.
- Other plugins' types: sessions (`pi.sessions.session`), files and folders (`pi.files.file`), models and thinking
  levels (`pi.providers.model`, `pi.providers.thinking`), skills (`pi.prompt.skill`).

## For agents

No tools: mentions arrive in the input. A fixed prompt section, `mentions`, says how to read them. After the said text,
each mention has a block, numbered by `n` in the order the mentions appear:

```
<mention n="1" type="pi__canvas__board" kind="pi__canvas__board" thing="…" label="Q3 plan">
…what the board's kind reads of it, within the budget…
</mention>
<mention n="2" type="pi__mentions__workspace" workspace="…" kind="…" name="webshop" path="Root › webshop" …>
…the session defaults in effect there, how to work in its folder, how to list its things…
</mention>
```

- Every block carries the ids your tools take (such as `workspace`; `kind` and `thing`; `machine` and `path`), also
  when you may not read it. Kinds and types are written in agent form, as their tools' namespaces.
- What a block holds is a snapshot from the send: read it again with your tools for its current state.
- `cut="…"`: what was left out and how to get it. `available="false"`: you may not read it; its `reason` says why and
  what would change that (no content). `failed="…"`: why it could not be read. `over="…"`: past the first 20
  mentions, not read.
- A workspace mention reads the session defaults in effect there and, when they name a folder, how to work in it
  (`pi__sessions__session__configure({ location: { machine, folder } })`); a thing mention without a kind's own expansion
  gives only its kind and id. A mention moves or switches nothing: you do, when asked.
- In answers, a file or folder the person should be able to open is its path in backticks: a file with its extension
  (`src/app.ts`), a folder with a slash at its end (`src/lib/`), a line as `src/app.ts:12`, always the whole path from
  where your tools run or a full one (`docs/install.md`, never `install.md` for a file deeper down: a press opens
  exactly that path); a person or a mentioned thing is `@` and its label exactly as given. The transcript draws them as
  chips; a path's chip asks its machine only when pressed. Paths in prose and links to files stay words.

## For people

Type `@` in a session's composer and pick from the list: Enter or Tab picks; Tab on a folder goes inside it. Words that
name exactly one suggestion become its chip when you type a space after them. A chip the session's agents can't read
shows "Pi can't read this" before you send. In the transcript, a sent chip opens what it names (a workspace, a thing,
a session, a file beside the conversation); dragged out, it carries its address or its words.

## Rules

- Mentions are read as the session's agents, never as the person who sent them: a mention reads exactly what the
  agents' tools could. A thing or a workspace where they have no role is unavailable, with its ids, and a person can
  give them a role.
- Checking in the composer needs Send on the session; the send checks again on the worker.
- A message carries at most 100 mentions; the first 20 are read. Each read mention gets at most 2,000 lines, one image
  and its share of the input's text (at most 50 KB, 200 KB for the whole input); the input takes at most four images.
- The expansion and any slash rewrite share the send's one deadline (10 s from the send); a mention not read by then
  is `failed`.
- The page shows chips, never expansions: the expanded text goes to the agent only.
- People and agents, workspaces, thinking levels and skills are suggested from the composer's own place only; other
  types also look in each place a chip adds.
- A mention type's subject is a stored format: it only grows by optional fields, and a breaking change is a new type
  name. A stored mention whose subject no longer checks shows as its words.

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.

`pi:target-api` ("Mentions", "Mentions on the page"), `pi:recipes` ("I want my kind to be mentionable"); related
plugins: `pi.transcript` (the composer), `pi.sessions`, `pi.files`, `pi.providers`, `pi.prompt`, `pi.environments`.
