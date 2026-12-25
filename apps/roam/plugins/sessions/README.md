# Sessions

Sessions are places with an agent of their own: each holds the conversations of its main agent and subagents, the
model they use and the folder on a machine they work in. This plugin makes sessions, keeps each one's model and
location, and gives places Session defaults, what new sessions made below them start with.

## What it adds

- **Session** (workspace kind `pi.sessions.session`): a leaf place (no workspaces below it) with agents of its own and
  its own worker. Made by an Editor of the place it's made in (Make); a person maker is Admin of it (a session's
  agents making one get no role on it; one made Private needs their Admin there), its own agents Editor.
  Shared, or Private (`shared: false`: rows from above stop at it, an Admin's still pass). A field its make leaves
  out comes from the nearest Session defaults.
- **Session tools** (kind `pi.sessions.session-tools`) in a place's Settings under Agent tools: one switch per tool
  the agents get over sessions. Pi has one at Global with every tool on; a place overrides or disables it. People's
  own ways, the automatic naming and other plugins' server code need none of them.
- **Agent** (thing kind `pi.sessions.agent`): one per session, made with it and fixed there (it can't be removed or
  moved). It holds the session's default model and location, the main conversation, each conversation's own choices
  and the subagents. Its ticks:
  - Read (Viewer): see the transcripts.
  - Send (Participant, people only): every message, a steer, a queued follow-up; take back one's own queued message.
  - Stop (Participant, people only): stop a run, cancel a running compaction.
  - Configure (Editor): choose models, locations and compaction, set the main conversation, compact by hand.
  - Archive subagents (Participant): archive or restore a subagent.
  - Start subagents (Editor, agents only): register a subagent and choose its tools.
- **Session defaults** (thing kind `pi.sessions.defaults`, a configuration): model, location, shared, and the view a new
  session opens with. Pi has one, "Session defaults", at Global; a place below gets its own with Override here. Never
  in a session: it shapes only sessions made below its place. Made and edited by an Editor (people) or an Admin
  (agents); read by Viewers.
- **Session mentions** (mention type `pi.sessions.session`): a message names another session with `@`; its agents read
  its name and path where they have a role there.
- **Read marks** (mark `pi.sessions.read-at`): per person and session, the newest answer they have seen; a session with
  a newer answer is unread for them.
- **Who is here**: every page showing a session counts as being there; the coding app shows the people present.
- **Chat mode**: a person's message to the people in a session (`ChatEntry`) that the agent doesn't act on; the next
  message a person sends the agent carries what was said since it last heard (a `<chat>` block after the sender
  block). Whom a message goes to is each person's own choice in their composer (the transcript plugin's).
- **What a session spent** (`SessionSpend`, on its worker): every conversation's spend by kind (the main one and each
  subagent, archived ones too) and its newest answer's cost, read off the views the worker already follows for its
  reports, so a page shows the session's total without holding every subagent's transcript; the composer's cost figure
  draws it (the transcript plugin's).
- **Page parts** other plugins place: the folder picker (`LocationPicker`), where a session runs (`SessionLocation`), a
  session row's status mark (`SessionMark`), the first-login ask (`FirstLogin`), a side pane's conversation picker
  (`ConversationPicker`: the Files and Changes panes choose whose folder or repository they show), and the move
  dialog's line "Work in the new place's folder". The conversations such a pane can show (`usePaneConversations`): the
  main one, then each subagent not archived, by name.

## For agents

`pi__sessions__session`, sessions, each tool given while its switch is on in the session tools in effect, the set's own
`pi__sessions__session_tools__make`, `__config` and `__switch` beside them:
- `make({ workspace, name, model?, location?, shared? })`: a session in a place (Make there, Editor). `shared: false`
  makes it Private; left out, `shared`, `model` and `location` follow the nearest Session defaults. `location` is
  `{ kind: "folder", location: { machine, folder } }` or `{ kind: "scratch", machine }` (a new empty folder made for
  it); `null` is a scratch folder on This device. Its agents wait for a person's message. You are Admin of it.
- `config({ session? })`: your session's `name`, `model`, `location`, `shared` and `opensWith`; `model` and `location`
  are your conversation's own, else the main conversation's, else the session's. `session` (a session's workspace id)
  reads another's (Read there, Viewer).
- `configure({ session?, name?, model?, thinking?, location?, shared?, opensWith? })`: changes only the fields given.
  As the main agent, `model` and `location` change the session's default and your conversation; a subagent changes
  only its own model (`null`: the main agent's as it is now) and location. `location` is `{ folder, machine? }` (a full
  path; a machine by id or a name only one machine here has; needs Work there). `location: null`: a subagent works where
  the agent that spawned it works again; for the main agent the session and its conversation then work nowhere (no
  folder: file tools and commands cannot run), and so do new conversations and subagents without a location of their
  own. `thinking` alone changes the level of the model you run on now. `name` and `opensWith` need Rename, `shared`
  Share (Admin). Model and location apply from your next tool call and next request.
  With `session` the main agent changes another session as a person would (Configure on its agent thing, Editor).
