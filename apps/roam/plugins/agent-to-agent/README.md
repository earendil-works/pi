# Agent to agent

A session's main agent messages, asks and stops other sessions' agents, and replies to those that wrote to it. Who may
reach whom is set by places: each Agent to agent tools thing in effect makes an agent network of the sessions below it, a
session's inbox says whether others may start with it, and agents that are Admin at a session pass both.

## What it adds

- **The kind `pi.agent-to-agent.messages`** ("Agent to agent tools"): one of the agent tools, one per place, the nearest
  applies; seeded in Pi, so every session is in Pi's agent network until a place overrides it (Override here: an agent
  network of its own, fenced both ways) or hides it (Disable here, or a closed place, Inherit things off: no agent
  network there until somebody shows one there, which needs Admin). One switch per tool
  (`send`, `answer`, `stop`, `list`) and `manage` for the kind's own tools. Making one and switching it need Admin, for
  people and agents alike: whoever may share a place sets its agent network, so Disable here, Enable here, moving and
  removing one need Admin there too.
- **Each session's inbox**: `open` (any session of its agent network may start with it) or `replies` (only those it
  wrote to may write back). A Private session's inbox is `replies` unless set while Private; one set before Private
  turned on reads as `replies` while it is Private. People at Editor of the session set it, agents at Admin.

## The rules

A session's main agent (S) may start with another live session (T), by `send`, `answer` or `stop`, when both have an
Agent to agent tools thing in effect and either

1. it is the same thing (one agent network) and T's inbox is `open`, or
2. S's agents are Admin at T now (a role row; an elevation too once
   [ERNDL-1551 Agents ask for a role](https://linear.app/earendil/issue/ERNDL-1551) builds it, planned), which passes
   the agent network and the inbox.

Each message S starts with gives T one `send` back to S (a reply): no `answer`, no `stop`, nothing more. A reply needs
both sessions live, nothing else. A message waits for T's run to end (`followUp`) unless it asks to steer; it carries
S's sender block (`<sender kind="agent" session="…">`). A Stop stops whatever runs in T when it lands, and withdraws
the other sessions' agents' messages queued there.

## What people see

- **The thing's Settings**: one row per tool, then Agents in here can change this. On a session's Settings the Agent to
  agent thing in effect there ends with the session's inbox, "Messages from other sessions": from any session of its
  agent network, or only replies to its own messages, its default named (only replies while Private); people at Editor
  of the session set it.
- **Share**: on a session's or a place's Share, and in an invite link's sheet, where an Agent to agent tools thing is in
  effect with messaging, reading answers or stopping on: "People here can message, read the answers of and stop the
  other sessions in the agent network of <place> through its agent" (a place's: "through the agents of the sessions
  here"), the place its thing lives at. Giving someone access to a session gives them its agent's power.
- **The transcript**: an agent's message under its sender line (another session's agent, by its session's name), and
  the tools' steps in plain words.

## For agents

The tools, behind code mode, are the main agent's only (subagents never get them):

```ts
await tools.pi__agent_to_agent__messages__list({});                        // { sessions: [{ may, session, name }], next? }
await tools.pi__agent_to_agent__messages__send({ session, message });      // { as: "message" | "reply" }; steer: true
                                                                           // goes into the run under way
await tools.pi__agent_to_agent__messages__answer({ session, entries: 5 }); // { state, answers: [{ text, at, author }] }
await tools.pi__agent_to_agent__messages__stop({ session });               // { stopped }
await tools.pi__agent_to_agent__messages__inbox({ session, inbox? });      // { inbox, set, private }: read, or set
                                                                           // (Admin at that session)
```

`inbox` is one of the kind's own tools beside `make`, `config` and `switch` (while `manage` is on). Subagents get none
of these tools, and a main agent can't give them to one.

A refusal says which rule refused it.

## How it runs

```text
S's worker: a tool -> the thing in effect's method (the things layer lets S's agents in with Use)
server:     the kind's method decides by the rules above, on reads taken at the call, then acts as the server:
            SessionControl { session: T } -> send | answer | stop    (T's worker, started if down)
```

- The kind's methods are the broker; the caller (`{ kind: "agent", session: S }`) comes from the principal, never input.
- A message is an input by `{ kind: "agent", session: S, name }`, its request id `a2a:<S>:<task>`: a tool call seen
  again places nothing twice and answers what it was. A reply spends its grant before it is placed; one whose outcome
  is lost costs the grant, never a second message.
- The plugin's store records every send by its request id (a message, or a reply and whether it was placed), keeps
  the reply grants and each session's inbox where set; a session removed for good takes all of its own.
- A session's inbox is the plugin's own object `SessionInbox { session }` on the server: read by whoever is present at
  the session, set by people at Editor and agents at Admin; the inbox row on Settings and the agents' `inbox` tool hold
  it.
- The agent network in effect at a workspace, as the Share note shows it, is the plugin's own object
  `NetworkInEffect { workspace }` on the server, held by whoever is present there: it follows their things list of the
  kind there to the thing in effect, and that thing and its place to `AgentNetwork { thing, place }`, one per network
  for every holder (its switches and its place's name, read as the server); a move or another thing coming into effect
  holds the new network and lets go of the old. One hold, so the note costs Share no wave of its own.
- The page: the inbox row is `switchesPage`'s `more` part; the Share note is the plugin's entry in the things plugin's
  `ShareParts` registry (`/v1/web/things`), drawn atop Share and in an invite link's sheet from `NetworkInEffect`.

## For plugins

- **`setSessionInbox(session, inbox, ctx)`** (`@earendil-works/pi-roam/v1/server/agent-to-agent`): server code that made a
  session sets its inbox right after the make (a bot's channel, a game lab), as trusted code.
