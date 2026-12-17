# Agent harness

The harness is a session's agents' runtime on the session's worker: it runs their conversations, installs the tools,
prompt sections and hooks every kind gives them, and offers most tools through code mode. It also gives the agents
their things tools (`pi__things__workspace`): find things and places, show a thing to people, rename, move, archive or
remove one, and ask people questions.

## What it adds

- **The runtime** of every session: each conversation's model and location applied from the session's agent thing,
  the tools and prompt sections of the things the agents hold, work resumed after a restart.
- **Code mode** (the `codemode` tool and section): most tools are behind it, listed one line per namespace;
  `api("<namespace>")` describes a namespace, and scripts call `tools.<name>()`.
- **The things tools** (namespace `pi__things__workspace`, the extension `pi.harness.things`), in every conversation.
- **`handoff`**, a direct tool: a fresh context in the same conversation, when the person asks for one.
- **Prompt sections**: `senders` (how to read the `<sender>` block each input starts with) and `where` (the session, its
  place, and the make tools the agent may use there).
- **Tool cards** in the transcript for the things tools and `handoff` ("Renamed to “Release plan”", "Moved a place",
  a shown thing's card with Open).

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
  (Rename). Name your session once, when its topic is clear: a rename changes the `where` line.
- `move({ to, workspace? | thing? })` and `preview_move({ workspace, to })`: move a place with everything in it, or a
  thing, into `to` (Move where it is and in `to`). Read the preview first; when the move takes anything (things,
  people's roles), tell the person and ask before moving. A moved session keeps its location and model.
- `archive({ workspace })` and `restore({ workspace })`: archive a place with everything in it, or bring an archived
  one back (Move in its parent). Never your own session or a place above it.
- `remove({ thing?, workspace? })`: deletes for good a thing (where it lives, the session by default) or a place with
  everything in it (Move). Never your own session or a place above it.
- `ask({ question, choices?, why?, to? })`: asks people in this session a question (`choices`: 2 to 10 offered
  answers, else a written reply; `to`: eligible people, else the session's recipients) and answers a receipt
  `{ request, status }` at once. Keep working: the answer comes to this conversation, readable by anyone with Read on
  its transcript, and reaches a running run as a steer.
- `requests({ request? } | { closed?, after?, limit? })`: this session's open or settled requests, or one by id.
- `withdraw({ request })`: closes an open question this session raised.

`handoff({ text })` (direct, never from a script): only when the person asks for a handoff. After the tool round the
run goes on in the same conversation with `text` (up to 100,000 characters: the goal, current state, decisions, open
items, relevant files) as its first message and the earlier messages out of context; the transcript keeps them.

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
- A subagent gets the tools its allowlist names (whole namespaces), `subagent` always; a one-shot subagent with a
  schema gets a `reply` tool.
- Planned: asking people for a thing and for a role in this namespace
  ([ERNDL-1280 Inbox: requests](https://linear.app/earendil/issue/ERNDL-1280),
  [ERNDL-1551 Agents ask for a role](https://linear.app/earendil/issue/ERNDL-1551)); sleeping workers that stop and
  are woken by the server ([ERNDL-1414 The waker: sleeping workers stop, the server wakes them (takes over
  Durable's sleeps)](https://linear.app/earendil/issue/ERNDL-1414)).

## More

`pi:harness` (for plugin authors: tools on a kind, parts, prompt sections, hooks, code mode), `pi:target-api` ("What the
agent can reach: the harness's things tools", "Code mode", "Who sent an input"). Related plugins: `pi.sessions`,
`pi.subagents`, `pi.docs` (`docs__list`, `docs__read`), `pi.search` (`history__search`, `history__read`),
`pi.mentions`, `pi.prompt`.
