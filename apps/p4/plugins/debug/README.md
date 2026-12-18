# Session Info

A debugging view into a session, for people building and running Pi: everything its worker stores and runs, in one pane
beside the conversation. Off by default; turn it on in Plugins, then add **Session Info** from a session's "+" menu.
Agents get no tools from it.

## What it adds
- **The Session Info pane** (side part `pi.debug.session-info` of a session view): six sections, each a tab; Trace,
  Prompt, Context and Data show the conversation picked in the pane's bar (at first, the one the session view shows).
  Its section and conversation are its piece of the address (`~side/pi.debug.session-info/<section>[/<conversation>]`),
  so a reload lands on them and Back returns to the section shown before.
- **The session's debug read** (`pi.debug.session-debug`, on the session's worker): what the pane loads, read from
  Durable in the session's worker. Its one tick, Configure, gives all of it.

## For people
Open a session, press "+" in its area and pick **Session Info**. The sections:

- **Overview**: the session's id, model, location and conversations as the server has them; where the session is
  stored (the worker's folder and its store, which holds Durable's conversations, entries, documents and tasks); the
  worker process (pid, runtime, uptime, memory); Durable's scheduling, live tasks and queued inputs; every model's and
  tool's usage and cost; the run settings the plugins give.
- **Trace**: one conversation's runs, newest first, each a waterfall of its model calls (from the request's start for
  its duration, with tokens in, cache reads and writes, tokens out, cost and stop reason), its tool calls and the calls
  a script made inside them (a call still waiting for its result striped up to now), with the prompt's changes,
  compactions and resets between them. A chart above shows each model call's input and its cached part, so a prompt
  change that broke the provider's cache stands out. Open a row to see its figures. **Show entry** loads the
  full entry as JSON; **Hide entry** closes it.
- **Prompt**: the system prompt the model has, section by section in its order, replayed from the context's `pi.system`
  entries (what was sent, never a fresh render), with **Copy the prompt**; the tools declared to it; the agent Durable
  resolves now, its extensions with their tools, sections and hooks, and the sections it renders that show nothing.
- **Context**: what the next request sends, estimated by part (about 4 characters a token), beside the provider's
  count of the last request, and each message of it with its size.
- **Tasks**: Durable's live task graph as a tree, live as it changes, and the scheduler's inspection.
- **Data**: Durable's documents (`pi.agent`, `pi.provider`, `pi.live`, `pi.inbox`, `pi.usage`) and conversation record,
  the agent thing's rows, and every entry as stored (images' bytes left out).

The pane follows Durable's task graph and loads its sections again a moment after it changes, so a running agent's
trace grows as it works; **Refresh** loads them at once. In Trace and Data, **Load earlier entries** fetches the next
page of older entries.

## Rules
- The pane needs Configure on the session's agent thing (Editor of the session): the prompt holds the agents'
  instructions and files read where they work, more than a reader of the transcript sees. Without it the pane says
  "Session Info needs Editor on this session: it shows the agents' prompt and all the session stores."
- Holding the pane starts the session's worker, as opening the session does, and keeps it running while the pane is
  open.
- It only reads: nothing in the pane changes the session.

## Configuration
Off by default (`plugin.json`'s `"default": "off"`). An owner turns it on on the Plugins page, or with
`pi-roam plugin on pi.debug` while the Pi runs (`pi.json`'s `plugins.on` for a stopped one).

## More
`pi:sessions` and `pi:harness` ("What runs where": a session's worker, Durable, the prompt and extensions),
`pi:target-api` §9 ("Sessions and the agent thing"). Related plugins: `pi.sessions`, `pi.transcript` (the session view
the pane sits beside), `pi.harness`.
