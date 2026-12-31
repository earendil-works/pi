# Agent harness

The harness is a session's agents' runtime on the session's worker: it runs their conversations, installs the tools,
prompt sections and hooks every kind gives them, and offers most tools through code mode. It also gives the agents
their things tools (`pi__things__workspace`): find things and places, show a thing to people, rename, move, archive,
hide or remove one, who has a role and giving roles, Private, invite links and groups (Share, where the agents are
Admin), and ask people questions; each given through the places and things tools thing in effect (`pi.harness.places`,
one of the agent tools: a switch per tool). It declares the agent tools interface (Settings groups every tools kind
under "Agent tools") and the building blocks of a kind that switches a plugin's tools (`toolSwitches`,
`serveToolSwitches`, `switchedTools`, `switchesTools`, `switchesPage`; docs/harness.md, "Agent tools").

## What it adds

- **The runtime** of every session: each conversation's model and location applied from the session's agent thing,
  the tools and prompt sections of the things the agents hold, work resumed after a restart.
- **Code mode** (the `codemode` tool and section): most tools are behind it, listed one line per namespace;
  `api("<namespace>")` describes a namespace, and scripts call `tools.<name>()`. Whether the agents get it is the
  nearest **code mode** thing's (kind `pi.harness.codemode`, one per place, Pi has one at Global, "Code mode", on):
  its switch, and `maxOutputTokens`, a script's output budget when the script sets none (10,000 tokens by default).
- **Agent tools** (the interface `pi.harness.agent-tools`): every kind giving the agents a set of tools implements
  it (coding tools, code mode, places and things, context tools, docs, document tools, session tools, project tools, instructions tools, MCP server tools, widget tools, board tools, model tools, subagents, terminal
  tools, review tools, plugin tools, port forward tools, agent to agent), so a place's Settings shows them together under
  "Agent tools". Each keeps its own switches, values and ticks; their agents' tools are named alike: `make`, `config`
  (switches and values), `switch`, and `configure` (values) where a kind has values.
- **The things tools** (namespace `pi__things__workspace`), given by the places and things tools thing in effect
  (`pi.harness.places`, a switch per tool); the `where` section (extension `pi.harness.things`) is in every
  conversation.
- **Prompt sections**: `senders` (how to read the `<sender>` block each input starts with) and `where` (the session, its
  place, and the make tools the agent may use there).
- **Tool cards** in the transcript for the things tools ("Renamed to “Release plan”", "Moved a place", a shown
  thing's card with Open, "Set a role", "Made an invite link “for Kim”", "Made the group “Family”", "Disabled an
  inherited thing here"). An invite link's address is in the call's answer, which the agent passes on: a settled script's call keeps
  only its arguments, so no card shows the address.

## After an update (for the release notes)

**Before you update, look at your closed places (Inherit things off) whose agents can run commands:** they have their own
Coding tools, or Global's shown there. Until now some rules from above reached a closed place all the same, such as bash
rules that deny a command or ask a person first. They no longer do: **the agents there then run every command without a
check.** Make such rules in the place itself, or show the ones from above there (Enable here), or turn its Bash off. First
answer the commands that wait for a person's yes, or stop those runs: with a bash rules plugin that lacks the fix of
2026-12-25 (`pi-roam-approvals`, or a copy of the recipe `rc-approvals`) a waiting command runs without an answer once its
rules no longer reach it.

**Closed places get nothing from above that nobody showed there.** So their agents no longer have Agent to agent, nor the
tools for documents, widgets, boards, sessions, projects, instructions and MCP servers, nor the tools that make and change
tool sets and settings. What exists there stays, and people make and change things there as before. To give a place some
of it back, add it there in Settings or show it there, or have an agent do it that sits elsewhere, has the tools and is
Admin there.

**Open places keep their tools, with one exception:** where a tool set or a setting is missing or disabled, agents there
no longer have its make, config and switch either. Until now they could make the first one themselves.

**Agents need Admin to delete, move or disable** a tool set, a setting, instructions, an MCP server, a machine or a login.
Before, Editor was enough, and a session's own agents are Editor of it. People delete and move them as before.

A Pi that exists keeps the names its things have: its tool sets still read "Docs", "Subagents", "Agent to agent", "Places
and things" and "Port forwards". Rename them where you want the new ones ("Documentation tools", "Subagent tools",
"Agent to agent tools", "Places and things tools", "Port forward tools").

