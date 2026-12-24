# Session search

Search over what was said in the sessions: people find messages across every session they may read, and a session's
worker searches its own conversations' earlier messages for the context tools (`pi.context`). Both read one index of
committed user and assistant text, kept beside the Pi's data.

## What it adds

- **Search messages…** (`pi.search.messages`) in Cmd+K. The command accepts the current query and opens a page
  of results. It is available across apps when a plugin supplies `TranscriptEntryLink` (`/v1/web/transcript`)
  to open the exact entry. Without a provider, the command stays hidden and history search still works.
- **Session search** (`SessionSearch`, `@earendil-works/pi-roam/v1/search`) finds message text across the sessions a
  person may read. Only the command's results page queries it. No session worker needs to open.
- **History search** (`SearchHistory`, `@earendil-works/pi-roam/v1/search`): a session's worker's search of one of its
  own conversations, which the context tools' `search` (`pi.context`) answers from.
- **The index** (`server/search.sqlite` in the Pi's data folder): committed user and assistant text, written by each
  session's worker while it is open and read only by this plugin's server code.

## For agents

The agents search their own conversation's earlier messages through the context tools (`pi.context`):
`pi__context__tools__search` searches this index, and `__read` reads the entries it finds from the conversation itself.

## For people

Open Search in the coding app or press Cmd+K. Type to find sessions by title.
Choose **Search messages for “…”** to search indexed text across the sessions you can read.
A message result names its session and the session's place, and opens the transcript at that message.

## Rules

- A person sees a match only in a session where they have Read; access and the session's name and path are read anew
  at each search and checked again for the sessions in the results. Only people may hold `SessionSearch`.
- A session's worker reports and searches only its own session (`SearchHistory` admits a worker alone, for its own
  session); the index is never served raw to a person or a worker.
- Indexing runs only while a session's worker is open: it never starts a worker or restores a session, so messages
  not indexed before the worker closed show up once the session opens again. A conversation another made (a
  subagent's) is indexed once it has a name or is archived; the main conversation always.
- Text is searched, not titles; a forked conversation's inherited messages are indexed once, in the conversation they
  were said in.
- Chinese, Japanese and Korean words are found inside a sentence, their characters together and in order.
- Archiving a session keeps its indexed text; removing it for good purges it.
- The person's search contract (`/v1/search`) is proposed under
  [ERNDL-1634 Session search](https://linear.app/earendil/issue/ERNDL-1634/session-search).

## Configuration

- The index is derived data in `server/search.sqlite`, outside Radius backups. A plugin apply can reopen or upgrade
  a compatible index; a missing or incompatible one needs a server restart.
- A Pi without this plugin doesn't clean up its index. Before installing it again, if sessions may have been removed
  for good in the meantime, stop the server and delete `server/search.sqlite` and its SQLite sidecar files.

## More

`pi:sessions` ("Searching transcripts", "The search index"); related plugins: `pi.context` (the agents' history
tools), `pi.commands` (the command menu), `pi.transcript` (entry link contract), `pi.sessions`.
