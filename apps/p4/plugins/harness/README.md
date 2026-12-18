# Agent harness

The harness is a session's agents' runtime on the session's worker: it runs their conversations, installs the tools,
prompt sections and hooks every kind gives them, and offers most tools through code mode. It also gives the agents
their things tools (`pi__things__workspace`): find things and places, show a thing to people, rename, move, archive or
remove one, and ask people questions; each given through the places and things tools thing in effect (`pi.harness.places`,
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
  it (coding tools, code mode, places and things, context tools, docs, model tools, subagents, terminal tools, review
  tools, plugin tools, port forwards), so a place's Settings shows them together under
  "Agent tools". Each keeps its own switches, values and ticks; their agents' tools are named alike: `make`, `config`
  (switches and values), `switch`, and `configure` (values) where a kind has values.
- **The things tools** (namespace `pi__things__workspace`), given by the places and things tools thing in effect
  (`pi.harness.places`, a switch per tool); the `where` section (extension `pi.harness.things`) is in every
  conversation.
- **Prompt sections**: `senders` (how to read the `<sender>` block each input starts with) and `where` (the session, its
  place, and the make tools the agent may use there).
- **Tool cards** in the transcript for the things tools ("Renamed to “Release plan”", "Moved a place", a shown
  thing's card with Open).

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
  thing, into `to` (Move where it is and in `to`, and Admin of what moves: what you made). Read the preview first; when the move takes anything (things,
  people's roles), tell the person and ask before moving. A moved session keeps its location and model.
- `archive({ workspace })` and `restore({ workspace })`: archive a place with everything in it, or bring an archived
  one back (Move in its parent). Never your own session or a place above it.
- `remove({ thing?, workspace? })`: deletes for good a thing (where it lives, the session by default) or a place with
  everything in it (Move). Never your own session or a place above it.
- `ask({ question, choices?, why?, to? })`: asks people in this session a question (`choices`: 2 to 10 offered
  answers, else a written reply; `to`: eligible people, else the session's recipients) and answers a receipt
  `{ request, status }` at once. Keep working: the answer comes to this conversation, readable by anyone with Read on
  its transcript, and reaches a running run as a steer.
- `ask_role({ workspace, role, why })`: asks the Admins of a workspace strictly above this session to set its agents'
  role there; a new or changed grant makes the session Private; a pending ask for the same workspace and role is
  reused.
- `request({ kind, workspace?, why, prefill? })` and `request_schema({ kind })`: asks a person to make a thing
  (`workspace`: this session by default); read the schema for `prefill` first; no credentials. Each ask answers
  `{ request, status }` at once.
- `requests({ request? } | { closed?, after?, limit? })`: this session's open or settled requests, or one by id.
- `withdraw({ request })`: closes an open request this session raised, answering its status.

`pi__harness__codemode` (behind code mode): `make({ workspace?, enabled?, maxOutputTokens?, disabled? })`,
`config({ thing })`, `switch({ thing, tool?, on })` and `configure({ thing, maxOutputTokens? })` (make answers
`{ thing, applies }`), as the coding tools' (Edit: Admin for agents). Switched off, code mode leaves every conversation
there and below, these tools with it: only a person switches it on again, in Settings. `switch` with `tool: "manage"`
flips Agents pick their own tools instead: off, the agents there lack these four tools.

```ts
const places = await tools.pi__things__workspace__workspaces({ kind: "pi__coding__project" });
const docs = await tools.pi__things__workspace__things({
	workspace: places[0].workspace,
	kind: "pi__markdown_documents__document",
});
await tools.pi__things__workspace__open({ thing: docs[0].thing });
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
- A subagent gets the tools its allowlist names (whole namespaces), and always code mode with the subagent tools it
  may call (`pi__subagents__tools__send`, `__answer`, `__list`); a one-shot subagent with a schema gets a `reply` tool.
- Planned: sleeping workers that stop and are woken by the server ([ERNDL-1414 The waker: sleeping workers stop, the server wakes them (takes over
  Durable's sleeps)](https://linear.app/earendil/issue/ERNDL-1414)).

## More

`pi:harness` (for plugin authors: tools on a kind, parts, prompt sections, hooks, code mode), `pi:target-api` ("What the
agent can reach: the harness's things tools", "Code mode", "Who sent an input"). Related plugins: `pi.sessions`,
`pi.subagents`, `pi.docs` (`pi__docs__tools__list`, `pi__docs__tools__read`), `pi.context` (search, read, `handoff`), `pi.tools`,
`pi.model-tools`, `pi.mentions`, `pi.prompt`.
