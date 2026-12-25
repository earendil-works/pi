# Subagents

Subagents are helpers a session's main agent starts beside itself: each a conversation of the session with its own
name, model, folder and tools, which the agent messages, waits on, stops and archives. This plugin gives the agents
the subagent tools, and people the subagents' bar, list and tabs to watch and write to them.

## What it adds

- **Subagent tools** (thing kind `pi.subagents.tools`, a configuration): a switch (`enabled`, on until switched) and its
  Use tick ("Start and message subagents", agents only, Viewer), which gives the agents the subagent tools while the
  switch is on; and Agents in here can change this (`manage`, kept in `disabled`, the switches off besides `enabled`):
  off, the agents don't get the kind's own tools below. Pi has one, seeded at Global, so every session has the tools
  unless it is switched off, a place disables it, or a place overrides it with its own (Override here, switched its
  own way).
- **The subagents themselves** live on the session's agent thing (`pi.sessions.agent`, the sessions plugin's): each a
  row with its name (unique among the session's subagents not archived), model, location, tools allowlist, whether it
  was forked, and whether it is archived.
- **The subagents' bar**, **list** and **tab** (`SubagentsBar`, `SubagentPane`), placed by the coding app's session
  frame, and the subagent tools' cards in the transcript.
- **Open subagent…**, a command menu command.

## For agents

The subagent tools are behind code mode, in the kind's namespace `pi__subagents__tools` (its one line in every
request; `api("pi__subagents__tools")` gives the tools and the instructions, kept under code mode's 400 characters so
they show inline), in every conversation of the session while the agents have Use on the Subagent tools thing in effect
and it is switched on. Every request carries only the namespace's line: the tools cost nothing until a script looks
them up. Subagents need code mode: where it is switched off, there are none. One tool per action; spawn, update and stop
are the main agent's (`scope: "main"`: a subagent never gets them, and a call made anyway is refused), a subagent may
send, answer and list:

- `spawn({ name, task, context?, model?, location?, tools?, wait? | once?, schema? })`: starts a subagent working on
  `task` at once. `context: "fresh"` (default) starts with the task alone, `"fork"` from your conversation as it was
  before this turn. `model` and `location` (`{ folder, machine? }`) left out: yours (the model as it is now). `tools`:
  an allowlist of direct tools, `codemode` and whole code-mode namespaces (each with its tool set's own `make`,
  `config` and `switch`); left out: all of yours; `[]`: none at all,
  not even code mode: it can only answer, for a subagent that reads text from strangers (`["codemode"]`: send, answer
  and list alone). Any other list comes with code mode and send, answer and list.
  Answers its name and exactly the tools it got.
- `send({ to, message, wait? })`: a message to a subagent, or `to: "main"`; it reaches the receiver at its next step,
  also mid-turn. The main agent's send restores an archived subagent.
- `answer({ name })`: its latest answer now, never waiting:
  `{ state: working | idle | failed | stopped, text?, result? }`.
- `update({ name, model?, location?, tools? })`: changes its model, location or tools; `null` goes back to yours
  (the model as it is now).
- `stop({ name, archive? })`: stops its work; `archive` also puts it away.
- `list({ archived? })`: the subagents, and for the main agent the tools it may give.

Without `wait`, a call answers at once and the subagent's answer comes back as a message from it
(`<sender kind="subagent" …>`, with its outcome), also mid-turn: the script ends, the agent keeps working and ends the
turn when done, never polling. With `wait: true` on spawn or send the call resolves with `{ text }`, `{ result }` or
`{ error }` instead, and nothing is reported; `once: true` on spawn waits the same and archives it once it answered (for
fan-out); `schema` (a JSON Schema of an object, on a spawn with `wait` or `once`) gives it a `reply` tool, and the call
resolves with `{ result }`. A subagent's final answer is its report; its `send` is for questions and notes while it
works. A subagent changes its own model, thinking and location with `pi__sessions__session__configure`, never its
tools.

