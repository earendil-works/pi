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
- A thing is one item of a plugin's kind (a notebook, instructions, an SSH host, a sign-in to a model provider),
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
- People talk to the agents in the session's composer, name things, files and people with `@`, and watch files and
  terminals in panes beside the chat.

## Apps

- An app fills the page: Home (the start, with the app tiles), Coding (projects, their sessions and settings), and
  the apps plugins add. The app switcher moves between them.

## Plugins

- A plugin is a folder in a plugin root: Pi Roam's built-in plugins, and the owner's own, one folder each.
  `docs__list` names both (`roots.builtIn`, `roots.own`); the built-in `notes` plugin is the model to copy.
- With Work on This device, agents can edit plugins and load the changes with `pi__control__plugins__apply`.
- Every plugin may document itself in `README.md` and `docs/*.md`; `docs__list` lists them and `docs__read` reads one.
  Read a plugin's docs before using or changing it.
