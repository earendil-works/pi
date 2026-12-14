# Session search index

`pi.search` indexes committed user and assistant text while a session's worker is open. It doesn't start workers.
The worker reads a page of Durable entries once per scan attempt and sends it in smaller batches. An individual
message over the batch size goes alone, intact. Each acknowledgement records the range committed in SQLite. If a
scan is interrupted, the worker discards its page and starts again from SQLite's bookmark. A failed conversation
leaves other conversations free to advance. A wake gets one delayed retry, without keeping the worker busy during
the delay. If the retry fails, the range stays pending until another transcript or settings change, reconnect, or
worker start.

The index is derived data in `server/search.sqlite`. Archiving keeps hits. Permanent session removal uses
[`SessionRemoved`](../../docs/sessions.md#permanent-removal) to delete hits and write a marker that rejects late
batches, before the session's agent rows are retired. If the index is unavailable, the cleanup fails and retries
with the agent thing's deletion hook. If a live apply finds no compatible file, restarting the server lets the
plugin create or rebuild it. The separate index and the things store do not share a transaction; a power loss can
roll back an index cleanup that the things store had already recorded as done. Durable and the index also recover
independently. When a worker finds its bookmark beyond the recovered end of a conversation, it removes just that
conversation's stale indexed tail and fences old batches. This is not a full consistency check: it runs when the
worker opens the conversation and cannot detect a lost tail whose entry IDs were already reused. If recovery
loses an entire conversation, its orphaned rows can still appear in search and can collide with reused entry IDs.

If you manually remove `pi.search`, the plugin no longer cleans up its database. The operator is responsible
for the file and SQLite's sidecars, including removing the old index with the server stopped before reinstalling
if any sessions may have been deleted in the meantime.