```ts
const all = await Promise.all(["src", "test"].map((dir) => tools.pi__subagents__tools__spawn({
	name: "dead-" + dir, task: `List dead code in ${dir}/.`, tools: ["read"], once: true,
	schema: { type: "object", properties: { items: { type: "array", items: { type: "string" } } }, required: ["items"] },
})));
return all.map((a) => a.result?.items ?? a.error);
```

The Subagent tools things themselves: `pi__subagents__tools__config({ thing })` answers `{ enabled, disabled }`;
`__switch({ thing, tool?, on })` (`tool`: `subagent`, left out, the subagent tools, or `manage`) and
`__make({ workspace?, enabled?, disabled? })` (answers `{ thing, applies }`; a make takes the switches in effect
there for those it leaves out) need Admin for agents, so a session's own agents can't switch their subagents back on. They can still delete an override
living in their own session (they are its Editors): to keep a session's subagents off, switch off or disable the
Subagent tools thing at a place above it, or lock Pi's in `pi.json`. While `manage` is off where the Subagent tools thing is in
effect, the agents don't get these three tools, and a call of one is refused.

## For people

- **The bar**, right above the session's composer while it has subagents not archived: "Subagents · 3 running" (or
  their count, "· 1 failed", or one subagent's name). A press opens the list.
- **The list**: the subagents grouped Failed, Running and Done, each with its name, its model where it differs from
  the main one's, its time or how long it runs, and why a failed one failed (the words that came with it, "Rate
  limited", else its reason in words, never a code); Archive on each (Archive all for Done), a name filter past eight,
  and the archived ones in a fold at the end, each with Restore. A press opens its tab.
- **A subagent's tab**, beside the conversation: its transcript over its own composer ("Message reviewer…") with its
  model picker, so you watch it work and write to it. Stopping it is its composer's Stop. An archived one's composer
  says "Sending restores this subagent". Opened also by a report's sender line, a spawn's card in the transcript,
  and the command menu's Open subagent…. The card's Open icon names the transcript it opens. Until the conversation
  is known the card shows the name without an Open icon.
- A place's Settings has the Subagent tools thing: its switch and Agents in here can change this (Edit: people at Editor),
  Override here to switch them another way below, or Disable here, and agents there and below start no subagents.

## Configuration

Pi's Subagent tools thing takes its switch (`enabled`) from `pi.json`; with `"lock": true` it is fixed everywhere (nobody
switches it, nor `manage`, which keeps the value it had; no place hides or overrides it):

```jsonc
{ "kinds": { "pi.subagents.tools": { "value": { "enabled": false }, "lock": true } } }
```

## Rules

- Archive (Participant on the session's agent thing) archives or restores a subagent; registering one and choosing
  its tools (Start subagents, Editor) are the agents' only: people never set a subagent's tools.
- A spawn's model must be one the session's model providers offer; a subagent never runs on another model than the
  one asked for.
- Namespaces are granted whole: a single tool inside a namespace can't be named. Code mode with send, answer and list
  comes with any tool given, and a one-shot's `reply` always; the namespace itself is never given. An allowlist that is
  empty, or names nothing on offer, gives no tools.
- Archiving stops a subagent's work as a person's Stop does and withdraws what stays queued. The main conversation's
  Stop never reaches a subagent. A person's Stop of a subagent is reported to each sender once: "The user stopped this
  subagent."
- A subagent's message to an archived sibling is refused; only the main agent's send (and a person's) restores one.
- No cap: subagents run on the session's one worker and share its budget.
- Switching it off or losing Use only stops offering the tools: subagents already running go on, messages already
  sent still arrive, and pending deliveries resume after a restart. A script's call after the switch is refused.

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.

`pi:target-api` ("Subagents" in "9. Sessions and the agent thing"), `pi:sessions` ("Subagents on A"). Related plugins:
`pi.sessions` (the agent thing holding them), `pi.transcript` (their transcripts and composers), `pi.harness`.