Whoever sees a machine now sees its open port forwards and their public links, also where the tools for them were
disabled before. To hide them from somebody, take away their access to the machine.

## For agents

`pi__things__workspace`: what you can reach. Ids come from `things`, `workspaces` or a make's answer; your role where
the target is decides (each tool is refused, saying why, where it gives no right):
- `things({ workspace?, kind? })`: things living at a place (your session by default) and coming down to it, nearest
  last: `{ thing, name, kind, toolsIn?, from, home, may, hidden?, inEffect?, overrides? }`. `toolsIn` is the
  namespace of the tools you can call for it; `may` your ticks there. `kind` takes a kind's or an interface's agent
  form (`pi__environments__machine`: every machine).
- `workspaces({ under?, kind? })`: the places you have a role in, with your role, path and activity, a parent before
  its children; without `kind` also their ancestors where you have none (`inert`).
- `open({ thing })`: shows a thing to every page viewing the session, beside the transcript.
- `rename({ name, workspace?, thing? })`: the session itself (neither given), a place or a thing living at a place
  (Rename). Name your session once, when its topic is clear.
- `move({ to, workspace? | thing? })` and `preview_move({ workspace, to })`: move a place with everything in it, or a
  thing, into `to` (Move where it is and in `to`, and Admin of what moves). Read the preview first; when the move takes
  anything (things, people's roles), tell the person and ask before moving. A moved session keeps its location and
  model.
- `archive({ workspace })` and `restore({ workspace })`: archive a place with everything in it, or bring an archived
  one back (Move in its parent). Never your own session or a place above it. `archived({ workspace, after? })` lists
  what `restore` brings back and `remove` deletes below a place, the newest first, 50 at a time (`next`).
- `remove({ thing?, workspace? })`: deletes for good a thing (where it lives, the session by default) or a place with
  everything in it, also an archived one, by an `archived` row's id, without restoring it (Move; a tool set or a
  setting: Admin). Never your own session or a place above it.
- `hide({ thing, shown, workspace? })` and `show_things({ shown, workspace? })`: hide a thing coming down from above
  at a place (there and below) or show it again, and whether things from above show there at all (a quiet place); Hide,
  which agents have at Admin. People read these as Disable here and Inherit things.
