# Pi Roam

What Pi and Pi Roam are and how they fit together: a Pi, its places and things, roles, sessions and their agents,
apps, and plugins. Start here for any question about Pi or Pi Roam itself.

Pi Roam is an experimental agentic operating system and platform by Earendil Inc. Each person runs their own Pi, a
server on their own machine, which people and agents use together from a browser, on desktop and phone.

Pi is two names in one: the agent (people call the agents in their sessions Pi), and each person's installation of
Pi Roam (their Pi). Pi Roam is the product and platform.

## A Pi

- A Pi is one installation. Its server runs on its owner's machine, called This device, and keeps its data there.
- Owners have every power on the Pi and install its plugins. Other people join through an invite and sign in;
  people can be put in groups.
- Beyond a small base, everything is a plugin: apps, kinds of things, the agents' tools and prompt, machines, model
  providers. Built-in plugins come with Pi Roam; owners add their own.

## Places and things

- Workspaces are places. The top one is Global: what lives there applies everywhere. Below it are workspaces of
  kinds (a project in the Coding app), and sessions.
- A thing is one item of a plugin's kind (a document, instructions, an SSH host, a sign-in to a model provider),
  with a name, living in a place. Content is used where it lives; configuration (instructions, coding tools, session
  defaults, skills) shapes the place and everything below it. A place may override one from above or disable it
  (Override here, Disable here in its Settings).
- A place's Settings lists its things and makes new ones; its Share gives roles and invites people.

## Roles

- People, groups and a session's agents get a role at a place or on a thing: Viewer, Participant, Editor or Admin,
  or None to take them out. A role at a place holds below it, except where a place is Private.
- What a role lets one do with a kind of thing are that kind's ticks (Read, Write, Use, ...), each given from some
  role up.

## Sessions and agents

- A session is a place with its own agents: a main agent and the subagents it starts, each in its own conversation.
- A session's agents are Editor of their own session and at most Participant on what comes from above, so they see
  and change only what people gave them.
- Agents work on a machine (This device, an SSH host, a Radius machine) in a folder, where they hold Work on it, with
  the coding tools (read, write, edit, bash) and terminals. Their models come from the model providers the owner
  signed in to.
- Their prompt carries the instructions, AGENTS.md files and skills in effect at the session. Most tools sit behind
  code mode: `api("<namespace>")` describes a namespace's tools; `pi__things__workspace__things` and `__workspaces`
  find things and places.
- The agents' own files on a machine: `~/.config/pi/AGENTS.md`, `~/.config/pi/mcp.json`, `~/.config/pi/skills/` and
  `~/.config/pi/prompts/` for every folder, and `AGENTS.md`, `.pi/mcp.json`, `.pi/skills/` and `.pi/prompts/` in a
  project's folder.
- People talk to the agents in the session's composer, name things, files and people with `@`, and watch files and
  terminals in panes beside the chat.

## Apps

- An app fills the page: Home (the start, with the app tiles), Coding (projects, their sessions and settings), and
  the apps plugins add. The app switcher moves between them.

## Plugins

- A plugin is a folder with a `plugin.json` (its name, title, description) and its code. The shipped plugins come
  with Pi Roam; their names start with `pi.`, reserved for them. Others come from sources the owner adds
  (an npm package, a git repository, a folder: `pi-roam plugin install <source>`, or Add plugin on the Plugins page) and
  from the owner's plugin folders on This device: the Pi's own
  `~/.config/pi/server/<name>/plugins/` and the family folder's `~/.config/pi/plugins/`, which every Pi of the machine
  loads (one folder per plugin). Of two plugins with one name there, the Pi's own wins.
- With Work on This device, agents can edit plugins and load the changes with `pi__control__plugins__apply`. A new
  plugin is made with `pi__control__plugins__new`; the built-in
  `pi.markdown-documents` is a model to read; `pi:writing-plugins` is the path from nothing to a shared plugin, `pi:plugins` and
  `pi:recipes` the guides it sends you to.
- What a newer Pi Roam changed, and what it broke in plugins with the code to change, is `pi:changelog`, a section per
  version. Read it before you build a plugin with a newer Pi Roam, and when something stopped working after an update. A
  plugin nobody touches keeps the contracts of the Pi Roam it was written for; each entry says whether it is hit all the
  same.
- Every plugin may document itself in `README.md` and `docs/<topic>.md`; `pi__docs__tools__list` lists them, with each plugin's
  title, description and state, and `pi__docs__tools__read` reads one. Read a plugin's docs before using or changing it.

## Reading these docs

- Pi Roam's own docs are `pi:<topic>`; a plugin's README is its name (`pi.markdown-documents`), its other docs `<name>:<topic>`.
- A link between Pi Roam's docs (`[plugins.md](plugins.md)`) names the doc `pi:plugins`; links into `recipes/` name
  the recipes' files, shipped beside the docs; the changelog, a folder above them, writes `docs/recipes.md`. Links to the repository's other docs are web addresses.
- `pi:target-api`, `pi:things` and `pi:sessions` are references, read by section:
  `pi__docs__tools__read({ doc, outline: true })` lists the headings with their keys, `pi__docs__tools__read({ doc, section })` reads one.
