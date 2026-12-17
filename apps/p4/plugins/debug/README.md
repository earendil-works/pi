# Session Info

A debugging view into a session, for people building and running Pi: everything its worker stores and runs, in one pane
beside the conversation. Off by default; turn it on in Plugins, then add **Session Info** from a session's "+" menu.

## What it shows

- **Overview**: the session's id, model, location and conversations as the server has them; where the session is
  stored (the worker's folder and its store, which holds Durable's conversations, entries, documents and tasks); the
  worker process (pid, runtime, uptime, memory); Durable's scheduling, live tasks and queued inputs; every model's and
  tool's usage and cost; the run settings the plugins give.
- **Trace**: one conversation's runs, newest first, each a waterfall of its model calls (from the request's start for
  its duration, with tokens in, cache reads and writes, tokens out, cost and stop reason), its tool calls and the calls
  a script made inside them (a call still waiting for its result striped up to now), with the prompt's changes,
  compactions and resets between them. A chart above shows each model call's input and its cached part, so a prompt
  change that broke the provider's cache stands out. A row opens to its figures and its whole entry.
- **Prompt**: the system prompt the model has, section by section in its order, replayed from the context's `pi.system`
  entries (what was sent, never a fresh render); the tools declared to it; the agent Durable resolves now, its
  extensions with their tools, sections and hooks, and the sections it renders that show nothing.
- **Context**: what the next request sends, estimated by part, beside the provider's count of the last request, and each
  message of it with its size.
- **Tasks**: Durable's live task graph as a tree, live as it changes, and the scheduler's inspection.
- **Data**: Durable's documents (`pi.agent`, `pi.provider`, `pi.live`, `pi.inbox`, `pi.usage`) and conversation record,
  the agent thing's rows, and every entry as stored (images' bytes left out).

## Access

The pane needs Configure on the session's agent thing (Editor of the session): the prompt holds the agents'
instructions and files read where they work. Holding the pane starts the session's worker, as opening the session
does, and keeps it running while the pane is open.

The pane follows Durable's task graph and loads its sections again a moment after it changes, so a running agent's
trace grows as it works; Refresh loads them at once.