- `ask({ question, choices?, why?, to? })`: asks people in this session a question (`choices`: 2 to 10 offered
  answers, else a written reply; `to`: eligible people, else the session's recipients) and answers a receipt
  `{ request, status }` at once. Keep working: the answer comes to this conversation, readable by anyone with Read on
  its transcript, and reaches a running run as a steer.
- `ask_elevation({ workspace, why })`: asks the Admins of this session or a workspace above it for Admin there (an
  elevation), until an end the approver chooses; a grant outside the session makes it Private; a pending ask for the
  same workspace is joined; the agents are told when it ends (its time, another's Take back, its place removed).
- `drop_elevation({ workspace })`: gives back this session's elevation there (untold: the agents know).
- `request({ kind, workspace?, why, prefill? })` and `request_schema({ kind })`: asks a person to make a thing
  (`workspace`: this session by default); read the schema for `prefill` first; no credentials. Each ask answers
  `{ request, status }` at once.
- `requests({ request? } | { closed?, after?, limit? })`: this session's open or settled requests, or one by id.
- `withdraw({ request })`: closes an open request this session raised, answering its status.

Share, where the agents are Admin (`workspace` is the session when left out, where they are only Editor). Each write
changes only what it names, applied on the row as stored, so calls of one script at once all hold:
- `roles({ workspace?, thing? })`: who has a role there, or on a thing there: `{ rows: [{ party, name, role, extras,
  from, here, owner }], offered? }` (`offered`: the plugin roles `set_role_extra` may give there, with Share);
  `candidates({ workspace?, query?, after? })`: persons and groups matching `query`, then sessions' agents 50 at a
  time (`next`): each row's `party` is what the writes take.
- `set_role({ party, role, workspace?, thing? })` (the rung only: the plugin roles stay; `none`: out of here and
  below, its plugin roles with it, an Admin role from above still passing),
  `set_role_extra({ party, extra, on, workspace?, thing? })` (one plugin role; a party whose role comes from above gets
  a row of its own), `unset_role({ party, workspace?, thing? })` (its role from above applies again). A role for
  another session's agents outside their session makes that session Private.
- `preview_private({ workspace? })` (who would lose their role, changing nothing) and `set_private({ private,
  workspace? })`: read the preview and ask the person first.
- `invite({ role, workspace?, thing?, uses?, expires?, note?, group? })`: an invite link (`{ url, invite, local? }`;
  `local`: the Pi has no public address, so the link is a path on this machine); `preview_invite({ workspace? })`: the
  machines a newcomer to a session would reach through its agents (tell the person before inviting into a session);
  `invites({ workspace? })`, `invite_link({ invite, workspace? })` (its address again, and the people it brought, each
  with `goes`: whether a revoke with `removePeople` removes them from this Pi) and `revoke_invite({ invite,
  removePeople, workspace? })` (with `removePeople` it also removes the people it made whom nothing else keeps: ask
  first).
- `groups({ workspace?, for? })` (the groups one may give a role there; `for: "invites"`: those an invite link from
  there may join), `group({ group })` (its manager and members), `make_group({ name, workspace? })`,
  `rename_group({ group, name })`, `remove_group({ group })` (for good:
  its roles go, its members stay), `add_member({ group, person })`, `remove_member({ group, person })`: the agents see
  and change the groups they manage alone (Share at the group's place).

`pi__harness__codemode` (behind code mode): `make({ workspace?, enabled?, maxOutputTokens?, disabled? })`,
`config({ thing })`, `switch({ thing, tool?, on })` and `configure({ thing, maxOutputTokens? })` (make answers
`{ thing, applies }`), as the coding tools' (Edit: Admin for agents). Switched off, code mode leaves every conversation
there and below, these tools with it: only a person switches it on again, in Settings. `switch` with `tool: "manage"`
flips Agents in here can change this instead: off, the agents there lack these four tools.

```ts
const places = await tools.pi__things__workspace__workspaces({ kind: "pi__coding__project" });
const docs = await tools.pi__things__workspace__things({
	workspace: places[0].workspace,
	kind: "pi__markdown_documents__document",
});
await tools.pi__things__workspace__open({ thing: docs[0].thing });

// Where the agents are Admin of `webshop`: Kim as Editor, and a one-use link for Leo.
const found = await tools.pi__things__workspace__candidates({ workspace: webshop, query: "Kim" });
await tools.pi__things__workspace__set_role({ workspace: webshop, party: found.rows[0].party, role: "editor" });
const { url, local } = await tools.pi__things__workspace__invite({ workspace: webshop, role: "participant", note: "for Leo" });
```

## Rules

- What an agent may reach and do is its session's agents' role: Editor of their own session, at most what people gave
  them elsewhere. A place they have no role in is one refusal, whether it exists or not.
- A tool checks access again when it opens what it acts on; `may` in a list is what the agents get as seen from the
  queried place.
- Code mode: each script runs in its own sandbox capped at 64 MiB of memory; no CPU limit beyond the script's
  `timeout_ms`; Stop ends it. A script survives a restart by replay: finished calls are not run again, and a write
  interrupted by a restart answers `interrupted` instead of running twice.
- Messages that arrive while the agent works are taken together at its next step (steers), queued follow-ups together
  in the next run.
- Code mode off (the nearest code mode thing switches it off, or none is held) leaves it out of every conversation:
  a subagent's allowlist naming it doesn't bring it back, and every tool behind code mode is out of reach.
- A subagent gets the tools its allowlist names (whole namespaces), and with them code mode with the subagent tools it
  may call (`pi__subagents__tools__send`, `__answer`, `__list`); an empty allowlist is no tools at all. A one-shot
  subagent with a schema gets a `reply` tool either way.
- Planned: sleeping workers that stop and are woken by the server ([ERNDL-1414 The waker: sleeping workers stop, the server wakes them (takes over
  Durable's sleeps)](https://linear.app/earendil/issue/ERNDL-1414)).

## More

`pi:harness` (for plugin authors: tools on a kind, parts, prompt sections, hooks, code mode), `pi:target-api` ("What the
agent can reach: the harness's things tools", "Code mode", "Who sent an input"). Related plugins: `pi.sessions`,
`pi.subagents`, `pi.docs` (`pi__docs__tools__list`, `pi__docs__tools__read`), `pi.context` (search, read, `handoff`), `pi.tools`,
`pi.model-tools`, `pi.mentions`, `pi.prompt`.