- `archive()`: archives your own session once this run ends with your answer (main agent only; needs Move in the
  session, Editor; only when asked). Answers `{ archives: "when this run ends" }`.

`pi__sessions__defaults`, Session defaults:
- `make({ workspace, name?, model?, location?, shared?, opensWith? })`: Session defaults at a place (Admin there),
  starting from those in effect there; never in a session; one per place.
- `config({ defaults })`: their values (Viewer).
- `configure({ defaults, ..., manage? })`: changes the fields given, keeps the others (Admin).

These three are given where the nearest session defaults, those a new session made at your session's place would start
with, have **Agents in here can change this** (`manage`) on, as they do unless set; where none are in effect they are gone.

Finding sessions, renaming, moving, archiving and removing them are the things tools (`pi__things__workspace`, the
harness plugin's); archiving your own session is `archive` above.

```ts
const { session } = await tools.pi__sessions__session__make({
	workspace: project,
	name: "Fix login",
	location: { kind: "folder", location: { machine: thisDevice, folder: "/home/ann/code/webshop" } },
});
await tools.pi__sessions__session__configure({ thinking: "high" });
```

## For people

- A new session starts on the coding app's start screen: its words, a model and where it works (the folder picker's
  "~/code/webshop at build-box", a scratch folder, a recent folder or Browse…). Made that way, its first message names
  it.
- The session's header shows where it runs; with Configure a press is the folder picker, and a pick applies from the
  agents' next request or tool call.
- A place's Settings has its Session defaults: model and thinking level, Folder, and "Shared with people here". Each
  row writes only its own field. Override here makes a place's own. Its sharing checkbox applies when the defaults
  are submitted. Disable here makes new sessions there start from the built-in defaults.
- Type a session title in the command menu to open a session across projects. Commands appear immediately.
  Session matches appear after a brief pause in typing. **Switch session…** still lists nearby sessions by most
  recent activity, and you can find it by typing “change session”.
- The command menu: Rename session, Archive session, Delete session…, Restore session…, Switch session… (the sessions
  beside this one), Move to project…, Change location…, Set current model as default, Set default model…, Set default
  thinking level…, Change default location…. Each shows only where you may do it; none has a default key.
- Without a model provider, the first-login ask offers Sign in (to whoever may make a provider), or says an owner signs
  in.

## Rules

- Defaults apply only when a session is made; changing them never moves existing sessions. An explicit `null` in a
  make stays `null`: `location: null` is a scratch folder on This device, never "inherit".
- A session's own agents are Editor of it, so an agent may switch its own model. Editing or overriding Session defaults
  is an agent's only at Admin (a setup agent's), since defaults change what agents do.
- A role at a place gives its ticks on every session's agent below: Editor on a project gives Send, Stop and Configure
  on each session there. Archiving a session needs Move on its parent; its own agents archive it with Move in the
  session (`archive`).
- A model is chosen only from those the session's providers offer it; a move needs the machine rule (a person's Use, an
  agent's Work) and a folder the machine can place.
- What people with Read alone on a machine (a session's Participants and Viewers) reach of it in Files, the Changes
  pane and the prompt lists: the folders where the session's main conversation and each subagent not archived work (a
  conversation's own location, else the session's), on that machine, live (`place-folders.ts`, the session's source
  for `pi.files`' `PlaceFolders`): a move takes them along, an archived subagent's folder drops out.
- Where a session starts: an asked location (refused if the maker may not use its machine); else a usable preset;
  else a scratch folder on This device; else nowhere. A scratch folder is `<scratch root>/<session id>` on the
  machine; nothing removes it, and a forked or duplicated session works in the same one.
- A name someone chose is never replaced by the first message's.
- An archived session's work freezes: nobody reaches it until it is restored, then it resumes where it was. Removing
  one removes its worker, its data and its transcripts for good.
- Only its sender takes a queued message back; Stop returns every person's queued typed messages to their composers.
- A chat message mentioning the session's own agent (`@Pi`) goes to the agent. The agent hears the chat with the next
  message any person sends it, at most the newest 100 messages, the rest counted.
- Agents sending to other sessions is planned:
  [ERNDL-726 Agent-to-agent](https://linear.app/earendil/issue/ERNDL-726).

## Configuration

`pi.json`'s `kinds["pi.sessions.defaults"].value` sets the fields of Pi's Session defaults, pushed when the file's
value changes; a person's later change stands until then (no lock). A model's provider and a location's machine are
named by id or by key (`{ "thing": "pi.providers.anthropic:anthropic" }`, `{ "thing": "pi.environments.this-device" }`).

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.

`pi:sessions` (by section: "The session workspace", "The agent thing", "Models and locations", "Read marks"),
`pi:target-api` ("9. Sessions and the agent thing", "Session defaults"), `pi:things`. Related plugins:
`pi.transcript` (the conversation and composer), `pi.subagents`, `pi.harness` (the agents' runtime and things tools),
`pi.environments` (machines), `pi.providers` (models), `pi.coding` (the start screen and session frame).
