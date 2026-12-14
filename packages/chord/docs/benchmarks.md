# Chord v2 benchmarks

Light benchmarks of hot paths, run by hand (not in CI), recorded per slice for later slices to compare against
(owner, 2026-10-22). Each section names its script, the machine and what the numbers include.

## Slice 3a: remote objects over one link

Script: `test/bench/links.ts`, run from `packages/chord` with
`node --conditions=source --experimental-strip-types --expose-gc test/bench/links.ts` (about 15 s). Node 24.4.1,
Intel Core i9-13900, one process: server and client host on one memory link (`queueMicrotask`), every case once per
codec, side by side.

Payloads, modelled on p2: entries `{ id, text, author, at }` in one document of a local store, exposed by a remote
view; "1,000 items" are entries with 80-character texts (the notes list), "500 KB" are 500 entries of 960 characters
(a conversation document). Commits are server-side method calls (one transaction each) on the store.

What the numbers include:

- *first hold to live*: the first `client.get`, which also activates the view on the server; one sample, so it moves
  by a few hundred µs between runs (JIT and collector state).
- *hold to live (mean of 100)*: further `client.get`s of the live view, each released: the `hold`, the snapshot, the
  `bound` message encoded, decoded and checked, the replicas built (two link hops).
- *wire bytes*: one whole message as its codec writes it (memory links add nothing).
- *encode / decode*: that message through the codec alone (`decode` without the schema check), averaged over 10,000
  runs (1,000 for snapshots and the 1 MiB call), the fastest of five such loops (one loop of a microsecond-sized
  message is at the mercy of the collector and the JIT).
- *heap per encode + decode*: heap bytes allocated per message while encoding and decoding it that many times,
  measured with `GCProfiler` (the growth plus what the collections freed); `ArrayBuffer` backing stores (the message
  bytes themselves) are outside the heap.
- *array buffer kept per encoded message*: the `process.memoryUsage().arrayBuffers` growth while 50 encoded copies of
  the message are kept, per message: the backing store a queued or held message keeps. Freed buffers are not reported
  reliably inside a loop, so allocation of temporary buffers is not measured. V8 keeps very small typed arrays on the
  heap, so the smallest binary messages show 0 B here.
- *commit to frame*: from the server's method call to the client's watch listener, averaged over 1,000 commits: the
  call and its transaction, the encodes, the hop, decode, check, apply, and the watch's delivery.
- *heap / array buffers retained per hold*: the heap and `arrayBuffers` growth of holding the 1,000-item view, after full collections, divided by the
  holds; both ends (the provider's member encoders and subscriptions, the consumer's member decoders and replicas,
  each its own decoded copy of the snapshot), median of seven trials.

| Case                                                                            | binary | text |
| ------------------------------------------------------------------------------- | --- | --- |
| notes list of 1,000 items: first hold to live (activation, one sample)          | 0.958 ms | 1.041 ms |
| notes list of 1,000 items: hold to live (two hops, mean of 100)                 | 0.666 ms | 0.686 ms |
| notes list of 1,000 items: snapshot: wire bytes                                 | 133.7 KiB | 133.7 KiB |
| notes list of 1,000 items: snapshot: encode / decode                            | 291.1 µs / 266.4 µs | 312.3 µs / 302.8 µs |
| notes list of 1,000 items: snapshot: heap per encode + decode                   | 441.5 KiB | 441.8 KiB |
| notes list of 1,000 items: snapshot: array buffer kept per encoded message      | 137.7 KiB | 133.7 KiB |
| 500 KB document: first hold to live (activation, one sample)                    | 1.461 ms | 1.555 ms |
| 500 KB document: hold to live (two hops, mean of 100)                           | 1.138 ms | 1.309 ms |
| 500 KB document: snapshot: wire bytes                                           | 496.5 KiB | 496.5 KiB |
| 500 KB document: snapshot: encode / decode                                      | 615.4 µs / 390.8 µs | 687.5 µs / 528.3 µs |
| 500 KB document: snapshot: heap per encode + decode                             | 1511.2 KiB | 1511.2 KiB |
| 500 KB document: snapshot: array buffer kept per encoded message                | 500.5 KiB | 496.5 KiB |
| one appended item: commit to frame                                              | 0.037 ms | 0.031 ms |
| one appended item: messages per commit, encodes per hold                        | 1, 1 | 1, 1 |
| one appended item: state message: wire bytes                                    | 165 B | 175 B |
| one appended item: state message: encode / decode                               | 1.4 µs / 1.4 µs | 0.9 µs / 1.1 µs |
| one appended item: state message: heap per encode + decode                      | 2607 B | 3034 B |
| one appended item: state message: array buffer kept per encoded message         | 165 B | 175 B |
| one changed field: commit to frame                                              | 0.036 ms | 0.031 ms |
| one changed field: messages per commit, encodes per hold                        | 1, 1 | 1, 1 |
| one changed field: state message: wire bytes                                    | 27 B | 38 B |
| one changed field: state message: encode / decode                               | 0.6 µs / 1.0 µs | 0.5 µs / 0.7 µs |
| one changed field: state message: heap per encode + decode                      | 2005 B | 2527 B |
| one changed field: state message: array buffer kept per encoded message         | 0 B | 38 B |
| one removed item: commit to frame                                               | 0.031 ms | 0.029 ms |
| one removed item: messages per commit, encodes per hold                         | 1, 1 | 1, 1 |
| one removed item: state message: wire bytes                                     | 23 B | 34 B |
| one removed item: state message: encode / decode                                | 0.6 µs / 1.0 µs | 0.5 µs / 0.7 µs |
| one removed item: state message: heap per encode + decode                       | 1704 B | 2575 B |
| one removed item: state message: array buffer kept per encoded message          | 0 B | 34 B |
| streamed reply, 2,000 appends: time per append                                  | 0.031 ms | 0.027 ms |
| streamed reply: bytes per append, total                                         | 23 B, 45.0 KiB | 34 B, 66.5 KiB |
| streamed token: wire bytes                                                      | 23 B | 34 B |
| streamed token: encode / decode                                                 | 0.5 µs / 1.0 µs | 0.5 µs / 0.6 µs |
| streamed token: heap per encode + decode                                        | 1696 B | 2527 B |
| streamed token: array buffer kept per encoded message                           | 0 B | 34 B |
| 1 hold(s) of 1,000 items: heap / array buffers retained per hold (both ends)    | 154.1 KiB / 47 B | 159.7 KiB / 21 B |
| 1 hold(s): messages per commit                                                  | 1 | 1 |
| 10 hold(s) of 1,000 items: heap / array buffers retained per hold (both ends)   | 175.2 KiB / 41 B | 175.2 KiB / 44 B |
| 10 hold(s): messages per commit                                                 | 1 | 1 |
| call, small argument: round trip                                                | 0.016 ms | 0.015 ms |
| call, small argument: call message: wire bytes                                  | 16 B | 23 B |
| call, small argument: call message: encode / decode                             | 0.6 µs / 0.4 µs | 0.5 µs / 0.6 µs |
| call, small argument: call message: heap per encode + decode                    | 1580 B | 1603 B |
| call, small argument: call message: array buffer kept per encoded message       | 0 B | 23 B |
| call, small argument: result message: wire bytes                                | 9 B | 14 B |
| call, small argument: result message: encode / decode                           | 0.4 µs / 0.3 µs | 0.5 µs / 0.5 µs |
| call, small argument: result message: heap per encode + decode                  | 1219 B | 1509 B |
| call, small argument: result message: array buffer kept per encoded message     | 0 B | 14 B |
| call, 1 MiB bytes argument: round trip                                          | 0.192 ms | 0.159 ms |
| call, 1 MiB bytes argument: call message: wire bytes                            | 1024.0 KiB | 1024.0 KiB |
| call, 1 MiB bytes argument: call message: encode / decode                       | 113.7 µs / 1.4 µs | 123.5 µs / 1.5 µs |
| call, 1 MiB bytes argument: call message: heap per encode + decode              | 3042 B | 3383 B |
| call, 1 MiB bytes argument: call message: array buffer kept per encoded message | 1028.0 KiB | 1024.0 KiB |

Observations:

- One message per commit and one encode per hold in every case (W1).
- The binary codec makes small messages 30-45 % smaller (a streamed token 23 B against 34 B; a changed field 27 B
  against 38 B) and allocates less heap per message; both are about 1 µs per small message each way. Binary decodes
  small messages a little slower than text: it makes one call per field (varints, strings, one `JSON.parse` per value)
  where text makes one `JSON.parse` of the whole tuple; the difference is under 1 µs per message and not worth
  optimizing. Snapshots are JSON in both and about the same size; binary decodes them faster, text encodes them a
  little faster (binary encodes the JSON text, then copies it into the message once).
- A binary message keeps a right-sized backing store (a 500 KB snapshot keeps about 500 KiB, not the 1.5 MB a buffer
  reserved for the worst-case UTF-8 length kept before the review).
- Kept backing stores of small binary messages (owner, 2026-10-22): a message is written into a 256-byte starting
  buffer, whose exact size is not known before the message is written, so in-place encoding does not right-size it.
  `finish` copies to an exact-size buffer when the spare room is at least 64 bytes and more than an eighth of the
  message. The appended-item state message (165 B) now keeps 165 B instead of 256 B, for about 0.2 µs more per encode
  (1.1 against 1.3-1.4 µs); messages up to about 100 B were copied before already (they show 0 B: V8 keeps such small
  arrays on the heap); large ones end within their 4 KiB of room and are not copied (the 1 MiB call keeps 1028 KiB).
- Large snapshots (owner's profiling request, 2026-10-22): the earlier "hold to live" gap (2.67 ms binary, 1.67 ms
  text) was one sample each; averaged over 200 holds both codecs took about 1.2 ms. The remaining real gap was the
  encode (886 against 718 µs): binary encoded the JSON text into its own buffer, then copied it into the message.
  Long strings (from 4,096 UTF-16 units) are now encoded straight into the message buffer behind a fixed five-byte
  length (a padded varint), and short ones (up to 42 units, a one-byte length) too: binary now encodes a 500 KB
  snapshot in 650 µs against text's 690 µs and holds it in 1.14 ms against 1.30 ms.
- A 1 MiB `bytes()` argument travels as 1 MiB plus a few bytes in both codecs (not base64's 1.33 MiB); its decode is a
  view (under 2 µs), its encode the one copy into the message.
- Encoding is not the bottleneck at these sizes; no CBOR.
- Each hold's replica is its own decoded copy (about 160-175 KiB for 1,000 entries); two references from one host are
  two holds by design.

## Slice 3b: surviving drops

Script and machine as for slice 3a (`test/bench/links.ts` now runs the 3b cases after the 3a ones, about 37 s).

New cases, both on the 1,000-item notes list view (133.7 KiB snapshot):

- *reconnect, N reference(s)*: N references held on the client (N holds of one provider object); the server's end
  of the link closes, the client sees the drop, then a new link is accepted and connected. *Time to all live*: from
  `connect` to every reference's `ref.state` being `live` again (the re-holds, N snapshots encoded, decoded and
  adopted as one frame `[["r", value]]` per member); the mean of 20 reconnects for one reference, 5 for 100. *Bytes*:
  what the new link carried both ways until then (the handshake included).
- *1,000 calls parked while down*: a small call (`ping`) made 1,000 times right after `connect`, before the re-hold is
  bound, so every call parks; time from `connect` to the last result (the re-hold, then 1,000 calls sent in order and
  answered), mean of 10; the order is checked at the provider and in the results.

| Case | binary | text |
| --- | --- | --- |
| reconnect, 1 reference of 1,000 items: time to all live (mean of 20) | 0.870 ms | 0.791 ms |
| reconnect, 1 reference of 1,000 items: bytes down / up | 133.7 KiB / 63 B | 133.8 KiB / 110 B |
| reconnect, 100 references of 1,000 items: time to all live (mean of 5) | 63.1 ms | 66.4 ms |
| reconnect, 100 references of 1,000 items: bytes down / up | 13370.5 KiB / 4718 B | 13371.1 KiB / 6736 B |
| 1,000 calls parked while down, flushed on reconnect: time to the last result | 14.9 ms | 13.8 ms |
| 1,000 parked calls: run in the order they were made | yes | yes |

Regression rows (the live paths of 3a, same run):

| Case | binary | text |
| --- | --- | --- |
| notes list of 1,000 items: hold to live (two hops, mean of 100) | 0.750 ms | 0.682 ms |
| 500 KB document: hold to live (two hops, mean of 100) | 1.134 ms | 1.308 ms |
| one appended item: commit to frame | 0.037 ms | 0.031 ms |
| one changed field: commit to frame | 0.036 ms | 0.029 ms |
| streamed reply, 2,000 appends: time per append | 0.031 ms | 0.027 ms |
| 1 hold of 1,000 items: heap / array buffers retained per hold (both ends) | 154.6 KiB / 47 B | 160.1 KiB / 21 B |
| 10 holds of 1,000 items: heap / array buffers retained per hold (both ends) | 175.1 KiB / 41 B | 175.4 KiB / 44 B |
| call, small argument: round trip | 0.016 ms | 0.014 ms |
| call, 1 MiB bytes argument: round trip | 0.192 ms | 0.191 ms |
| messages per commit, encodes per hold (every commit case) | 1, 1 | 1, 1 |

Observations:

- The live paths are unchanged within noise (3a: 0.67 / 0.69 ms per hold, 0.037 / 0.031 ms per appended item, 154.1 /
  159.7 KiB per hold); message sizes and encodes per commit are identical. A live reference's call checks its state
  once and makes no queue; `ref.state` is not made until read.
- A reconnect costs what the holds cost the first time: about 0.63 ms and one 133.7 KiB snapshot per reference of
  this size (100 references: 63 ms, 13 MiB). The consumer sends only the `hold`s (47 B each binary).
- 1,000 parked calls take about 14 ms to flush and answer, a little less than 1,000 sequential round trips (16 ms):
  they leave in one turn once the re-hold is bound. Each parked call keeps its arguments and one timer until sent.

## Slice 4a: links and relays

Script: `test/bench/relay.ts`, run from `packages/chord` with
`node --conditions=source --experimental-strip-types --expose-gc --no-flush-bytecode test/bench/relay.ts` (about
5 s; the forked workers are the same file run with the argument `worker`). Machine as for slice 3a. Binary codec
throughout. The topology is the one of slice 4a's example: a tab (a client host), a server with an address and a
route for `Session`, and per session a worker host whose `Store` (a local document) backs a remote `View` placed on
the session; the tab holds the view through the server, which relays (no part parsed).

What the numbers include:

- *call to frame*: the tab calls `stream` (one commit appending `" tok"` on the worker) and waits for both the result
  and its watch frame; mean of 1,000 after 100 warm-up calls. Through a relay that is four hops for the call and four
  for the frame and result (tab → server → worker → server → tab); the baseline is a tab directly on the worker.
  Slice 3a's *commit to frame* started at the provider, so these are not comparable with it.
- *bytes per commit*: bytes the server sent to the tab, and received from the worker, per commit (the `state`
  message and the call's result; acks and the call go the other way). From the worker the messages carry the tab
  link's origin (two bytes each).
- *first hold, `resolve` included*: a `tab.get` of a new session: the route resolves (an in-process worker host is
  created, connects, loads its facet with 1,000 entries and activates the view), the relayed hold, the 133.7 KiB
  snapshot through two links. The IPC row's first hold includes forking a Node process with strip-types (one sample).
- *the throttled tab*: the tab's end of its link delivers at 64 KiB/s (whole messages, in order; idle time banks no
  budget) in **virtual time**, 10 ms steps, so 60 s stalls run in well under a second. Per step: one token committed
  on the worker (100 tokens/s), the throttle's delivery, then every host's turn. Phases: the first snapshot of the
  500 KB view (8 s of virtual time at 64 KiB/s), 2 s of streaming, the pause (a stall: the tab receives nothing, so
  it acknowledges nothing; or the control: the same streaming without a stall), then 10 s more of streaming and
  until the tab's text equals the worker's. *Caught up after the stall*: virtual time from the end of the pause to
  the first step where the tab's view equals the worker's document; *bytes until then*: what the throttle delivered
  meanwhile. *Heap growth during the stall*: the
  process's heap after full collections at the end of the pause minus at its start (all hosts share one process;
  compare with the control row, which is the same streaming without a stall). *Commit at the worker*: the mean time
  of `store.stream` (the transaction, its flush: an encode when the window has room, a push into the pending queues
  when it is full), outside the pause and during it. *Longest message handling at the provider*: the longest single
  received message handled after the pause at the worker, the provider of the tab's state: its end of the tab link
  directly, of the route link relayed (the `ack` that sends the folded `state`).
- *calls*: tab B's sequential `ping`s through the relay, alone and while tab A has issued 10,000 `ping`s at once on
  the same session (two holds, two origins at the worker, each with its N = 256 running calls; the relay forwards at
  once).

| Topology (1,000 streamed tokens into the 1,000-item notes list view) | call to frame | bytes per commit: to the tab / from the worker |
| --- | --- | --- |
| memory tab, in-process worker (memory links) | 0.053 ms | 27 B / 29 B |
| memory tab, forked worker (IPC) | 0.097 ms | 27 B / 29 B |
| first hold to live, the fork included (one sample) | 240 ms | - |
| loopback WebSocket tab (`ws` serving, Node's `WebSocket`), forked worker (IPC) | 0.148 ms | 27 B / 29 B |
| no relay: memory tab on the worker (baseline) | 0.034 ms | 27 B / - |

| Hold to live, the 1,000-item notes list view (133.7 KiB snapshot) | time |
| --- | --- |
| first hold, `resolve` of an in-process worker included (mean of 20) | 1.375 ms |
| hold of a resolved session through the relay (four hops, mean of 100) | 0.763 ms |
| no relay: hold on the worker (two hops, mean of 100, baseline) | 0.703 ms |

| Throttled tab (64 KiB/s), 100 tokens/s into the 500 KB view | caught up after the pause | bytes to the tab until then | heap growth during the pause | commit at the worker, outside / during the pause | longest message handling at the worker after the pause |
| --- | --- | --- | --- | --- | --- |
| direct, 1 s stall | 0.02 s | 485 B | 28.0 KiB | 0.018 ms / 0.030 ms | 0.169 ms |
| direct, 10 s stall | 0.08 s | 4147 B | 134.2 KiB | 0.029 ms / 0.023 ms | 0.053 ms |
| direct, 60 s stall | 0.38 s | 23.7 KiB | 392.2 KiB | 0.028 ms / 0.017 ms | 0.138 ms |
| direct, 60 s without a stall (control) | 0.01 s | 23 B | 482.7 KiB | 0.025 ms / 0.017 ms | 0.005 ms |
| relayed, 1 s stall | 0.02 s | 485 B | 7.5 KiB | 0.025 ms / 0.025 ms | 0.057 ms |
| relayed, 10 s stall | 0.08 s | 4147 B | -25.3 KiB | 0.030 ms / 0.015 ms | 0.059 ms |
| relayed, 60 s stall | 0.38 s | 23.7 KiB | 513.5 KiB | 0.026 ms / 0.015 ms | 0.146 ms |
| relayed, 60 s without a stall (control) | 0.01 s | 23 B | 257.1 KiB | 0.023 ms / 0.021 ms | 0.003 ms |

| Calls through the relay (in-process worker, memory links) | p50 | p95 | max | calls |
| --- | --- | --- | --- | --- |
| tab B alone | 0.012 ms | 0.018 ms | 0.600 ms | 1,000 |
| tab B while tab A has 10,000 calls in flight or queued | 4.851 ms | 10.701 ms | 10.708 ms | 27 |
| tab A: 10,000 calls at once, until the last result | 657 ms | - | - | 10,000 |

Observations:

- A relay hop costs about 0.019 ms per commit-to-frame on memory links (0.053 against 0.034 ms for call, commit, frame
  and result) and adds no bytes to the tab: the server forwards the worker's message with the origin taken off (ids
  unchanged, parts copied once); the origin costs two bytes per message on the route link. IPC to a forked worker adds about 0.04 ms, a loopback WebSocket to the tab another 0.05 ms.
- Hold to live through the relay is within 9% of a direct hold (0.763 against 0.703 ms): the relay never parses the
  133.7 KiB snapshot. A first hold that resolves an in-process worker (create, connect, load, activate) takes 1.4 ms;
  forking a strip-types Node process takes about 240 ms, which is the app's to hide (start workers ahead).
- Directly, the provider's pending queue folds a stall of any length into one append (24 KiB of text after 60 s,
  sent in 0.38 s at 64 KiB/s); committing while the window is full costs no more than committing with room (about
  0.02 ms), and the folded message is encoded in under 0.2 ms. The stall adds no heap beyond the control's, which is
  the streamed text itself on the worker and the tab.
- Through the relay a stall now costs what it costs directly (decision "Relay flow control per origin"): the worker
  keeps the tab origin's window and folds its commits into its pending queues, the relay forwards and acknowledges
  per message. Before this rework the relay ran the tab's window itself and recovered with `reset`: every stall, even
  1 s, cost three full snapshots (about 1.5 MiB) and about 24 s to catch up under sustained streaming.
- Tab B's calls are their own origin at the worker, with their own N, but B's call still waits behind the up to 256
  calls of A running there (one worker, one event loop): about 4.9 ms median, 11 ms p95, against 0.01 ms alone. A's
  10,000 calls take 0.07 ms each (its window of 256 refills one reply round trip through the relay at a time).
- A first run of this script found about 350 B retained per call or commit: `AbortSignal.any` on Node 24.4.1 keeps
  cleanup entries per call while its sources live (nodejs/node#62367, fixed in 24.16.0). Calls and gets now link
  their signals only until they settle (`withLinkedAbortSignal`); the numbers above are after that fix (heap during a
  60 s stall: 2.3 MiB before, 0.4 MiB after).

## Slice 4b: authority and housekeeping

Script: `test/bench/compression.ts`, run from `packages/chord` with
`node --conditions=source --experimental-strip-types --expose-gc test/bench/compression.ts` (about 5 s). Node
24.4.1, Intel Core i9-13900, one process.

Payloads: the 500 KB document of slice 3a (500 entries `{ id, text, author, at }` of 960 characters), but with
prose-like text (words from a small vocabulary in a fixed pseudo-random order, some with numbers: it compresses about
3.6x at level 1, as conversation JSON does; the `"x".repeat` texts of the earlier benchmarks would compress about
100x and say nothing), and a 1 MiB string as a call's result (a file export). Compression is option (b) as built:
`nodeCompression` (zlib's raw deflate at level 1) at the origin; the owner inflates with `nodeCompression`
(synchronous, a Node client) or `DecompressionStream` (asynchronous, a browser).

- *deflate at the origin / inflate*: one part through the adapter alone, mean of 20, the fastest of three loops.
- *end to end*: a server and a client host on a memory link (binary codec); *hold to live* is a further `get` of the
  live view (snapshot encoded, deflated, sent, inflated, parsed, replicas built), *call to result* a call returning
  the 1 MiB string; *bytes received* is the one message as the client's link delivered it.

| Payload | JSON | deflated (level 1) | deflate at the origin | inflate, sync (`nodeCompression`) | inflate, async (`DecompressionStream`) |
| --- | --- | --- | --- | --- | --- |
| 500 KB snapshot | 494.9 KiB | 137.4 KiB | 3.308 ms | 0.915 ms | 1.400 ms |
| 1 MiB result | 1024.0 KiB | 286.1 KiB | 6.856 ms | 1.757 ms | 3.113 ms |

| End to end over a memory link (binary codec) | snapshot: bytes received | hold to live (mean of 20) | 1 MiB result: bytes received | call to result (mean of 20) |
| --- | --- | --- | --- | --- |
| uncompressed | 494.9 KiB | 1.197 ms | 1024.0 KiB | 1.939 ms |
| deflated, inflated synchronously (Node client) | 137.5 KiB | 5.632 ms | 286.1 KiB | 10.868 ms |
| deflated, inflated asynchronously (browser client) | 137.5 KiB | 6.356 ms | 286.1 KiB | 12.198 ms |

Rerun after the review fixes (inflate only after admission by the part's owner, a tagged adapter result, byte counts
for the threshold): the same within noise (the asynchronous inflate of the 500 KB part varies between 1.4 and 2.0 ms
from run to run).

Observations:

- Level 1 cuts prose-like JSON to 28% (494.9 to 137.4 KiB, 1 MiB to 286 KiB) at about 6.7 ms per MiB deflated at the
  origin and 1.8 ms per MiB inflated synchronously; `DecompressionStream` takes about twice as long as zlib's
  synchronous inflate (3.1 against 1.8 ms per MiB) and adds its own turns, which the in-order holding of the link's
  later messages absorbs.
- On a memory link (no transport time) compression only costs: hold to live 1.2 → 5.6 ms, the 1 MiB call 2.0 →
  10.9 ms. It pays where bytes take time: at 10 MB/s a 500 KB snapshot takes about 50 ms uncompressed and 14 ms
  compressed (plus 4.3 ms of deflate and inflate); at 1 MB/s (a phone) 500 ms against 140 ms. On IPC to a worker
  (gigabytes per second) it does not pay for itself on that hop: it pays on the tab's WebSocket, where the relay
  forwards the worker's deflated part as it is (a test counts no inflate at the relay).
- Parts at or below 16 KiB (UTF-8 bytes) are never compressed (a state change, most call arguments), nor is a part
  that deflating does not make smaller (sent as the bytes encoded for the attempt, never encoded twice), nor hold
  params, nor call arguments sent up a parent link: the cost per message of the slices 3a-4a benchmarks is unchanged. The binary codec's part prefix (length doubled, plus one when deflated) costs
  a byte more for parts between 64 and 127 bytes.

## Slice 6a: the store

`test/bench/store.ts` (run by hand: `node --conditions=source --experimental-strip-types --expose-gc
test/bench/store.ts` from `packages/chord`): Node 24.4.1, `chord/sqlite/node` on a fresh SQLite file per burst
for both sides (the same pragmas and file system), 7 bursts of 1,000 commits after a warm-up burst; per commit, the
median and p95 of single commits and the burst's mean.

The gate (decision "The commit-step benchmark"): the store without outbox no slower than Durable's `SqliteStorage`.

| Case | Durable | Chord store | Chord store + outbox |
| --- | --- | --- | --- |
| (a) one document delta per commit (step level) | 23.7 / 31.4 / 32.9 µs | 13.4 / 18.7 / 20.9 µs | 16.6 / 29.2 / 26.7 µs |
| (b) one table `put` (Durable: one entry append) | 19.3 / 27.1 / 29.5 µs | 13.2 / 23.6 / 20.6 µs | 17.5 / 28.1 / 26.3 µs |
| (c) whole transactions back to back, no watch (Durable `Session`, Chord host) | 35.0 / 61.1 / 44.4 µs | 18.1 / 27.2 / 25.7 µs | 20.3 / 38.8 / 30.7 µs |
| (c) the same with a watched document | 34.1 / 55.4 / 42.4 µs | 20.6 / 26.3 / 27.1 µs | 20.2 / 39.0 / 29.9 µs |
| (d) one in-memory document per transaction (no store) | | 2.5 / 2.9 / 2.7 µs | |
| (d) the same, watched | | 2.6 / 4.4 / 2.7 µs | |

Every gate case passes. The outbox adds 3-5 µs per commit (one `INSERT` of the commit's writes as JSON). The heap after
GC at the end of the whole script is about 3 MiB above its start (the modules and statement caches loaded on the way).

In-memory transactions against HEAD (before slice 6a), after the second fix round (`Transaction.draft` returns its
draft's promise as it is: an in-memory `change` settles in 5 microtask turns, HEAD 6, a test guards it): one `change`
per transaction through a host, 15 bursts of 1,000 per process with a timer around each `change`, HEAD's source
extracted beside this checkout, the same script on both, alternating processes pinned to one CPU (`taskset -c 4`),
three runs; median / p95 / burst mean:

| Case | HEAD | now |
| --- | --- | --- |
| unwatched document | 2.52-2.55 / 4.96-5.02 / 5.41-5.44 µs | 2.56-2.60 / 5.02-5.06 / 5.69-5.71 µs |
| watched document | 2.96-3.07 / 6.44-6.54 / 6.81-6.90 µs | 2.96-3.01 / 6.35-6.42 / 6.88-6.95 µs |
| watched derive through a reference | 3.14-3.29 / 6.77-6.93 / 8.38-8.50 µs | 3.06-3.08 / 6.49-6.53 / 7.52-7.54 µs |

What the differences are (the second review's measurements, Opus):

- The change path itself is at HEAD's level or below. Without the per-operation timer, a tight loop of 200,000 changes
  costs 3.67-3.69 µs against HEAD's 3.70-3.78 µs (and the loop of the timed harness 4.85-5.06 µs against
  5.15-5.24 µs). Allocation per change is lower (7,703 B against 8,035 B, measured with a semi-space of 128 MB so no
  scavenge lands in a burst), and so are the collections (40 hosts of 2,000 changes: 34 scavenges against 38, 2
  mark-compacts on both).
- The median difference of the timed harness (+1-2% here, up to +3-7% elsewhere) comes from the per-operation timer:
  it stays with zero collections in the bursts and disappears without the timer, so it is harness-sensitive (code
  layout, inline caches), not work in the change path.
- The burst means differ by where a mark-compact lands: the worst burst per process coincides with a mark-compact over
  a larger old space (67 MB against 45 MB before the collection, about 18 MB after on both; a pause of 5.2-7.1 ms
  against 3.0-3.7 ms), which is heap-growth timing, not extra garbage. Host setup is about 3% above HEAD (21.9-23.2 µs
  against 21.1-21.9 µs per host, create, load and get; close equal), which the burst means include too.

Calls and references (`taskset -c 4`, five alternating pairs of processes; one host, 21 bursts of 3,000 operations
after 3 warm-up bursts, a timer around each; reads: 200,000 per burst, burst means). Every call admits its handler to
the drain and its cleanup (call count, `ctx.get` references) in one map entry with one reaction: 19 promises per call
against HEAD's 20, a test guards it. A reference's state members are its object's member sources (one per object and
member, re-bound when a new attempt goes live): a watch through a reference gets the member's frame passed on as it is
(one call more per frame), a read goes through one getter more.

| Case | HEAD | now |
| --- | --- | --- |
| local call: median / p95 / burst median / burst p95 | 1.49-1.51 / 1.93-1.99 / 1.64-1.67 / 2.51-2.75 µs | 1.47-1.48 / 1.93-1.96 / 1.59-1.61 / 2.40-2.47 µs |
| `change` under a watch through a reference, derive member: median / p95; frames per second | 2.80-2.92 / 4.64-4.80 µs; 268,000-282,000 | 2.76-2.87 / 4.75-4.84 µs; 278,000-288,000 |
| the same, document member | 2.68-2.79 / 4.58-4.79 µs; 285,000-306,000 | 2.67-2.76 / 4.57-4.79 µs; 285,000-306,000 |
| `ref.member.value`, derive member | 9.24-10.82 ns | 8.53-8.57 ns |
| `ref.member.value`, document member | 10.02-10.10 ns | 10.30-10.32 ns |

Calls are 1-3% faster than HEAD (bursts' p95 10% lower), watches through a reference at HEAD's level (p95 +1-2% for a
derive member, more frames per second), a derive member's read faster; a document member's read costs 0.25 ns more
(the member source's getter in front of the slot's).

A local document member re-exposed by a remote object and held over a memory link (one `change` and its state message
per operation; Astra's third review harness, `taskset -c 4`, alternating pairs, 41 bursts of 10,000 after 3 warm-up
bursts): a member source passes its subscribers (holds, member sources re-exposing it) on to the member it follows, so
their frames take no extra hop. Burst median 7.80-8.38 µs against HEAD's 7.82-8.35 µs, burst p95 8.84-9.44 against
9.52-10.06 µs, median per operation 6.76-7.34 against 6.82-7.29 µs (before the pass-through, one run: 8.51 / 13.05 µs
against 7.99 / 10.36 µs). Host setup (+2-4%) and a document member's read through a reference (+0.25 ns) are accepted
as they are.

After Delta's tracker stopped allocating a `WeakRef` per change (pi a92283056, merged as 95ec93a08), against HEAD
95ec93a08 (which has that change too) extracted at a path as long as this checkout's (44 characters). Sol's tight
harness without a per-operation timer (`taskset -c 4`, five alternating pairs of processes, 31 bursts of 10,000 after
3 warm-up bursts; medians of the burst medians, ranges in parentheses):

| Case | HEAD | now |
| --- | --- | --- |
| unwatched `change` | 1.96 µs | 1.96 µs (0.0%) |
| `change` under a watch of the document | 2.24 µs | 2.19 µs (-2.1%) |
| `change` under a watch through a reference | 2.23 µs | 2.21 µs (-0.8%) |
| `change` under a watch of a derive through a reference | 2.33 µs | 2.26 µs (-2.9%) |
| local call | 1.36 µs | 1.33 µs (-1.9%) |
| a document member forwarded into a remote object, held over a memory link | 6.60 µs (6.54-6.63) | 6.52 µs (6.48-6.59) (-1.2%) |
| the same, yielding a macrotask every 1,000 operations | 6.67 µs (6.57-7.02) | 6.54 µs (6.42-6.79) (-1.9%) |

Collections over one forwarded-link run (`--trace-gc-nvp`, 340,000 operations, two processes each; scavenges and
promotion were the same in both):

| Run | Promoted | Scavenges | Mark-compacts | GC pauses |
| --- | --- | --- | --- | --- |
| HEAD | 6 MB | 158 | 2 | 154 ms |
| now | 7 MB | 148 | 2 | 147-148 ms |
| HEAD, yielding every 1,000 | 6 MB | 186 | 2-3 | 149-162 ms |
| now, yielding every 1,000 | 7 MB | 178 | 2-3 | 145-149 ms |

History: the fifth fix round's measurement, before the Delta change (failure calls once per episode, watches on
failed sources, keyed pins still loading). Sol's tight harness without a per-operation timer (`taskset -c 4`, five
alternating pairs of processes, 31 bursts of 10,000 after 3 warm-up bursts; burst medians, HEAD's source at
`/tmp/chord-head4`, this checkout at its own path):

| Case | HEAD | now |
| --- | --- | --- |
| unwatched `change` | 2.91 µs | 2.95 µs (+1.5%) |
| `change` under a watch of the document | 3.14 µs | 3.10 µs (-1.4%) |
| `change` under a watch through a reference | 3.10 µs | 3.08 µs (-0.4%) |
| `change` under a watch of a derive through a reference | 3.21 µs | 3.26 µs (+1.6%) |
| local call | 1.37 µs | 1.35 µs (-2.0%) |
| a document member forwarded into a remote object, held over a memory link | 7.80 µs | 8.32 µs (+6.6%) |
| the same, `--no-allocation-site-pretenuring` | 8.12 µs | 8.04 µs (-1.0%) |
| the same, yielding a macrotask every 1,000 operations | 7.17 µs | 8.61 µs (+20%) |
| the same, yielding, `--no-allocation-site-pretenuring` | 7.21 µs | 7.52 µs (+4.2%) |

Allocation per operation, with a fixed semi-space of 256 MB so no scavenge lands in the measured 20,000 operations, is
below HEAD's in every case: 6,942 B against 7,317 B unwatched, 8,383-8,393 B against 8,764 B watched, 8,935-8,939 B
against 9,338 B for a derive, 8,405-8,413 B against 8,764 B through a reference, 2,885 B against 3,089 B over the
link. What stays after the link drains and a GC is equal (18.9 against 19.0 B per operation).

The forwarded-link gap is not work or retention in 6a's code. It is a V8 decision that depends on heap layout:

- With huge semi-spaces (no scavenges) the two take the same time (10.01 against 10.00 µs). Without pretenuring (the
  flag above) they are equal too.
- An identical copy of this checkout's source runs at HEAD's level (7.1 µs, 7 MB promoted over the run) when its path
  is at most 40 characters long (`/tmp/wexp/packages/chord/src`). From 44 characters on it flips: 46 MB promoted, 4
  mark-compacts instead of 2, about 9 µs. The repository's own path is 44 characters. HEAD's source does not flip at
  any tested path length (28 to 62 characters).
- `--trace-deopt` shows the flip: V8 marks the allocation site of the delta tracker's per-change overlay context
  (`createContext`, inlined into `beginChange` and `Transaction.#begin`) as tenured. From then on every change's context
  is allocated in old space and dies there.
- The contexts survive scavenges because each change registers its context as a `WeakRef` target
  (`TrackerImpl.#register`). A `WeakRef` keeps its target alive until the current job ends, and scavenges do not
  clear it. So a site that allocates one context per change shows a high survival rate.
- Heap snapshots taken during and after the run are equal between the two trees, and no 6a object outlives its
  change.
- pi a92283056 ("Delta's tracker holds its one open change without a WeakRef") removed the cause: the numbers above
  it show the forwarded link at HEAD's level with 6-7 MB promoted and 2 mark-compacts on both.

A retirement under a diamond of derives (`test/bench/derives.ts`: 40 derives in 13 layers of two derives joined
by a third, 2^13 paths from top to bottom, the bottom watched; one step retires and recreates the document in one
transaction): 9.8 µs median, 17.7 µs p95 per step with one visit per derive per batch; 349 µs without the visited set
(one visit per path).

Binary `state` messages (`test/bench/links.ts`, against HEAD, alternating, pinned): an entry without retirements
costs no extra byte (165 / 27 / 23 B for one appended item, one changed field, one removed item, as at HEAD); encode
and decode are at HEAD's level (one changed field, 200,000 runs, best of 9: encode 1,167-1,203 ns against
1,172-1,275 ns, decode 692 against 685-705 ns); heap per encode and decode 1,592 / 1,631 / 1,363 B against 1,684 /
1,726 / 1,355 B; commit to frame within HEAD's range (0.112-0.166 ms against 0.111-0.164 ms). After the second fix
round (`taskset -c 4`, two runs each): commit to frame 0.086-0.087 / 0.097-0.099 / 0.065 ms against 0.084-0.089 /
0.098-0.099 / 0.064 ms, a streamed append 0.053 ms against 0.051-0.053 ms, the same bytes and heap.

Other costs (one run each):

| Cost | Result |
| --- | --- |
| 100 commits submitted at once: time waiting in the queue against the step itself | median wait 956 µs, step 11.3 µs |
| a query page of 100 rows in an index's order (10,000 rows, cursors) | 113 µs per page |
| one `updateWhere` over 10,000 rows | one step of 10.6 ms (every owner's commits wait behind it) |
| `put` with 10-character text cells / 10,000-character cells (2,000 rows, one commit) | 2.4 / 58.4 µs per row |
| a `rows` migration of 10,000 rows (100 chunks; `taskset -c 4`) | 69-71 ms in all, 7.0 µs per row; chunk commits: first 0.34 ms, last 0.21 ms, median 0.22 ms |

Observations:

- The commit step is cheaper than Durable's per commit: Chord keeps no generic entry log beside the documents engine
  and its tables, and serializes writes before the queue (rule 8).
- Between chunks a migration yields one macrotask without the 1 ms clamp of `setTimeout(0)`: `setImmediate` where the
  runtime has it, else a `MessageChannel` message (Workers, browsers). The same 10,000-row migration takes 191 ms with
  `setTimeout(0)` (99 clamped yields) and 100 ms with messages in Node (0.27 ms per yield there, against 13 µs for
  `setImmediate`).
- Late migration chunks cost what early ones do (paging forward by the last key keeps each chunk's read bounded); the
  spec's estimate of about 15 µs per migrated row holds with room.
- A bulk write's step is the one place a single commit holds every owner's commits for milliseconds; the guide says so.

## Slice 6b: Durable on the store, persisted jobs (2026-10-28)

Node 24.4.1, one CPU (`taskset -c 6`), SQLite files in `tmpdir()`. HEAD is `b2fcfee08`, extracted at a path of the same
length (`/home/badlogic/pi-6h`); runs alternate HEAD and the build.

**Durable's storage benchmark** (`packages/durable/test/storage.bench.ts`, `TIMING_SCALE`), `StoreStorage` (outbox off)
against `SqliteStorage` in the same process, mean ms per operation over three runs (p75 where the mean is one outlier):

| Case | SqliteStorage | StoreStorage | |
| --- | --- | --- | --- |
| exact entry lookup | 0.0030 | 0.0030 | 0% |
| entry page scan (100) | 0.0942 | 0.0940 | 0% |
| filtered task scan (50) | 0.0206 (p75 0.0200) | 0.0220 (p75 0.0207) | +7% mean, +3% p75 |
| exact document address among many | 0.0037 | 0.0037 | 0% |
| document replay tail (0) | 0.0089 (p75 0.0084) | 0.0092 (p75 0.0085) | +3% mean, +1% p75 |
| document replay tail (16 / 128 / 1024) | 0.0300 / 0.1726 / 1.224 | 0.0270 / 0.1522 / 1.135 | -10% / -12% / -7% |
| ancient / recent historical read | 0.1681 / 0.1611 | 0.1541 / 0.1513 | -8% / -6% |
| fork-depth history scan (100) | 0.1177 (p75 0.1156) | 0.1208 (p75 0.1159) | +3% mean, 0% p75 |
| fork-depth head lookup | 0.0361 | 0.0332 | -8% |
| commit one entry (20 samples) | 0.0439 (p75 0.0416) | 0.0601 (p75 0.0373) | +37% mean, -10% p75 |
| commit 100 entries | 0.743 | 0.620 | -17% |
| commit mixed entry/task/submission/document | 0.195 | 0.187 | -4% |
| reopen and first exact read | 0.294 | 0.443 | +51% |

Warm micro-benchmarks behind the same cases (each read 20,000 times; commits 10,000 after 2,000 warm-up): page scan
91.2 vs 90.6 µs, task scan 19.9 vs 20.1 µs, fork-depth scan 114.1 vs 114.9 µs, head lookup 35.3 vs 32.9 µs, document
address 3.57 vs 3.68 µs, replay tail (0) 8.41 vs 8.44 µs; one entry per commit 29.6 vs 27.8 µs mean, 18.4 vs 17.1 µs
median. What it took, beyond the first build's compiled reads, point lookups without a bound `LIMIT`, version columns
selected only past version 1 and the counting read guard:

- **Reads select only the record.** A scan selected an entry's `commit_seq` too (only `entry(id)` needs it): 7% of a
  page scan.
- **No index for head markers on every entry.** `entries.by_head (conversation_id, has_head, id)` cost about 5.5 µs per
  commit (a raw insert: 39.7 vs 45.2 µs); `SqliteStorage` has a partial index (`WHERE head IS NOT NULL`), which the
  table vocabulary does not have. The head markers are an `entry_heads` table instead, written only with an entry that
  has one: a commit without one writes no second index, and a head lookup reads the newest head's id, then the entry.
- **A document record is one JSON text.** `meta` keeps the whole Durable record, its creation seq included; a read
  selects `meta` (and `retired_at` only at a point).
- **A store already at the newest schema opens with one read** (schema version, encoding and metadata row), without
  the migrations' write transaction: 84 → 71 µs on a fresh connection.

Commit one entry: the mean is one sample (Maglev compiling the commit path on the first fixtures: 130 and 386 µs at
fixtures 25 and 30 of the first store round of a 60-fixture replay, none in the second round, no GC or deopt traced);
the median and p75 are lower than `SqliteStorage`'s. Reopen: a fresh connection on a copied file, measured in parts
(`openNodeSqliteDatabase` is the same for both): `SqliteStorage.open` 42-60 µs; `openStore` 63-71 µs (the schema read,
the catalog with its JSON parse) plus `StoreStorage.open` 75 µs (declaring six tables: their SQL rendered, claims; the
catalog check of the table preparation; `max(record_ids.id)` for the allocator, as §2.1 asks; compiling the point
reads), first read +3 µs: about 0.1-0.15 ms once per open, cold code, not on any hot path.

**Statements per commit** (cost guard in `packages/durable/test/store-storage.test.ts`): an entry append and a document
delta take 4 each (`SqliteStorage`: 5 and about 7).

**Memory** (`packages/durable/test/storage-memory.ts`): heap after seeding 0.16 → 0.30 MiB (1k), 0.17 → 0.32 MiB (10k):
a fixed cost of the store (catalog, compiled statements, claims, the store's code), the same at both scales; heap after
reads 0.13 → 0.16-0.18 MiB. Disk 0.61 → 0.58 MiB (1k), 4.34 → 4.38 MiB (10k).

**Chord's commit gate** (`test/bench/store.ts`), HEAD → build, two alternating runs each, medians:

| Case | HEAD | build |
| --- | --- | --- |
| (a) one document delta per commit | 13.6-13.7 µs | 13.8-14.0 µs (+2%) |
| (b) one table put per commit | 12.8-13.3 µs | 13.0-13.2 µs |
| (c) whole transactions (no watch / watched) | 17.2-17.3 / 17.1-17.2 µs | 17.4-17.7 / 17.2-17.7 µs (+2%) |
| (d) one in-memory document (median / burst) | 2.1 / 2.9-3.0 µs | 2.1 / 4.9 µs |
| heap after GC | 2940 KiB | 2996 KiB |

The revisions index is a partial index on bases (`(document_id, seq) WHERE kind = 'base'`): a delta writes no index
entry (the first build's `(document_id, kind, seq)` cost (a) 15%). (d)'s burst is not the in-memory path: run alone
(only section (d), three alternating runs) HEAD gives 4.9-5.1 µs and the build 4.9-5.0 µs per commit, and 40 bursts of
1,000 in a fresh process 2.17 vs 2.18-2.38 µs; in the full gate, HEAD's in-memory path runs warm from the persisted
sections before it, the build's does not share as much of their code (`StoredChange`'s variants).

**Durable's conversation view benchmark** (`test/conversation-view-bench.ts`, `PI_DURABLE_BENCH_STORAGE`), two runs
each, `SqliteStorage` → `StoreStorage`: append one entry per commit 56.1-57.2 → 56.2-57.0 µs with one watch, 61.0-62.1
→ 62.7-63.1 µs with four (+2%); bursts of 50 884-888 → 891 µs; `pi.live` only 62.7-63.0 → 65.1-66.6 µs (+4-6%); a
long-lived watch over 20,000 appends 0.83-0.85 → 0.84-0.85 s CPU; heaps 21.5 → 21.7 MiB.

**Fix round 1** (2026-10-28, after the build reviews): `StoreStorage`'s reads take one promise besides the store's guard
(no `#call` wrapper; `close` waits for its commits, a read changes nothing), their request errors in a tagged result.
Warm micro-benchmark (20,000 runs, two runs each, `SqliteStorage` → `StoreStorage`): filtered task scan 19.8 → 19.8-20.1
µs, `entry(conversation, id)` over the fork chain 23.1 → 21.9-22.3 µs. `storage.bench.ts` (two runs): task scan mean
0.0207 → 0.0217-0.0218 ms (p75 0.0200-0.0203 → 0.0204-0.0206), fork-depth scan 0.1177-0.1188 → 0.1210-0.1242 (p75
0.1154-0.1167 → 0.1160-0.1193), the rest as above.
`conversation-view-bench` "resume 20 back", three runs: CPU 4.23-4.47 → 4.50-5.14 ms for a 3 ms scenario (one sample
each; the head lookup and scans under it are at parity or faster in the micro-benchmark). The persisted-job fixes
(one invocation per call of `run`, held state folded in a `PendingOps`): start 55.5 → 55.2 µs, immediate state change
21.3 → 21.2 µs, deferred 3.2 → 3.5 µs (the fold), in memory unchanged.

**Persisted jobs** (`test/bench/jobs.ts`, 7 bursts of 500, medians): a start (resolved after its commit) 8.4 µs in
memory, 55.5 µs persisted (two commits: the record and state created, then the reservation); a state change inside
`run` 2.7 µs in memory, 21.3 µs persisted (one delta commit, as the gate's (c)), 3.2 µs deferred (stored with the
outcome).

## Slice 8: registries and `host.root` (2026-10-28)

Node 24.4.1, one CPU (`taskset -c 6`), runs alternating. HEAD is `391e83fb1`, extracted at a path of the same length
(`/home/badlogic/pi-h8`); the build was measured in the worktree and, where the worktree itself skewed a result (below),
in an extract of the same sources at `/home/badlogic/pi-x8`.

**Paths under every object** (`test/bench/calls.ts`, new: runs on HEAD as it is), median per operation over nine
bursts, heap allocated per operation, three alternating runs each, HEAD → build:

| Case | HEAD | build |
| --- | --- | --- |
| local method call (its ctx) | 2.80-2.81 µs, 6,894 B | 2.81-2.83 µs, 6,894 B |
| commit through a watched derive (`batch.compute`) | 10.34-10.43 µs, 15,312 B | 10.46-10.51 µs, 15,310 B |
| activation churn: get, live, release (an object with params) | 57.5-59.3 µs, 43,696-43,717 B | 58.1-58.9 µs, 43,782-43,787 B |
| retained per live object (10,000 kept) | 6,586 B | 6,602 B |

The attempt keeps its registry reads, contributions, wake signals and writables in one record made by the first such
declaration, and iterates nothing when there is none: the first build allocated 1,020 B more per activation (six
arrays per attempt, an array iterator per `for … of` over an empty list, a copy from `splice`) and retained 72 B more
per live object; now +70 B allocated and +16 B retained (one field on the attempt, one on the object).

**Existing benchmarks**, HEAD → build: the derive diamond (`derives.ts`, three runs) 9.4-9.8 → 9.5-9.9 µs median; its
pooled p95 16.5-17.1 → 18.4-20.8 µs comes from the run in which V8 tiers the commit path up (per run, after it: HEAD
10.7-11.3 µs, build 10.1-11.3 µs; the first measured runs 15.0-25.6 µs on either side, in another run each), the same
with HEAD's `batch.ts` and `derive.ts` in the build. The store gate (`store.ts`, three runs): every median within
0.4 µs (Chord store 13.0-13.9 → 13.0-14.2 µs, Chord host 17.3-18.2 → 17.3-17.8 µs, in-memory document 2.1 → 2.2 µs),
heap 3,498 → 3,144 KiB. Jobs (`jobs.ts`): start 8.4 → 8.5 µs in memory, 55.4 → 56.2 µs persisted; state change 2.7 →
2.7, 21.3 → 21.8, 3.4 → 3.5 µs. Links (`links.ts`, three runs): wire sizes, encodes, decodes and heap per message
unchanged; its round trips are one cold burst each and vary as much between HEAD runs (commit to frame, text codec,
0.055-0.076 ms). A warmed remote call (2,000 calls per burst, nine bursts, a memory link): binary 7.16-7.24 → 7.17-7.29
µs, text 7.66-7.72 → 7.70-7.83 µs in the extracts; the worktree itself runs the same sources at 7.8-7.9 µs (binary),
an effect of the tree, not the code.

**Registries and writables** (`test/bench/registries.ts`, new), median over nine bursts: `writable.set` delivered
to one watch 0.81-0.91 µs (2.9 KB allocated: the batch and the watch's call); a set of the same value 0.008 µs, 0 B
(one comparison: its batch work is a method of its own, so `set` allocates no closure context); one of 10 contributions
changed while the registry is watched 0.74-0.77 µs, of 100 1.52-1.59 µs (the table built again over every entry, one
compose per set: the counted `chord.registry.composes` is 1.00 per set).

**Fix round 1** (2026-10-28), HEAD extract → build extract (`/home/badlogic/pi-x8`), CPU 6. `calls.ts`, two runs: local
method call 2.80 → 2.80-2.81 µs, 6,894 B both; commit through a watched derive 10.51-10.65 → 10.72 µs; activation churn
57.9-59.0 → 59.3-60.0 µs, 43,714 → 43,769-43,787 B. The derive diamond (five runs): median 9.4-9.8 → 9.5 µs, pooled p95
16.4-16.7 → 19.0-19.2 µs. Per run, both have one slow run while V8 tiers the commit path up (HEAD its second, median/p95
15.5/22.6-22.9 µs; the build its first, 16.4/26.7-27.2 µs) and equal runs after it (HEAD 8.8-9.6/9.6-11.2 µs, build
8.9-9.8/9.7-10.6 µs). `batch.compute` is not the cause: HEAD's `batch.ts` and `derive.ts` in the build give the same
p95, and swapping host files moves it without a pattern (code layout, not work on the path). `registries.ts`:
`writable.set` 0.87 µs, the same value 0.011-0.016 µs and 0 B (the seal check now comes first: a set of an ended
attempt's writable throws whatever its value); one of 10 contributions set 0.71-0.78 µs, of 100 1.43-1.61 µs (one run
in six 3.4 µs on either variant tried: JIT).

## Slice 7a: the dependency model (2026-10-29)

Node 24.4.1, one CPU (`taskset -c 6`), runs alternating. HEAD is `babe30a7e`, extracted at a path of the same length
(`/home/badlogic/pi-h7`); the build in the worktree (`/home/badlogic/pi-7a`).

**Paths under every object** (`test/bench/calls.ts`), median per operation over nine bursts, heap allocated per
operation, three alternating runs each, HEAD → build:

| Case | HEAD | build |
| --- | --- | --- |
| local method call (its ctx) | 2.81-2.82 µs, 6,894 B | 2.80-2.82 µs, 6,894 B |
| commit through a watched derive | 10.43-10.70 µs, 15,310 B | 10.38-10.53 µs, 15,310 B |
| activation churn: get, live, release (an object with params and one dependency) | 58.5-59.9 µs, 43,716-43,719 B | 53.7-55.4 µs, 41,540-41,559 B |
| retained per live object with one dependency (10,000 kept, an ad-hoc probe) | 7,398-7,406 B | 6,931-6,936 B |

An activation whose dependencies are live at the check does not park: one check of its bindings, then its own steps a
microtask later (as HEAD's wait did). The first build parked every attempt with a dependency (a waiter list, a
`parked_long` record, a microtask per wake even outside parking) and cost 62.0-63.6 µs and 580 B more per activation;
now a wake outside parking is a flag, the first-outcome promise is made only for whoever waits (the start barrier),
and an object keeps no `Set` of waits and no settlement promise per attempt (R18's), hence the lower numbers.

**Links** (`links.ts`, three runs each): wire sizes, encodes, decodes, heap per message and retained heap per hold
(176.0 → 175.4-176.0 KiB) unchanged. Hold to live over two hops (mean of 100), binary: 1,000-item list 0.781-0.817 →
0.807-0.811 ms, 500 KB document 1.250-1.278 → 1.289-1.310 ms (+1-3%: the hold counted at its arrival, the index
check of the publication); text 1.545-1.580 → 1.521-1.573 and 3.299-3.379 → 3.317-3.393 ms. Commits to frames,
streamed appends, call round trips and reconnects within the runs' spread.

**Existing benchmarks**, HEAD → build: the derive diamond (`derives.ts`, three runs) 9.4-10.1 → 9.5-9.6 µs median,
p95 19.3-19.9 → 19.3-19.4 µs. Registries (`registries.ts`, three runs): `writable.set` 0.82-0.97 → 0.77-0.87 µs; one of
10 contributions set 0.72-2.71 → 0.70-1.06 µs; of 100 1.50-3.46 → 1.44-3.40 µs (one slow run per side: JIT);
allocation within 20 B. A registry's last good composition keeps the list of contributions it was built from: the
list is replaced (not spliced) when a contributor comes or goes, so a composition costs no copy.

**Fix round 1** (2026-10-29: revocation over paths, retry operations on the wire, the provider's own host-address
check for same-host remote requests, mapped values' provenance), `calls.ts`, three alternating runs, HEAD → build:
local call 2.81 → 2.79-2.82 µs (6,894 B both), watched derive commit 10.45-10.70 → 10.35-10.47 µs, activation churn
58.6-59.8 → 53.9-54.2 µs (43,716-43,720 → 41,559 B); retained per live object with one dependency 7,399-7,405 →
6,930-6,938 B. The address check runs only for a remote type whose consumer and provider `hostAddress` differ; a
retry's operation id is made per `ref.retry()`, and an object keeps its handled ids only once it was retried.

## Slice 7b: reload in the kernel (2026-10-29)

Node 24.4.1, one CPU (`taskset -c 6`), runs alternating. HEAD is `0c3675e64`, extracted at a path of the same length
(`/home/badlogic/pi-hb`); the build in the worktree (`/home/badlogic/pi-7b`).

**Paths under every object** (`test/bench/calls.ts`), median per operation over nine bursts, heap allocated per
operation, alternating runs (the last two after the fixes below), HEAD → build:

| Case | HEAD | build |
| --- | --- | --- |
| local method call (its ctx) | 2.80-2.83 µs, 6,894 B | 2.67-2.70 µs, 6,757 B |
| commit through a watched derive | 10.38-10.69 µs, 15,309 B | 10.22-10.39 µs, 15,312 B |
| activation churn: get, live, release (an object with params) | 53.6-55.3 µs, 41,539-41,560 B | 54.2-55.6 µs, 41,606-41,630 B |
| retained per live object with params and one dependency (10,000 kept, an ad-hoc probe, median of 5) | 8,696-8,700 B | 8,761 B |

The first build cost 60.4-62.7 µs and 2,480 B more per activation: every attempt made an `AbortController` for its
routines and two maps (routine calls, job invocations) whether it had any. Now they are made when routines start or a
run is admitted, and the first dependency check's answer is a shared constant unless someone asks for it; what a reload
did to an attempt is one record made by the first such step. What remains: a few fields on the object (its params key)
and the attempt (its routines, its reload record, its first check), +46-70 B allocated and +61-65 B retained (0.7%).
A local call allocates 137 B less: the method path is split (`#invoke`) so the current version's call builds no
mapping closure.

**Links** (`links.ts`, two runs each): wire sizes, encodes, decodes and heap per message unchanged. Hold to live over
two hops (mean of 100), binary: 1,000-item list 0.780-0.794 → 0.797-0.821 ms (+1-4%), 500 KB document 1.246-1.275 →
1.270-1.275 ms; commits to frames and streamed appends within the runs' spread. Retained per hold of 10: 175.8 → 176.2-176.5
KiB (the hold keeps its request, to be placed again after a reload); the single-hold row 176.0 → 180.2 KiB is one
fixed amount (~4 KiB, code of the new paths), divided by ten in the other row.

**Existing benchmarks**, HEAD → build: the derive diamond (`derives.ts`, two runs) 9.5-9.6 → 9.6 µs median, p95
16.4-19.3 → 14.1-14.3 µs. Registries (`registries.ts`, two runs): `writable.set` 0.94-0.96 → 0.77-0.86 µs; one of 10
contributions set 0.77-1.05 → 0.69-0.72 µs; of 100 1.57-1.58 → 1.54-3.30 µs (one slow run: JIT, as in 7a). Jobs
(`jobs.ts`, two runs): start 8.6-8.7 → 8.5 µs in memory, 55.3-56.1 → 55.3-55.6 µs persisted; state changes within 0.1
µs. The store (`store.ts`): every median within 0.3 µs. The relay (`relay.ts`, three runs): tab B alone 0.014 ms both;
10,000 calls at once 530-723 → 491-785 ms (the spread of either side).

**Reload** (`test/bench/reload.ts`, new): 20 plugins, 1,000 live objects (with params, a document, a derive and a
method each), one plugin reloaded 20 times; medians after two warm-up reloads, two runs:

| Case | reload resolves | all live again | heap after 20 reloads, above after the first |
| --- | --- | --- | --- |
| swap, 50 of the 1,000 objects in the reloaded plugin | 1.58-1.59 ms | 1.64-1.65 ms | 332-338 KiB |
| swap, all 1,000 in it | 35.5-36.3 ms | 36.6-37.2 ms | 191-192 KiB |
| restart (a native each), 50 of 1,000 | 1.20-1.54 ms | 1.90-2.05 ms | 105-106 KiB |
| restart, all 1,000 | 20.0-20.2 ms | 35.8-40.8 ms | 57-58 KiB |

A swap costs about 36 µs per object (its staging record, the new attempt's activation, the hand-over of its old one),
a restart about 20 µs until the reload resolves (staging and the start of each fate; the new attempts activate after
the drains). The heap after reloads levels off (swap, 50 objects: 332 KiB after 20, 437 KiB after 80, 550 KiB after
300 reloads): compiled code and feedback of the new facets, not objects (the GC tests collect old attempts, removed
objects, providers and facets).

**Fix round 1**, CPU 6, alternating against HEAD. `calls.ts`, three runs: local call 2.80-2.82 → 2.66-2.68 µs
(6,894 → 6,757 B); watched derive commit 10.42-10.66 → 10.31-10.47 µs; activation churn 53.7-55.8 → 54.3-55.9 µs,
41,540-41,560 → 41,566-41,584 B (an `?? []` per end, found here, is gone: the round's first measurement allocated
41,698 B); retained per live object with one dependency 8,699-8,700 → 8,768 B. Links (a review measured binary
commit-to-frame +19% and small calls +6% on another CPU): `links.ts`, two runs, binary commit to frame
0.085/0.097-0.099/0.063-0.065 → 0.087/0.097/0.064 ms (append/change/removal), small call 0.038-0.039 → 0.035 ms. A
warmed ad-hoc probe (binary memory link, 2,000 calls and 1,000 commits per burst) measures no regression: call round
trip 9.8-10.2 → 9.9-10.1 µs, commit to frame 60.6-65.1 → 61.0-61.6 µs. Reload benchmark after the round: swap 50 /
1,000 objects 1.50 / 35.9 ms, restart 1.67 / 21.4 ms until the reload resolves (2.12 / 38.1 ms until all are live);
heap after 20 reloads 339 / 193 / 104 / 68 KiB.

**Fix round 2**, alternating against HEAD. Stock `links.ts` on CPU 22, six rounds each before and after the fix
(medians, binary / text): before, small call 0.062 → 0.068 / 0.058 → 0.064 ms (+10%), commit to frame within 1%
(append 0.156 → 0.156, changed field 0.165 → 0.162, removal 0.120 → 0.119 ms binary). Cut-down copies located it:
calls alone, or after the snapshot, commit and stream sections, or after the hold-memory trials alone, measured
equal; only the full sequence showed the gap, and a CPU profile of its calls section put the difference in the
remote call path (`Hold.call` with the attempt's call inlined, about 6.7 µs per call). The cause was `Attempt.call`
delegating the invocation to a helper method shared with the older-version path; one body for every version, and
no `async` (a local call allocated about 250 B more as an async function), fixed it. After: small call 0.063 →
0.065 / 0.058 → 0.058 ms, append 0.156 → 0.157, changed field 0.164 → 0.163, removal 0.119 → 0.120 ms, hold to live
(1,000 items) 1.037 → 1.023 ms. `calls.ts` on CPU 6: local call 2.89-2.92 → 2.77-2.85 µs (6,894 → 6,660 B), watched
derive commit 10.44-10.58 → 10.65-10.81 µs (15,309 → 14,969 B), activation churn 54.8-55.1 → 54.6-54.7 µs (41,560 →
41,592 B); retained per live object with one dependency 8,700 → 8,777 B. Reload benchmark: swap 50 / 1,000 objects
1.84 / 33.7 ms, restart 1.31 / 22.3 ms until the reload resolves (2.18 / 41.0 ms all live); heap after 20 reloads
323 / 200 / 104 / 70 KiB.

**Fix round 3: the commit-to-frame gap is V8's young generation, not frame work.** Astra (CPU 22, five pairs) measured
binary append commit-to-frame 132 → 161 µs, changed field 148 → 168, removal 112 → 121 on the stock `links.ts`.
- *Path length.* The HEAD copy `/home/badlogic/pi-hb` measured append 0.155 ms; Astra's `/tmp/s7b-hd-astra`, with
  identical sources, 0.129 ms. A copy of the same tree at a path of Astra's length (17 characters) measured 0.130 ms,
  at a longer one 0.155 ms: on the same code the result depends on the checkout path alone. Compare copies at paths of
  equal length.
- *Stock numbers, equal paths* (`/tmp/s7b-hd-astra` vs a fresh build copy `/tmp/s7b-xx-astra`, CPU 22, three
  alternating runs, means): append 0.128-0.129 → 0.155-0.156 ms binary, 0.106-0.107 → 0.116-0.117 text; changed field
  0.144-0.145 → 0.161-0.162 binary, 0.097-0.098 → 0.107-0.110 text; small call 0.061-0.063 → 0.065-0.066 binary,
  0.058-0.059 → 0.058-0.059 text.
- *Same work.* Heap allocated per commit is equal (191.9 vs 191.4 KB including the codec rows); so are the telemetry
  records per commit (5.012, the same names: two validations, two link checks, one encode).
- *The difference is scavenges.* In the timed append loop HEAD ran 5 scavenges costing 3.6 ms in total, the build 3
  costing 21 ms (changed field: 2 for 2.7 ms vs 1 for 10.9 ms). At the loop's start the young generation was 33.5 MB
  in HEAD and 67 MB in the build (134 MB by the changed-field loop): V8 grows it from the bytes surviving its
  collections, and the build crossed that threshold a few scavenges earlier. Over the whole run the GC work is equal
  (scavenge time 1,620 vs 1,605 ms, survived bytes 471 vs 480 MB, 285 vs 284 scavenges); where the expensive
  scavenges fall relative to the timed loops differs. Tracing the GC (`--trace-gc-nvp`) moves HEAD into the build's
  pattern by itself.
- *With the young generation pinned* the two are equal: means 0.139/0.139 ms (append), 0.145/0.144 (changed field),
  0.116/0.115 (removal), 0.065/0.064 (small call), HEAD/build; per-commit medians and p90s too (three runs, warmed
  script): append 0.085-0.086 / 0.085-0.086 ms median, 0.101 / 0.101-0.103 p90; changed field 0.073 / 0.072-0.073,
  0.083-0.084 / 0.083; removal 0.060-0.061 / 0.060-0.061, 0.073 / 0.072-0.073 (binary; text alike, within 1 µs).
- *The extra live heap is code.* Build minus HEAD after a full collection: +249 KB right after loading the modules
  (old space +229 KB, before any object), +290 KB after a snapshot section, +296 KB after 1,000 appends, +281 KB after
  1,000 edits, +345 KB after 70 hold trials (old space +259 KB, the rest bytecode and code as more paths compile). It
  does not grow with commits or holds beyond the retained-per-hold and per-object figures above.

So `links.ts` changed: each commit section runs 1,000 untimed commits first (`WARM_UP_COMMITS`; the removal section
starts with 1,000 more notes for them), and reports commit-to-frame as mean, median and p90 of the 1,000 timed commits.
The warm-up stays because the timed loop then runs nearer the young generation's steady size: the warmed medians
match the pinned ones (append 0.082 vs 0.085 ms, changed field 0.072 vs 0.073, removal 0.060 vs 0.060), and HEAD and
build agree in five of six sections, against two of six without it (run-to-run spread is about 1 µs either way). The
mean still carries the scavenges that fall in the loop. After the change, equal paths, CPU 22, three alternating runs,
HEAD → build (mean; median; p90, ms):

| Section | binary | text |
| --- | --- | --- |
| append | 0.106-0.108 → 0.142-0.144; 0.081-0.083 → 0.090-0.091; 0.093-0.096 → 0.125-0.127 | 0.095-0.119 → 0.121-0.125; 0.078-0.080 → 0.080-0.082; 0.090 → 0.094-0.095 |
| changed field | 0.084-0.087 → 0.098-0.099; 0.071-0.075 → 0.072-0.073; 0.081-0.084 → 0.081-0.082 | 0.086-0.090 → 0.099-0.101; 0.067-0.071 → 0.070-0.071; 0.079-0.082 → 0.082-0.084 |
| removal | 0.103-0.104 → 0.107-0.109; 0.060-0.061 → 0.060-0.061; 0.071-0.073 → 0.072-0.073 | 0.100-0.102 → 0.077-0.103; 0.058-0.060 → 0.059; 0.067-0.069 → 0.067-0.070 |
| small call | 0.052-0.058 → 0.053-0.054 | 0.054-0.065 → 0.059-0.069 |

The binary append differs unpinned (median +11%, p90 +31%) and is equal pinned: the young generation's size in that
section, not per-append work. To compare commit-to-frame across two copies, run both at paths of equal length, pinned
to one CPU, alternating, with the young generation pinned:

    taskset -c 22 node --min-semi-space-size=16 --max-semi-space-size=16 --conditions=source --expose-gc test/bench/links.ts

Fix round 3 hot paths, `/tmp/s7b-hd-astra` → a build copy at a path of equal length, CPU 22, three alternating runs
(`calls.ts`): local call 3.69-3.71 → 3.56-3.63 µs (6,894 → 6,660 B), watched derive commit 17.39-17.50 → 17.41-17.53
µs (15,310 → 14,967 B), activation churn 104.2-104.8 → 107.6-108.3 µs (+3%; 41,526 → 41,426 B); retained per live
object with one dependency 8,700 → 8,585 B (one table per version replaced the current version's separate member
map). Reload benchmark, same CPU: swap 50 / 1,000 objects 2.88 / 51.9 ms, restart 2.49 / 35.7 ms until the reload
resolves (3.22 / 65.7 ms all live); heap after 20 reloads 345 / 188 / 119 / 85 KiB.

Sol's independent runs (CPU 24, five pairs of the stock `links.ts`) show the same commit-to-frame gap (binary append
135 → 162 µs, changed field 145 → 168, text 109 → 119 and 100 → 108): the young-generation effect above. Sol's
isolated round trips (`sol-isolated-links.ts`, nine bursts each, no telemetry) measured a binary call at 44.83 → 47.20
µs (+5.3%) on the round-2 code. On this round's code, `/tmp/s7b-hd-astra` → a build copy at a path of equal length,
CPU 24, five alternating pairs, medians: binary call 47.23 → 45.74 µs (-3.2%; HEAD's samples are bimodal, 44.3 or
46.9-47.9), binary commit 92.68 → 93.28 (+0.6%), text call 39.02 → 39.76 (+1.9%), text commit 82.86 → 85.28 (+2.9%);
with the young generation pinned: binary call 45.45 → 43.85 (-3.5%), binary commit 92.73 → 93.06, text call 39.97 →
39.65, text commit 83.65 → 85.46 (+2.2%).

**Rework: references are the only indirection** (decision of the same name). `/tmp/s7b-hd-astra` (HEAD) → a build
copy at a path of equal length, CPU 22, three alternating runs. `calls.ts`: local call 3.72-4.03 → 3.62-3.77 µs
(6,894 → 6,660 B); watched derive commit 17.46-17.92 → 17.53-18.40 µs (15,310 → 14,900 B); activation churn
104.7-107.9 → 114.7-118.3 µs (+9.6%, accepted by the owner, 2026-10-29; 41,507-41,526 → 41,473-41,501 B). The churn's object derives over its dependency's
member: that derive now attaches through its own reference's member (one `ReferenceSource` made, bound and ended per
cycle) where HEAD shared the provider's one member source; the allocation is HEAD's, the time is the new node's (a
copy of round 6, before the rework, measured 55.2 µs against HEAD's 53.5-54.6 µs and the rework's 58.4 µs on CPU 6).
Retained per live object with one dependency (an ad-hoc probe, 2,000 objects, median of five): 6,924 → 6,738 B; a
first cut made a source for every member at the binding and allocated four sets per source (8,627 B): sources are made
on first use or when a reference that had values detaches, and a source's watch, subscriber and pass-through sets are
made by their first user. `links.ts` (warmed, mean / median / p90 in ms), binary: append 0.107-0.113 / 0.082-0.083 /
0.095-0.097 → 0.141-0.142 / 0.089-0.090 / 0.123-0.124 (the young-generation effect above), changed field 0.084-0.086 /
0.071-0.072 / 0.081-0.082 → 0.098-0.099 / 0.072-0.073 / 0.081-0.082, removal 0.102-0.108 / 0.060 / 0.071-0.073 →
0.107-0.109 / 0.060-0.061 / 0.072; with the young generation pinned, append 0.140-0.143 / 0.086 / 0.100-0.102 →
0.143-0.147 / 0.085-0.087 / 0.101-0.103, changed field 0.091-0.092 / 0.072-0.073 / 0.082-0.084 → 0.091-0.092 /
0.073-0.074 / 0.082-0.084, removal 0.108-0.111 / 0.061-0.062 / 0.072-0.075 → 0.108-0.110 / 0.060-0.062 / 0.072-0.076;
text alike within 3 µs. Small call 0.058-0.060 → 0.053-0.056 ms. Retained per hold (both ends): 175.4-176.0 →
176.4-177.0 KiB with one hold, 175.8 → 176.4 KiB with ten.

The 1 MiB call row (final review): one burst of 50 calls read 0.389 → 1.088 ms (binary, young generation pinned) in
one review run. Not per-call work: a probe with the row's setup and a collected heap before each of 20 bursts of 50
(CPU 22, three alternating pairs) measured, per call without the collector's pauses, 0.27-0.31 → 0.30-0.31 ms binary
and 0.31-0.36 → 0.33-0.36 ms text, heap 23,025 → 22,707 B binary and 23,964 → 23,650 B text. A burst's time is about
0.3 ms per call plus 0.2-0.27 ms per call when a full collection falls in it (the arguments fill memory outside the
heap); one burst of 50 sees one or none, in either tree. `links.ts` now collects the heap before each of 20 bursts and
reports the median and p90; three alternating pairs of the new row, stock, binary median / p90 0.386-0.455 /
0.409-0.473 → 0.279-0.357 / 0.306-0.394, text 0.344-0.395 / 0.510-0.566 → 0.363-0.500 / 0.522-0.621; pinned,
binary 0.689-0.910 / 0.738-1.050 → 0.695-0.882 / 0.829-0.992, text 0.415-0.896 / 0.958-1.049 → 0.534-0.864 /
1.042-1.175. The row still moves by run with the collector's phase; compare it across several runs, not one.
The small call, measured apart (ten bursts of 1,000 after 3,000 warm-up calls, three alternating pairs): stock, binary
29.5-30.6 → 27.6-27.9 µs and text 25.1-25.9 → 27.5-28.3 µs; with the young generation pinned, binary 29.7-30.7 →
30.3-30.7 µs and text 23.6-23.7 → 23.9-24.1 µs. The stock text gap is the young generation's sizing, as for commit to
frame above (pinned, the two match); the snapshot before the final review's fixes measures the same.

## Simplification audit (2026-10-30)

HEAD `4b535d57e` → the audit build (A1, A2, A5, A9-A12), copies at paths of equal length, CPU 6, alternating.
`calls.ts`, three runs: local call 2.70-2.73 → 2.69-2.73 µs (6,660 B both), watched derive commit 10.41-10.75 →
10.42-10.74 µs (14,899 B both), activation churn 59.0-60.9 → 59.1-61.4 µs (41,473-41,482 → 41,478 B). Retained per live
object with one dependency (10,000 kept) 6,745-6,754 → 6,745-6,752 B; a first cut of the declaration-ordered
dependency list (A11) kept it on live attempts, +225 B, and is now let go after the dependency check. `links.ts` with
the young generation pinned: commit to frame, hold to live and retained per hold equal within run spread (176.4 →
176.2-176.6 KiB per hold).

**Text-codec calls in isolation** (Sol's probe: a remote object over one memory link, 5,000 warm-up calls, ten bursts
of 1,000 small calls, then 200 warm-up and 30 bursts of 10 calls with a 1 MiB argument; binary first, then text; the
heap collected before each burst and the collections in it recorded: none in any burst), seven alternating pairs,
median of the pairs' medians:

| Case | stock | young generation pinned |
| --- | --- | --- |
| binary small | 26.53 → 26.37 µs | 25.72 → 25.90 µs |
| text small | 19.31 → 20.95 µs (+8.5%) | 19.11 → 19.93 µs (+4.3%) |
| binary 1 MiB | 985 → 993 µs | 539 → 412 µs (bimodal: 187-607 µs per run) |
| text 1 MiB | 958 → 963 µs | 273 → 284 µs (221-352 µs per run) |

Heap per call is the same (text small 15,171 → 15,160-15,202 B). The text small gap is not per-call work: the codec
alone (encode, decode and the message check of a call and a result message, 20,000 per burst) measures the same in both
trees (text call 1.55 µs and 52 B, result 1.52 µs and 171 B), deoptimizations and inlining decisions are the same, and
the gap follows the shape of the text decoder's `fromFields`, not what runs: the build with HEAD's `text.ts` matches HEAD
(19.0-19.2 µs), the one change in it that matters is the never-executed `T` (retry) case, and writing that case with an
object spread again (`...(f.length >= 2 ? { hops } : …)`) restores HEAD's 19.1 µs while other edits of the same size do
not. With text measured first the gap is 22.4-22.5 → 23.0-23.3 µs (+2-3%). V8 code generation, recorded as noise.

## Slice 7c: plugins (2026-10-30)

**The plugins component** (`test/bench/plugins.ts`, new): 20 plugins, one worker facet each (a store object over a
document, a derive, a method, a helper module and a copied contract; 80.9 KiB of scripts in all), Node 24.4.1. Medians
of seven runs; three runs pinned to CPU 8, one unpinned:

| Measurement | CPU 8 | unpinned (32 CPUs) |
| --- | --- | --- |
| cold build of the 20 worker facets (one esbuild build each, all at once) | 240.1-240.7 ms | 26.4 ms |
| rebuild of one facet after an edit | 13.1-13.3 ms | 11.0 ms |
| evaluation of one facet (`vm.Script`, its source map registered) | 0.16-0.27 ms | 0.09 ms |
| reload of one plugin on a host (evaluation and `host.reload`, a pure swap) | 0.44-0.45 ms | 0.44 ms |
| heap after 100 reloads of one plugin, against after a warm-up | +230-235 KiB | +229 KiB |

The heap does not grow per reload: 2,000, 4,000 and 8,000 reloads leave +897, +1,186 and +1,432 KiB (sublinear); the
same evaluations through plain `vm.Script` with V8's compilation cache off leave +420 KiB at 8,000 against +465 KiB
through `evaluateFacet` (V8's own per-script bookkeeping), and the kernel's reloads alone wander between +200 and
+600 KiB at any count. Old facets and their closures are collected (the GC test: 200 reloads, every facet but the last
two collected, the heap within 2 MiB of the warm-up).

Fix round 1 (inline source maps without `sourcesContent`: positions only), CPU 8: the 20 scripts take 53.4 KiB (80.9
KiB before); cold build 241.1 ms, rebuild 13.0 ms, evaluation 0.14 ms per facet, a reload 0.39 ms, heap after 100
reloads +238 KiB.

**Kernel hot paths** (per plugin at load and reload changes only staging), HEAD `18a155e2f` → build at paths of equal
length, CPU 6, three alternating runs. `calls.ts`: local call 2.69-2.71 → 2.71-2.75 µs (6,660 B both), watched
derive commit 10.34-10.36 → 10.43-10.49 µs (14,899 → 14,901 B), activation churn 58.93-59.58 → 59.44-59.73 µs
(41,452-41,470 → 41,470 B). `links.ts` binary commit to frame (median / p90): append 0.035-0.036 / 0.058-0.059 →
0.034-0.036 / 0.058-0.060 ms, changed field 0.027-0.028 / 0.031-0.033 → 0.027-0.028 / 0.031-0.033 ms, removal 0.022 /
0.026-0.028 → 0.022 / 0.026-0.027 ms; with the young generation pinned alike within 2 µs; text alike; small call
0.026-0.030 → 0.028-0.033 ms (pinned 0.030-0.035 → 0.030-0.032 ms); retained per hold equal (one binary hold 176.2 →
170.1 KiB). `reload.ts`: swap of 50 / 1,000 objects 1.44-1.73 / 30.83-32.71 → 1.52-1.53 / 30.55-33.25 ms, restart
1.01-1.05 / 15.54-16.87 → 0.95-0.99 / 15.90-16.02 ms until the reload resolves.

## Slice 10: HTTP and workers (2026-10-31)

`test/bench/http.ts` and `test/bench/workers.ts`, Node 24.4.1, CPU 6 (the forked workers inherit the pin).

| Measurement | Result |
| --- | --- |
| keep-alive round trip, a JSON body: plain Node handler / a route (same process as the client) | build: 42.0-42.5 / 46.4-47.0 µs: +4.2-4.9 µs (9.9-11.7%); fix round 1: 42.5-42.9 / 62.8-64.4 µs: +20.3-21.5 µs |
| the same after 30,000 warm-up requests (fix round 1) | 30.9-31.3 / 43.4-44.0 µs: +12.1-12.9 µs; with an authenticator reading `request.headers`: +15.9 µs |
| the same, server and client in two processes (CPU 6 and 8; build) | 36.4-37.0 / 41.7-42.4 µs: +5 µs |
| 100 MiB file: `pipeline` of a read stream / `fileResponse` | build (64 KiB reads): 602-618 / 487-565 MiB/s; fix round 1 (256 KiB, pulled): 477-751 / 560-611 MiB/s |
| a worker's cold start with one shipped script: fork to `started` / to `ready` (median of 7) | 531-532 / 538-539 ms |
| the server's heap per idle worker (20 workers, one reference each) | 49.5 KiB |

A request's overhead was 16 µs at first: `host.root` cost about 7 µs of it per request (a linked abort signal, a
`Promise.race` and an `awaitWithContext` per scope). Root scopes now take the caller's signal with one listener and
settle one promise (`root.ts`; behaviour and tests unchanged): 4.2-4.9 µs, about the bar of 10% of a round trip. The
rest is the request's scope (its abort controller, `CallContext`), admission and the response's header merge. The cold
start is mostly Node's startup stripping the types of the source tree it imports; the start timer (60 s) is far from
it.

**Fix round 1** (the `fetch` core, the security baseline, Chord's listener as a native object). A route's overhead in
the standard run grew from +4.5 µs to +20-21 µs (+41 µs before the Node fast path: the listener reads Node's parsed
headers and makes a Web `Request` only when something reads `request.headers` or the body or a relay verifies; whole
bodies are written as strings, in one write with the head). Warmed, +12-13 µs; a CPU profile of the warmed route path
(per request, `test/bench/http.ts`'s route): the listener's request function 13.6 µs inclusive against the plain
handler's 8.9 µs, of which writing the answer 8.3 µs (the plain handler's `writeHead` and `end`: 9.1 µs); `serve` 4.2
µs (the root scope 2.1, the URL parse 0.9, default headers 0.6, admission and routing 1.1, the answer 0.7); the root
scope's seal in a later microtask 0.9 µs. The baseline's extra headers cost 0.4 µs (a plain handler sending them).
The rest, about 5 µs, sits in no function of the component: Node's tick and microtask machinery (33 µs inclusive
against 18 µs for the plain handler). Opus's two trims are in (`lookup` decodes only segments with `%`; one abort
controller per request: the Node side's own is gone). Kernel rows, HEAD `bc9a20f84` → fix round 1, CPU 6, alternating:
binary 1 MiB call median 0.182-0.220 → 0.196 ms; reconnect of 1 / 100 references 1.02-1.10 / 79.1-80.3 → 1.04-1.05 /
81.3-81.5 ms; watched `writable.set` 0.836-0.868 → 0.861-0.863 µs; watched derive commit 10.42-10.58 → 10.36-10.60 µs;
activation churn 58.9-60.5 → 59.1-60.8 µs.

**Kernel hot paths** (routes without a timer, `RouteHandle`, `Path` events, root scopes), HEAD `bc9a20f84` → build at
paths of equal length, CPU 6, alternating runs. `calls.ts`: local call 2.70-2.83 → 2.70-2.83 µs (6,660 B both),
watched derive commit 10.36-10.60 → 10.34-10.79 µs, activation churn 59.43-61.30 → 59.48-60.72 µs. `links.ts`: commit
to frame and encode/decode alike; reconnect of 1 / 100 references 0.94-1.15 / 80.8-84.0 → 0.94-1.15 / 80.6-86.5 ms;
1,000 parked calls 24.4-25.2 → 24.3-24.6 ms. `reload.ts`: swap of 50 / 1,000 objects 1.44-1.55 / 30.78-31.42 →
1.32-1.56 / 31.20-31.83 ms, restart 0.96-0.98 / 15.75-16.34 → 0.95-1.10 / 15.91-15.94 ms until the reload resolves.
`registries.ts` alike (one of 100 contributions set 1.47-2.45 → 1.48-3.41 µs, run to run).

## Slice 12: the plugin model (2026-11-01)

**The build's checks** (`test/bench/plugins.ts`, the 7c set: 20 plugins, one worker facet each, a copied contract
by relative path), Node 24.4.1, CPU 8, medians of seven runs, three alternating runs. HEAD `ebce9debd` (its bench
importing the contract by plugin name, which HEAD resolves) → this build: cold build of the 20 facets 257.6-257.8 →
257.2-258.8 ms, rebuild of one facet 13.2-13.5 → 13.3-13.9 ms. With the app's API set and the kinds named (every
import checked by version and kind, every resolved file by its kind segment; the plugins importing `@bench/app/v1`):
257.4-258.8 ms cold, 12.9-14.3 ms rebuild, against 258.2-259.7 ms without. The checks cost nothing measurable; no hot
path changed (the kernel gains two accessors read only by `testPlugin`).

Fix round 1: the bench itself now builds with the app's API and the kinds (its plugins import `@bench/app/v1`; Opus
L5), and every package file's real path is checked against the plugin's `node_modules`. CPU 8, three runs: cold
build 261.1-270.2 ms, rebuild 13.6-14.4 ms (the first two runs as before, the third with a slower cold build on a busy
machine).

## Live queries (2026-11-03)

`test/bench/live-query.ts`, Node 24.4.1, CPU 10, a SQLite `:memory:` store, medians and p95 of seven bursts of 2,000
commits, three runs (equal to 0.5 µs). Each commit appends one row of a chat table (an int key, a short author, an
80-character text, a number) through a method call; the live query is the newest 100 rows, so every commit shifts the
window by one row.

| One-row commit through a call | Median | p95 |
| --- | --- | --- |
| no live query | 8.5-8.7 µs | 10.3-10.6 µs |
| a live query of 100 rows, unwatched | 66.9-67.3 µs | 71.5-72.0 µs |
| a live query of 100 rows, watched (one insert and one removal published) | 86.3-86.5 µs | 94.4-95.1 µs |
| a commit of another table beside the watched query | 7.4-7.5 µs | 7.9-8.0 µs |

A touching commit costs about 58 µs more for the run (the `SELECT` of 100 rows in the step, most of it node:sqlite
building the row objects; rows whose stored columns did not change are not decoded again but reused) and about 19 µs
more for the diff when watched. A commit of another table costs nothing extra (one map lookup per written table).
The diff depends on the reuse: with every row decoded anew, `diffRevisions` compared 100 fresh rows against the
previous 100 by content and the watched commit took 885 µs; with unchanged rows the same objects it compares them by
identity. "There may be dragons": at 100 rows a table written more than a few thousand times a second spends most of
its time in the query.

## Slice 9: telemetry (2026-11-04)

`test/bench/telemetry.ts`, Node 24.4.1, CPU 10, medians of nine bursts after a warm-up, three runs each; heap
allocated per operation includes what the collections during a burst freed. "Before" is the same script (`--noop`,
its imports pointed at a checkout of the commit before slice 9) run alternately with this one.

A call over a memory link (a client host holding a remote counter on a server host; `bump` returns at once, `add`
commits one document change):

| Call | Before slice 9 | NOOP adapter | In-memory adapter on both hosts |
| --- | --- | --- | --- |
| over a link | 10.46-10.64 µs, 13,083 B | 10.24-10.30 µs, 12,766 B | 31.3 µs, 28,886 B |
| that commits | 32.91-34.06 µs, 28,898 B | 31.44-31.61 µs, 28,598 B | 64.6 µs, 53,902 B |

With the NOOP adapter the span code is within noise (the target): every span site is one identity check of its parent
against the NOOP context's span starter, and nothing else runs (no span, no attribute object, no carrier). A call
allocates 317 B less than before slice 9 (300 B less for one that commits), from the review's three code shapes (fix
round): the call message takes its optional `trace` as a plain key (a key holding `undefined`, which both codecs and the
schema treat as absent) instead of a conditional spread, `ChordObject.call`'s optional `parent` has no default
expression (an async function with a non-simple parameter list allocated 48 B more), and `ProviderSide.#run` is a
`.then` chain instead of an `async` function (its frame, about 85 B, held the extra argument). The first build's 206 B
more per call were these shapes, not the `trace` field. Recording costs what the adapter does: the in-memory one keeps
every span and measurement (each call records `chord.call`, `chord.method`, the commit's event, the host metrics,
`chord.link.bytes` per message and, since the fix round, the links' cost counters on the host's adapter), about 21 µs
and 16 KB per call here.

Container width (R24, design §12): one item of a flat array changed per commit (a new text each time), alone and
under a watched `mapShared` derive of the array (one mapper run per change: only the changed item is mapped again;
the derive still visits every element once by identity and `diffRevisions` compares the arrays):

| Width | One item changed | Under a watched `mapShared` derive |
| --- | --- | --- |
| 1,000 | 43.7-45.8 µs, 27.8 KB | 89.0-97.5 µs, 40.8 KB |
| 10,000 | 84.5-88.7 µs, 131.7 KB | 299.8-310.0 µs, 262.8 KB |
| 100,000 | 552.5-670.1 µs, 819.7 KB | 3,711-4,197 µs, 1,624.8 KB |

A change costs O(width): the array's slots are copied (about 8 bytes per element) and a derive over it walks them. The
documented limit: up to about 10,000 elements a list in one document stays below 0.3 ms per change with a derive; past
that, keyed documents or a bounded window (design §12) keep commits O(change).

## Events (2026-11-11)

`test/bench/events.ts` (decision "Events: fire-and-forget members"), Node 24.4.1, CPU 32, medians of seven bursts of
2,000 steps after a warm-up, two runs (equal within 0.5 µs). A step is one emit of a paddle sample (`{ peer, t, y }`) on
the server, its event flush, and every holder's listener called; each holder is a client host over its own memory
link (binary codec). The time includes the turn the step waits for (`setImmediate`: about 2 µs, the 0-holder row) and
everything the holders do (decode, parse, listener, their event ack). Heap is allocated per step, including what the
collections during a burst freed. Encodes are the emitting host's `chord.events.encodes` per emit.

| Holders | Count | Per emit, delivered | Heap per emit | Encodes per emit |
| --- | --- | --- | --- | --- |
| current version | 0 | 2.4 µs | 0.5 KB | 0 |
| current version | 1 | 13.0-13.1 µs | 7.0-7.3 KB | 1 |
| current version | 10 | 63.7 µs | 15.5-16.6 KB | 1 |
| current version | 70 | 397.5-398.5 µs | 90.2-90.7 KB | 1 |
| an older version (one mapping per emit) | 10 | 80.7-82.0 µs | 17.3 KB | 1 |
| through a relay (the object on a worker, the server relaying) | 10 | 132.0-132.3 µs | 39.3-39.5 KB | 0 at the relay |

One event message of one sample is 67 B (kind byte, count, hold, member, `at` as varints, the value's 56 B of JSON).
The value is encoded once per representation whatever the number of holds and links (the older version's row: its
mapped value, encoded once for its ten holds; the current version had no holder there), a relay encodes nothing and
parses nothing. Per holder about 5.6 µs: one `event` envelope written per link, its decode, the parse of the value at
the consumer, the listener, and one event ack back (each emit is its own turn here, so every message is acknowledged
alone; emits in one turn share one message and one ack). No walk, copy or validation per emit (the cost guards in
`test/remote/provider.test.ts`, "events at the provider"). With the NOOP adapter an emit's metrics are one empty call
each: the same bench with the provider host on the NOOP adapter (no telemetry) after the review fixes, three runs:

| Holders, NOOP adapter | Per emit, delivered |
| --- | --- |
| 0 | 2.0-2.1 µs |
| 1 | 10.7-11.8 µs |
| 10 | 64.9-75.2 µs |

The 1-holder row is about 2 µs under the in-memory adapter's (13.0-14.1 µs in the same runs): that is the in-memory
adapter recording its counters. The 10-holder rows run last, after every earlier row's hosts, and vary with the
collections of that heap (the in-memory row 61.6-64.2 µs in the same runs); their heap columns are collection noise and
not reported.

**Contracts without events** (review fix, 2026-11-11): `test/bench/state-binding.ts`, a contract with one state member
and no event members, bursts of 5,000 steps after a warm-up, medians of seven bursts, over untrusted memory links,
run with `--max-semi-space-size=256` (so no young collection falls in a burst), three runs each, measured at the commit before events (`8a88d13ba`, a temporary worktree
with the same bench file) and after the review fixes:

| Step | Before events | After the fixes |
| --- | --- | --- |
| same host: get and release | 11.96-12.45 µs, 5,286-5,291 B | 11.77-11.93 µs, 5,310-5,316 B |
| over a link: get and release | 36.98-38.83 µs, 5,330-5,336 B | 37.11-37.26 µs, 5,429-5,468 B |
| over a link: rebound (`loading`, then `bound`) | 12.98-13.28 µs, 11,297-11,337 B | 12.30-12.83 µs, 11,338-11,411 B |

Time is unchanged. What remains is about 25 B per same-host binding and about 100-130 B per bind over a link (85 B
with trusted links): the fields events and call windows added to objects every binding makes anyway (a reference's
event record slot, a hold's taps slot, a remote binding's event nodes slot, per-message fields of the link's sides),
not attributed further. Nothing event-specific is allocated: no event record, node, tap or names list per binding (`test/host/events.test.ts`, "a contract without event members costs no event bookkeeping per
binding, here or over a link").

## Shared holds (2026-11-13)

`test/bench/shared-holds.ts` (decision "References share one wire hold"), Node 24.4.1, CPU 32, medians of seven bursts
of 2,000 steps after a warm-up, a server and a client host over a memory link (binary codec), two runs each, measured
on the build and on the commit before it (`275dde410`, a temporary worktree with the same bench file). Time and heap
per step include everything both hosts do (the getter's wait, the hold's `bound` and its `ack`). Heap is the observed
heap growth per step (`heapUsed` after a burst minus before it, divided by its steps), not allocated bytes: a collection
may run inside a burst and free part of what the burst allocated. Bytes are what the server sends per step.

| Step (time, heap growth, server's bytes) | Before | After |
| --- | --- | --- |
| first reference over a link: get and release (its own hold) | 101.3-104.2 µs, 17.4 KB, 10 B | 108.1-110.3 µs, 15.4-15.9 KB, 10 B |
| a reference joining a held object: get and release | 46.6-47.5 µs, 11.2 KB, 10 B | 13.2-13.3 µs, 14.4 KB, 0 B |
| a commit (with its call) seen by ten references of one object | 56.4-56.6 µs, 25.1 KB, 178 B, 10 encodes | 34.3-35.6 µs, 17.2-18.4 KB, 23 B, 1 encode |
| heap retained per reference held (1,000 references to one object) | 7,077-7,080 B | 1,384-1,458 B |

A joining reference sends nothing and waits for no round trip: about a quarter of a new hold's time, no bytes, and a
fifth of the memory per held reference (no replica, decoder or hold record of its own; what remains is its binding,
reference object and member records). A commit to ten references is one hold entry and one encode in its `state`
message instead of ten (one message either way: a commit touching several holds on one link travels as one). A first reference pays the sharing key and its table entry: about 5 µs more (the key, its parts escaped and
joined, measured at about 1.2 µs per key in the profile; the rest in the binding path, not attributed further). The
release of a non-final reference makes no `released` error unless it has calls to cancel (an error with its stack is
the largest single cost of a release). `test/bench/state-binding.ts`'s "over a link: get and release" keeps one
reference alive, so it now measures a join.

## Slice 14: named queries, the skip test and the probe, lists (2026-11-15)

`test/bench/slice-14.ts`, Node 24.4.1 on the development server (slayer), a SQLite `:memory:` store, `slice-14.md`
§9's data (10,000 session rows: a club of 3,000 in ten teams of 300 and one of 20, a family of 3,000, 4,000 archived
elsewhere) and its mix of open reads: 10 family members, 10 club members in two teams each, a guest with 2 shares, a
member of the team of 20, 20 workers (194 reads: 152 lists with their first page loaded, 21 team counts, 20 workers'
reads of one row, and the rest). Lists over several sources are not built, so each source of such a list is a list
of its own here. The script exits 1 when a budget is missed.

```
slice 14, §9: per run (one read of a page of 50 rows through `page`, Chord's decoding and mapping included)
  ok   a family member's list, the rule's source (dense): 0.086 ms (budget 2)
  ok   the team page, T = 300, ordered by the sessions' last touch: 0.393 ms (budget 2)
  ok   a club member's list, the teams' source (two teams, 600 rows): 0.666 ms (budget 2)
  ok   a club member's list, the source of what they created: 0.120 ms (budget 2)
  ok   sparse: a guest with 2 shares among 3,000: 0.050 ms (budget 0.2)
  ok   sparse: a member of one team of 20 in a club of 3,000: 0.112 ms (budget 0.2)
  ok   a sidebar's active list, a club member: 0.214 ms (budget 2)
  ok   a sidebar's recent list, a club member: 0.224 ms (budget 2)
  ok   a sidebar's active list, the guest: 0.104 ms (budget 2)

slice 14, §9: a touch of a club session at the mix
  194 reads open; a touch with no read open takes 0.044 ms
  ok   runs a touch causes: 9 (expected 9)
  ok   keyed probes a touch causes: 101 (expected 101)
  ok   reads a touch skips: 185 (expected 185)
  ok   an ordinary commit, every re-run included: 3.496 ms (budget 5)
  a touch of a session nobody shows: 0 runs and 109 probes per touch
  ok   a probe: 0.004 ms (budget 0.02)
  ok   runs a touch of a session nobody shows causes: 0 (expected 0)
  reported: an archive of a club session: 21 runs, 32 probes, 6.256 ms

slice 14, §9: reported without a budget: the same touch at ten times the mix
  1940 reads open: 81 runs, 1010 probes, 31.155 ms

slice 14, §9: a session's 5,000 subagents (a list by last touch, 20 pages loaded)
  ok   the first page of 50 of 5,000 (the object's activation included): 0.641 ms (budget 2)
  ok   rows loaded by 20 pages: 1000 (expected 1000)
  ok   runs a message causes (the page the child left, the first page): 2 (expected 2)
  ok   a message: one child to the top, 20 pages loaded: 0.630 ms (budget 5)
  after 10,000 touches: 1000 rows loaded in 26 pages
  ok   pages for the loaded rows after 10,000 touches: 26.000 pages (budget 41)

all of §9's numbers for the built parts are met
```

- **Per run** (through `page`, which also compiles the plan each time; a live read compiles once): every kind of
  read is inside its budget. The slowest are the reads driven from a team's rows and ordered by the sessions' last
  touch: they read and sort all the driver's rows (300 rows 0.40 ms, 600 rows 0.68 ms).
- **A touch** (`update(S, { lastTouch, state })` of a club session in one team): 9 runs and 101 keyed probes for
  194 open reads, 3.5 ms, inside the 5 ms budget. About 3 ms of it are the nine runs (two team pages, two club
  lists' team sources, four sidebar lists, the session's worker); the 101 probes take about 0.4 ms (4 µs each:
  about 2 µs in SQLite, the rest binding and the call). With the statement texts rendered on every call, and plain
  live queries in place of lists, the same touch took 5.07 ms and missed the budget; caching the texts per plan
  brought it to 4.4 ms, a list's bounded first page to 3.6 ms.
- **Without the skip test** every read over the session table would run: about 150 runs, estimated at 14 ms from
  the per-run numbers.
- **Ten times the mix** (1,940 reads, no budget): 81 runs, 1,010 probes, 31 ms. The step is linear in the open reads
  the assigned columns cannot rule out; a host with thousands of open lists over one hot table is where "maintain a
  page from the written rows" (carry-over) or more hosts come in.
- **An archive** of a club session assigns a condition column of the team counts: all 21 run, 6 ms (reported).
- **A session's 5,000 subagents:** the first page, the list object's activation included, 0.64 ms; a message to a
  child in the middle of 20 loaded pages runs two pages (the one it left, the first) in 0.6 ms (one compiled plan
  per list since code review round 1; 0.9 ms with a plan per page); after 10,000 such
  touches the 1,000 loaded rows are in 26 pages (at most 2 × rows / page size, by the merge rule).

## Slice 15: grantable members, the commit index, lazy named queries (2026-11-25)

Before: the existing benches at the start of the build, on main (`b882d08f3`), before slice 15's code; the two new
benches on `286d58e71` (before the commit index and lazy queries) from a temporary worktree. After: `ba0e18c89`. Same
machine (slayer, 32 cores, Node 26.11.1), each bench run by hand from `packages/chord` as its header says.

**New: the commit index** (`test/bench/commit-index.ts`; slice 15 §3). Reads tested = skips + runs.

| Case | before | after |
| --- | --- | --- |
| one write to one session's row, 10,000 open reads of other sessions | 10,000 tested (9,999 skips, 1 run), 11.65 ms | 1 tested (1 run), 0.14 ms |
| an import of 3,549 rows into one session, 4,020 open reads | 4,020 tested, 32,160 probes, 4,020 runs, 103 ms | 1 tested, 8 probes, 1 run, 10.3 ms |

The import's before: every read probed eight of the rows (none of its session) and then ran, as the probe limit
demanded; after, only the session's read is a candidate (its probe limit counts its own candidate rows).

**New: a reference's heap** (`test/bench/reference-heap.ts`; slice 15 §5), per reference to a store of 23 named
queries, 2,000 references to one object: none read 6.35 KiB before, 1.30 KiB after; one read 6.26 KiB before, 1.31
KiB after.

**slice-14** (the screens' mix, `test/bench/slice-14.ts`): a touch of a club session, 194 open reads: 9 runs as
before; keyed probes 101 → 79, reads skip-tested 185 → 144 (41 reads whose bucket the touched row is not in are no
candidates); the commit 3.70 → 3.61 ms. Ten times the mix (1,940 reads): 81 runs, probes 1,010 → 790, 31.7 → 31.2 ms.
A touch of a session nobody shows: 109 → 65 probes. The bench's expected counts are updated to the index's. Every
per-run number is unchanged within noise (one-sample numbers such as the archive, 6.0 to 9.2 ms over runs of either
commit, move between runs).

**Unchanged within noise** (before → after):

| Bench | Case | before | after |
| --- | --- | --- | --- |
| live-query | one-row commit through a call, query watched (median) | 100.5 µs | 101.9 µs |
| live-query | unwatched / no query / other table (median) | 79.5 / 9.3 / 8.3 µs | 81.5 / 9.2 / 8.2 µs |
| store | Chord store commit (median) | 12.8 µs | 13.2 µs |
| store | Chord host commit (median) | 17.5 µs | 16.7 µs |
| store | query pages: 100 rows in an index's order | 134 µs | 132 µs |
| shared-holds | first reference: get and release | 83.3 µs, 20,756 B | 85.7 µs, 19,865 B |
| shared-holds | 1,000 references held: heap per reference | 1,498 B | 1,519 B |
| links | notes list of 1,000 items: hold to live (two hops, binary) | 0.019 ms | 0.019 ms |
| links | one appended item: commit to frame (median, binary) | 0.037 ms | 0.037 ms |
| events | current, in-memory, 10 holders | 61.6 µs | 59.7 µs |
| calls | local method call / commit through a watched derive | 1.83 / 5.52 µs | 1.86 / 5.43 µs |
| derives | retire + recreate under a 40-derive diamond (median) | 8.7 µs | 8.6 µs |
| state-binding | over a link: get and release | 10.57 µs | 10.84 µs |

- **The commit index's own cost** is a read's re-filing by its kept keys when it runs (its rows' keys out of the
  index, the new ones in) and, for a bucket on a column outside the key, one lookup by key per written key in the
  commit step. Neither shows in the live-query bench (a 100-row window re-filed per commit) or the slice-14 runs.
- **A heartbeat close** (slice 15 §4) adds one counter per closed link; nothing per message.

## Hold memory (2026-11-25)

What an object keeps on its host while it is held, after slice 15: the workspace bench (`p3-bench-workspaces`,
round 2) measured 15 KiB of server heap for a held remote object with a constant admission and about 10 KiB per live
query. Before: `23e5ad6c6` (slice 15 with its review fixes, merged). After: the hold-memory changes on top of it
(`slices.md`, "Hold memory"), no behaviour changed: Chord's suite passes unchanged, with 28 tests added. Same
machine (slayer, Node 26.11.1).

**New: the heap per held object** (`test/bench/hold-heap.ts`: 1,000 objects per case after a warm-up of 1,000, each
case in a server process of its own, the server's heap after collections; the client holding the remote ones is
another process. Two runs of each tree agree to 0.01 KiB).

| Case | before | after |
| --- | --- | --- |
| a local object with a constant member, with its reference | 6.28 KiB | 2.88 KiB |
| the same with one derive | 7.08 KiB | 3.50 KiB |
| the same with a reference to a store | 7.93 KiB | 4.12 KiB |
| the same with one live query of that store | 14.80 KiB | 9.56 KiB |
| a remote object held over a link, no admission | 6.45 KiB | 3.13 KiB |
| the same, a constant admission granting two names | 8.76 KiB | 3.93 KiB |
| the same, its admission a derive over one reference | 13.61 KiB | 7.55 KiB |

The first version of this bench ran all cases in one process after a warm-up of 200: code and its feedback still grew
during a case (about 0.5 KiB per object counted for it), and on `23e5ad6c6` what earlier cases left to collect was
freed during the fifth (2.4 KiB measured where the case alone takes 6.45).

Where it went, per held object with an admission over one reference (heap snapshots of 1,000 objects, by owner):

- **Ten empty maps and sets** an attempt, an object, its documents and a checked implementation made up front
  (184 B each): made by their first entry now, shared empty ones for a kind of member a contract lacks.
- **Lists with one item and room for 17** (an empty array's first `push` reserves 16 more slots, 128 B): the
  declarations of an attempt and of a decision, a hold's followed members, an object's admissions. Built by
  `appended` (an exact copy while short), starting from one shared empty list.
- **An abort signal joined with the attempt's** (`AbortSignal.any`: a set, weak references and listeners, about
  1.7 KiB) and a pending promise with its abort listener per reference a decision follows (about 0.6 KiB): a decision
  registers with its references directly (`Binding.followState`). What stays is one signal per decision that depends
  on its context's, with the decision as its one listener (1.2 KiB): the follows must end at the same place of an
  abort's dispatch as before (after the context's own listeners, ahead of the signals made from it later), and only
  a dependent signal sits there (`slices.md`, "Carry-over").
- **A set per source for its one dependent** (184 B; a derive over a member, a decision over its derive): `Dependents`
  keeps none or one without a set, and tells whom a set's iteration would.
- **Text kept as the tree of its concatenations:** an instance id (360 B for 36 characters), a decision's key, a
  label. Built in one join, flat.
- **An owner record of closures for the object's documents** (280 B), **a granted set per decision** (232 B; one per
  contract version and set of names while a decision has it, held weakly), **the member order per binding** (170 B;
  one per members now).
- **A live query:** the plan's sides (three closures; shared for a query without a join), its statement texts' map
  (the first text kept without one), lists with slack (order columns, parameters, decoded rows), a map of paired
  uses and one of expected set columns nobody had.

What remains is listed in `slices.md`, "Carry-over" ("memory of held objects"): the read plan per live query (about
4 KiB of a live query's 5.5), the reference object's dictionary, the members' maps, the hold's request.

**Also smaller:** a reference to a store of 23 named queries, none read (`reference-heap`): 1.37 KiB before, 1.04 KiB
after; 1,000 references held to one object (`shared-holds`): 1,668 B before, 1,354 B after per reference; activation
churn (`calls`: get, live, release): 44.1 KB allocated before, 37.2 KB after.

**Unchanged within noise** (before → after, on `23e5ad6c6`; every bench pinned to one core, the two trees
alternating, the quieter of two rounds):

| Bench | Case | before | after |
| --- | --- | --- | --- |
| live-query | one-row commit through a call, query watched (median) | 99.0 µs | 99.9 µs |
| live-query | unwatched / no query / other table (median) | 78.8 / 8.9 / 7.9 µs | 81.7 / 8.9 / 7.9 µs |
| store | Chord store commit (median) | 12.9 µs | 12.9 µs |
| store | Chord host commit, a watched document (median) | 16.4 µs | 16.6 µs |
| store | query pages: 100 rows in an index's order | 167 µs | 166 µs |
| shared-holds | first reference: get and release | 118.9 µs, 20,583 B | 114.1 µs, 14,382 B |
| links | notes list of 1,000 items: hold to live (two hops, binary) | 0.020 ms | 0.020 ms |
| links | one appended item: commit to frame (median, binary) | 0.037 ms | 0.037 ms |
| events | current, in-memory, 70 holders | 441.0 µs | 444.6 µs |
| calls | local method call / commit through a watched derive | 2.54 / 9.61 µs | 2.53 / 9.59 µs |
| calls | activation churn | 48.7 µs | 44.2 µs |
| derives | retire + recreate under a 40-derive diamond (median) | 8.7 µs | 8.6 µs |
| state-binding | same host: get and release | 12.52 µs | 12.43 µs |
| slice-14 | an ordinary commit at the mix, every re-run included | 3.48 ms | 3.48 ms |
| slice-14 | runs, keyed probes, skips of a touch | 9, 79, 144 | 9, 79, 144 |
| commit-index | one write, 10,000 reads of other sessions (median) | 0.24 ms | 0.23 ms |

## Hot paths (2026-11-26)

Time, garbage and retained memory of the paths every held object runs: an admission read again, an object rebuilt on
another grant, a hold and its release, the codec, live queries and the commit step with reads open. Before:
`db7971285` (main with the hold-memory pass). After: the hot-path pass on top of it (`slices.md`, "Hot paths"). The
pass assumes plain data, unpatched builtins and values that are not changed after they were handed to Chord
(immutable by convention: no copies, identity compared first); for those, results, errors, the order of callbacks and
turns, telemetry counts and the wire's bytes are the ones before, with the differences listed at the end. Same
machine (slayer, Node 26.11.1), every bench pinned to one core, the two trees alternating; the machine was loaded all
night, so times are medians of 3 to 7 runs and rough, heap numbers repeat exactly.

**Admitted objects over a link** (`test/bench/hot-paths.ts`: 170 objects whose admissions derive from one source,
server and client in one process over a memory link; time per object, and bytes allocated per object from the
sampling heap profiler, garbage included; 5 runs):

| Case | before | after |
| --- | --- | --- |
| hold and release | 69.8 µs, 64.5 KiB | 64.3 µs, 49.1 KiB |
| re-read, the same decision | 1.4 µs, 2.8 KiB | 0.7 µs, 0.7 KiB |
| rebuild, another grant | 36.6 µs, 41.6 KiB | 29.3 µs, 33.0 KiB |

An admission compares what it reads with what it read last, field by field, its names as bits of the version's grant
indexes: no canonical text, no sort, no key. With 43 grants an equal re-read takes 0.7 µs (7.0 before), a changed one
1.7 µs (6.4); a contract of 4,096 grants reading a new combination 0.41 ms (7.27). The rebuild's time, measured as
mean CPU per round on its own (the rounds are bimodal, a median jumps between the modes): 46.6 µs before, 44.0 after.

**Heap per held object** (`test/bench/hold-heap.ts`, as in "Hold memory"; the client's heap per held reference is
new, as is case 8):

| Case | before | after |
| --- | --- | --- |
| a local object with a constant member, with its reference | 2.88 KiB | 2.52 KiB |
| the same with one derive | 3.50 KiB | 3.14 KiB |
| the same with a reference to a store | 4.12 KiB | 3.75 KiB |
| the same with one live query of that store | 9.56 KiB | 6.81 KiB |
| a remote object held over a link, no admission: server, client | 3.12, 3.18 KiB | 2.31, 2.57 KiB |
| the same, a constant admission granting two names | 3.95, 3.81 KiB | 3.13, 2.98 KiB |
| the same, its admission a derive over one reference | 7.55, 3.81 KiB | 6.74, 2.98 KiB |
| a remote object with three state members derived from its document | 8.45, 4.24 KiB | 5.31, 3.03 KiB |

**Live queries and the commit step:**

| Bench | Case | before | after |
| --- | --- | --- | --- |
| hold-heap, case 4 by rows | an object with a live query of 1 / 20 / 100 rows | 9.55 / 18.08 / 52.93 KiB | 6.80 / 11.94 / 31.79 KiB |
| live-query | one-row commit, a 100-row window: watched / unwatched (median) | 99.8 / 79.1 µs | 86.9 / 67.3 µs |
| live-query | no query / another table (median) | 9.1 / 7.9 µs | 8.9 / 8.0 µs |
| commit-index | case 3: the heap of one open read (10,000 reads) | 5,816 B | 3,170 B |
| commit-index | case 1, one write, 10,000 reads of other sessions: the first 7 commits / 200 commits (median) | 0.14 / 0.05 ms | 0.25 / 0.04 ms |
| commit-index | case 2, an import of 3,549 rows, 4,020 reads (median of 200) | 9.1 ms | 8.8 ms |
| list-heap | a list of 20 pages of 50 rows | 491.0 KiB | 486.6 KiB |
| list-heap | a message with 35 such lists open (median) | 19.1 ms | 9.4 ms |
| slice-14 | runs, keyed probes, skips of a touch; an ordinary commit at the mix | 9, 79, 144; 3.43 ms | 9, 79, 144; 3.39 ms |
| slice-14 | a message: one child to the top, 20 pages loaded | 0.63 ms | 0.40 ms |

A live query keeps its rows' values instead of the backend's rows (node:sqlite returns each row as an object in
dictionary mode, 256 B for two columns) and its read keeps only what the skip test needs; reads of one named query
share their plan's shape. A list still keeps the backend's rows, in its pages (`slices.md`, "Carry-over"); its
message got cheaper because a row a page hands back unchanged is not compared with itself. The commit index's first
commits after 10,000 reads opened are slower (more code runs cold), its steady state is not.

**The link** (`test/bench/links.ts`, binary codec; `events.ts`; `shared-holds.ts`; `state-binding.ts`; `calls.ts`):

| Bench | Case | before | after |
| --- | --- | --- | --- |
| links | a state message of one changed field: encode / decode, heap per encode and decode | 0.3 / 0.6 µs, 1,378 B | 0.1 / 0.1 µs, 692 B |
| links | a call message with a small argument: encode / decode, heap | 0.4 / 0.2 µs, 1,203 B | 0.1 / 0.1 µs, 525 B |
| links | one appended item: commit to frame (median) | 0.037 ms | 0.033 ms |
| events | one emit delivered to 1 / 10 / 70 holders | 17.9 / 77.3 / 471 µs | 16.0 / 57.8 / 346 µs |
| events | relayed to 10 holders | 254 µs | 223 µs |
| shared-holds | first reference: get and release | 99.1 µs | 78.9 µs |
| shared-holds | a joining reference: get and release (the step alone) | 7.1 µs, 3,984 B | 7.1 µs, 3,709 B |
| shared-holds | a commit to 10 references of one object, with its call | 59.2 µs | 54.6 µs |
| shared-holds | 1,000 references held to one object: heap per reference | 1,372 B | 1,374 B |
| state-binding | over a link: rebound (loading, bound) | 11.4 µs | 5.3 µs |
| state-binding | same host / over a link: get and release | 6.6 / 7.2 µs | 6.6 / 7.2 µs |
| calls | activation churn (get, live, release) | 29.1 µs, 30.3 KB | 27.7 µs, 28.1 KB |
| calls | local method call / commit through a watched derive | 2.50 / 9.49 µs | 2.51 / 9.40 µs |
| derives | retire + recreate under a 40-derive diamond (median) | 8.6 µs | 8.5 µs |

The "heap per step" columns of `shared-holds.ts` and `state-binding.ts` read higher after the pass (a rebound 3,542 →
6,637 B, a first reference 8.6 → 13.6 KB): they are `heapUsed` after a burst minus before it, and the tree before the
pass runs a scavenge inside a burst that the leaner one does not reach. With a semi-space no burst fills
(`--min-semi-space-size=128 --max-semi-space-size=128`) the bytes allocated per step are 10,246 → 6,698 B for a
rebound and 68.9 → 58.7 KB for a first reference. The joining step of `shared-holds.ts` is given alone for the same
reason: after the bench's first step its server's in-memory telemetry holds about 60 MiB, collections are half of
the join's profile, and its time then moves with code layout (12.4 to 16.3 µs within one tree).

**What a host retains** (`test/host/retained.test.ts`: a host with its contracts loaded, rounds of objects held with
changing grants, live queries and lists, everything released; the heap after each round against the heap after the
warm-up). Before the pass the heap grew about 42 KiB per round (the members of every combination of granted names a
version saw, kept by their text); after it the six measured rounds wander around the warm-up's level (three runs
ending +31, −35 and −9 KiB; a round's work peaks at 11 MiB). Every cache of the pass is weak in its owner:

| Cache | Key | Holds | An entry goes |
| --- | --- | --- | --- |
| granted members (`contracts/contract.ts`) | the contract version, then the granted set; and the names' text | the members a binding granted those names has | with the set; the names' entry once nothing has its members; all with the version |
| grant indexes (`contracts/contract.ts`) | the version, then the granted set | the indexes of the set's names | with the set or the version |
| a version's grant table (`host/admission.ts`) | the version's grants | each grant's index; the granted sets by a hash, weakly | a set with the last decision that granted it; the table with the version |
| a granted set's names (`host/admission.ts`) | the granted set | its sorted names | with the set |
| member positions (`host/members.ts`) | a version's map of members | each name's position | with the version |
| a consumer's granted sets (`remote/remote-object.ts`) | the version, then the grants' bits | the set, weakly | with the last binding that has it |
| a plan's shape (`store/read-plan.ts`) | the named query | its last shape, weakly | with the last read that has it |
| the encoder's buffer (`link/binary.ts`) | one per process | bytes of the last message up to 16 KiB, no value | never: at most 16 KiB; a larger message gets a buffer of its own, which is the message's |
| the id buffers (`host/uuid.ts`) | one per process | 16 bytes and 36 character codes, reused for every id | never: fixed size |

**Differences a plain application can observe:**

- `ref.granted` of a consumer's references of one version granted the same names is one shared set (as on the
  provider since the hold-memory pass).
- A list with `undefined` in an admission's value (`[undefined]`) is another value than `[]` (the canonical text made
  them equal): one more rebuild for an admission that alternates between the two.
- `chord.data.walks` counts no walk when an admission's source hands the same decision object again.
- A remote object's re-hold (after a reconnect, or when a route admits it again on the same link) makes its params'
  text again (linear in their size: a 32 KB param 91 against 31 µs).
- A served hold whose params are longer than a third of a link limit is walked again when its type is published
  again (1 MiB under 2 MiB limits: 13.2 against 3.1 ms).
- A factory that returns `null` for a contract without members, or with none granted to the caller, makes a live
  object (`Object.keys(null)` threw before; a contract with a member refuses it as before).
- Frames past 16 KiB (the binary codec, pinned, buffers allocated and time per encode; before → after): 64 KiB in
  1 KiB parts 219 KiB, 41 µs → 68 KiB, 6.5 µs; 1 MiB in 512 B parts 2.36 → 1.06 MB; a state of 100,000 ops of 1 to 8
  bytes 3.06 → 0.83 MB; one text of 1 Mi three-byte units 11.56 MB, 3,129 µs → 4.20 MB, 1,204 µs; of two-byte units
  3.16 MB, 754 µs → 3.15 MB, 752 µs; four texts of 256 Ki two-byte units in one frame 3.99 MB, 995 µs → 3.15 MB,
  747 µs. Without a native UTF-8 count (a browser) a long non-ASCII text that did not fit
  costs more than before (two-byte units: 6.30 MB against 3.16 MB, 1,186 against 569 µs). Of 51 frame shapes the
  review measured on Node none is above the code before the pass in both buffers and time; above it in one are
  failures with long errors (up to 1.39 times the buffers, never slower), events with small ids and stamps (up to
  1.55 times the buffers, at a sixth of the time) and single megabyte texts that are not ASCII (the same buffers,
  1.09 to 1.25 times the time).
- A list whose first page has more than about 120,000 rows loads, and its `more` too (the spread of a page into
  `push` overflowed the stack).
- Internal types the package's declarations show changed shape: the store's `Read` (its constructor, its `sink` of
  two arguments, `latest`, `probed`), `ReadResult` (`kept`, `ids`), `ReadPlan.equalities`, `DecodedRows`, `QuerySpec.shapes`; an object's
  `holders` is an `Iterable`.

Lines: `packages/chord/src` +2,725 −929.

## Identical live reads (2026-11-26)

Decision "Identical live reads share one source" (ERNDL-1176). `test/bench/identical-reads.ts`: N callers each hold
their own reader object with the same `self.liveQuery(named, args, { first })` or `self.list(...)`, one write, the
time until the last caller's watch has it.

- **Loads:**
  - notes: 51 rows, a window of the newest 50; the write adds a row at the top.
  - checklist: 500 items in one window; the write ticks the last one.
- **Where the callers are:**
  - local: N objects on the server, watched there;
  - remote: N client hosts over memory links, in the same process.
- **How it was measured:** Node 26.11.1, CPUs 0 to 14 with a busy loop on CPU 15, load average about 5. Each run
  makes 20 warm writes after a cold one and takes the median. The table is the median of 3 rounds, alternating
  9a4dcacb7 (before) and the change (after) run by run.
- **Heap per extra holder:** (H_N − H_1) / (N − 1), with H_k the settled process heap with k holders watching. Remote
  includes the client hosts. At N = 1 the cell is the whole settled heap.
- **Counts:** query runs and rows read per write on the server.
- **Lists:** not shared yet (`slices.md`, "Carry-over"); their rows are the control.

Each cell is before → after.

| load | read | where | N | to the last delivery (ms) | heap per extra holder (KiB) | query runs | rows read |
| --- | --- | --- | --- | --- | --- | --- | --- |
| notes | live | local | 1 | 0.25 → 0.25 | 15.0 → 15.0 MiB total | 1 → 1 | 51 → 51 |
| notes | live | local | 10 | 0.9 → 0.26 | 91.8 → 56.3 | 10 → 1 | 510 → 51 |
| notes | live | local | 100 | 7.51 → 0.3 | 31.9 → 13 | 100 → 1 | 5100 → 51 |
| notes | live | remote | 1 | 0.35 → 0.35 | 15.2 → 15.3 MiB total | 1 → 1 | 51 → 51 |
| notes | live | remote | 10 | 1.15 → 0.54 | 147 → 112 | 10 → 1 | 510 → 51 |
| notes | live | remote | 100 | 8.12 → 1.57 | 53.9 → 35.3 | 100 → 1 | 5100 → 51 |
| notes | list | local | 1 | 0.21 → 0.21 | 15.0 → 15.1 MiB total | 1 → 1 | 62 → 62 |
| notes | list | local | 10 | 1.03 → 1.05 | 112.3 → 112.3 | 10 → 10 | 620 → 620 |
| notes | list | local | 100 | 8.9 → 8.85 | 49.5 → 49.5 | 100 → 100 | 6200 → 6200 |
| notes | list | remote | 1 | 0.3 → 0.32 | 15.3 → 15.3 MiB total | 1 → 1 | 62 → 62 |
| notes | list | remote | 10 | 1.26 → 1.27 | 168 → 168.2 | 10 → 10 | 620 → 620 |
| notes | list | remote | 100 | 9.37 → 10.12 | 71.6 → 71.7 | 100 → 100 | 6200 → 6200 |
| checklist | live | local | 1 | 0.58 → 0.58 | 15.3 → 15.3 MiB total | 1 → 1 | 500 → 500 |
| checklist | live | local | 10 | 4.19 → 0.58 | 230.5 → 58.4 | 10 → 1 | 5000 → 500 |
| checklist | live | local | 100 | 42.66 → 0.65 | 159.4 → 13 | 100 → 1 | 50000 → 500 |
| checklist | live | remote | 1 | 0.67 → 0.67 | 15.6 → 15.6 MiB total | 1 → 1 | 500 → 500 |
| checklist | live | remote | 10 | 4.47 → 0.94 | 312.2 → 141.5 | 10 → 1 | 5000 → 500 |
| checklist | live | remote | 100 | 46.26 → 1.8 | 209.6 → 63.5 | 100 → 1 | 50000 → 500 |
| checklist | list | local | 1 | 0.72 → 0.71 | 15.4 → 15.5 MiB total | 1 → 1 | 500 → 500 |
| checklist | list | local | 10 | 5.08 → 5.14 | 369 → 369 | 10 → 10 | 5000 → 5000 |
| checklist | list | local | 100 | 53.02 → 53.24 | 294.8 → 294.7 | 100 → 100 | 50000 → 50000 |
| checklist | list | remote | 1 | 0.76 → 0.75 | 15.7 → 15.7 MiB total | 1 → 1 | 500 → 500 |
| checklist | list | remote | 10 | 5.34 → 5.21 | 451.8 → 451.3 | 10 → 10 | 5000 → 5000 |
| checklist | list | remote | 100 | 54.96 → 54.03 | 345.1 → 345.3 | 100 → 100 | 50000 → 50000 |

- **N = 1 is not slower,** and its heap is the same.
- **At N = 100,** every reader of the window takes one run of 51 or 500 rows instead of 100 of them.
- **What stays linear in N:** each object's frame and each hold's encode (100 encodes at N = 100).

`test/bench/hold-heap.ts` (heap per object, 1,000 objects after a warm-up of 1,000; before is 9a4dcacb7):

| Case | before | after |
| --- | --- | --- |
| 4, a local object with a live query of its own (each object its own window) | 6.81 KiB | 6.93 KiB |
| 9 (new), a local object whose live query every object of it shares | 6.81 KiB | 4.92 KiB |

**Step 4 (2026-11-26): the commit index files only the keys that come or go, a window shift is found by identity.**
Same bench and method, 3 rounds alternating 9a6cbcedc (before) and the change (after), load about 5. Each cell is
before → after.

| load | read | where | N | to the last delivery (ms) |
| --- | --- | --- | --- | --- |
| notes | live | local | 1 | 0.25 → 0.20 |
| notes | live | remote | 1 / 100 | 0.35 → 0.29 / 1.54 → 1.48 |
| checklist | live | local | 1 | 0.62 → 0.55 |
| checklist | live | remote | 1 / 100 | 0.69 → 0.63 / 1.82 → 1.77 |
| notes | list (not shared) | local / remote | 100 | 8.51 → 7.46 / 9.45 → 8.89 |
| checklist | list (not shared) | local / remote | 100 | 54.03 → 46.25 / 54.64 → 45.12 |

- **Commit index:** a run walks its new key set once and its old one once, adding and removing only the keys that came
  or went. Several reads keeping one key are candidates in the order they came to keep it (the set's own order; a
  read run again keeps its place), so a key kept again is not moved and candidates sort nothing. Two reads keeping
  the same 500 keys, one edit: 6,000 changes of the sets of filed reads before, 0 after (`read-index.test.ts`). The
  unshared lists, 100 reads keeping the same keys, gain the most.
- **Window shift:** an array that moved by k items is found by identity before the permutation and region passes.
  A 50-row window shifted by one: 8n + 10 items read before, 2n + 9 after (`delta-diff.test.ts`); diffs of a shifted
  window of 50 rows about 10 → 3 µs, of 500 rows about 80 → 3 µs (an ad-hoc loop of 2,000 diffs on one CPU). The ops
  are the region diff's when the rows that came are new, correct ones otherwise; a rotation, edited or not, is left to
  the permutation and the region diff (an edited rotation of 500 rows of 1 KiB sends one row, not 499).
- **The issue's test 9** asked for a shifted window diffed "in time independent of the window". What is built is
  linear in the window with a small constant (2n + 9 identity reads): a correct diff must confirm that the other
  n − k rows are the same objects, so this is the bound, and the carry-over entry is closed with it.
- **Heap:** unchanged (heap per extra holder as before; hold-heap case 4 6.93 KiB, case 9 4.92 KiB).

## Lists through one end (2026-11-28; ERNDL-1177, D61, D70)

A list is its query's rows through one end, one read of the store (a window) that follows each commit by the rows it
wrote, and changes only those rows: splices found by key and placed by a binary search change the window's rows, the
commit index's keys and the decoded rows, and its frame is the splices' ops (`design.md` §11 "Lists"). A = origin/main
`9bc7cc55a` (the pages), B = this change; the same bench file on both sides (copied into a worktree of A), alternating
A and B over 5 rounds, each run its own process; the median of the rounds' medians (min-max over the rounds). slayer,
Node 26.11.1, source layout, through `heavy.sh bench` (1-minute load 1.2 to 2.4 during the runs, peak 2.48).

**`test/bench/list-heap.ts`** (Chord, no telemetry): a session's subagents by last touch, `first` 50, every list
loaded to `loaded` rows and watched by a listener that takes every frame; a message moves the middle loaded child to
the top (the write's own time: the store refreshes every list before the commit returns).

| loaded × lists | a message, A | a message, B | messages/s A / B | heap per list A / B |
| --- | --- | --- | --- | --- |
| 50 × 1 | 72 µs (72-72) | 34 µs (33-35) | 10,631 / 20,806 | 270.7 / 270.1 KiB |
| 1,000 × 1 | 386 µs (385-391) | 37 µs (37-38) | 2,281 / 18,874 | 1,004.7 / 963.5 KiB |
| 10,000 × 1 | 2,929 µs (2,881-2,959) | 63 µs (63-64) | 329 / 12,755 | 5,454.1 / 5,383.3 KiB |
| 50 × 35 | 1,423 µs (1,401-1,427) | 206 µs (198-213) | 669 / 4,046 | 50.8 / 54.1 KiB |
| 1,000 × 35 | 12,114 µs (11,492-12,294) | 410 µs (398-412) | 82 / 2,189 | 489.7 / 473.8 KiB |
| 10,000 × 35 | 136,440 µs (135,083-137,651) | 1,700 µs (1,678-1,713) | 7 / 509 | 4,745.6 / 4,728.6 KiB |

The slope of B is the one O(n) term (D70): per list and committed batch, one flat copy of the window's row array and
one of the value's rows (the value is a JSON array readers keep immutable; removing the copy would change the API).
From 50 to 10,000 loaded rows a message costs 29 µs more with one list and 1,494 µs more with 35: about 3 to 4.5 µs
per 1,000 loaded rows per list. A's message ran the pages a row left and entered and diffed every loaded row.
A list's heap is about A's (lower from 1,000 rows on; 3.3 KiB more at 50 rows with 35 lists: the window's rows by key
and the group views are maps of their own where a page kept a key set).

**`test/bench/identical-reads.ts list local|remote <load> 100`**: 100 holders each with its own list, one write.

| load | write to the last delivery, A | B | rows read per write A / B | heap per extra holder A / B |
| --- | --- | --- | --- | --- |
| notes (51 rows, a row added), local | 7.83 ms (7.53-7.86) | 1.29 ms (1.28-1.30) | 6,200 / 100 | 49.5 / 50.3 KB |
| checklist (500 rows, one ticked), local | 44.51 ms (44.02-45.38) | 1.95 ms (1.79-1.97) | 50,000 / 100 | 294.8 / 301.0 KB |
| notes, remote (100 client hosts) | 8.89 ms (8.82-9.05) | 1.83 ms (1.81-1.89) | 6,200 / 100 | 71.8 / 72.6 KB |

No run on B (A: 100), one keyed lookup per list. A checklist holder keeps about 12 B more per loaded row: the window's
rows by key are a map (key to row) where the pages kept a set of keys.

**`test/bench/slice-14.ts`** (B, all of §9's budgets met): a touch of a club session at the mix: 1 run and 87 keyed
probes (A: 9 runs, 79 probes: the eight lists ran their pages, now each follows the row by one keyed lookup); a probe
0.005 ms (A 0.004); a message to a child with 20 pages loaded 0.056 ms, no run (A 0.376 ms, 2 runs); the list stays
one read after 10,000 touches (A: 26 pages).

The keyed lookup has its limit in the statement's text (`PAIRED_ROWS`) and no `ORDER BY`: with a bound `LIMIT ?`
SQLite ran the same lookup on slice-14's sidebar conditions in 11 µs instead of 0.9 µs (a probe measured 0.032 ms
before the change): it compiled the statement again at every run ("A bound limit, compiled once", below).

**The follow's two thresholds** (round 7, `heavy.sh bench`, load 1.97): a written row that pairs with more than 8 rows,
or more written rows in one step than `max(8, rows / 8)`, run the window instead of following it. Measured on a store
of 5,000 rows (one session's, by time), through the store's guarded read: the keyed lookup (`ReadPlan.paired`, limit in
the text) 2.0 µs; a run through the end 29.6 µs for 50 rows (0.59 µs a row) and 355 µs for 1,000 (0.36 µs a row). So a
lookup costs what 3 to 6 rows of a run cost, before the list decodes and diffs a run's every row: following up to an
eighth of the window's rows stays below a run. These runs still paid their statement's compile (about 10 µs each);
without it a lookup costs what about 5 rows of this table cost ("A bound limit, compiled once", below).

## A bound limit, compiled once (2026-11-29; ERNDL-1297, D83)

A statement with a bare `LIMIT ?` was compiled again by SQLite at every run: the planner reads the bound value, so each
bind expires the prepared statement. Every Chord statement that binds a limit now writes it as `BOUND_LIMIT`
(`LIMIT +?`), prepared once. Measured with `heavy.sh bench` (CPUs 0-7; the machine's 1-minute load 6 to 12.7 from
other work on CPUs 8-31), A = origin/main 4a5b4a0f0, B = the change (review round 2), the sides alternating over
three rounds; each cell is the median of the three rounds.

**`test/bench/bound-limit.ts`** (new): one run of each kind of read through the store's guarded read on `:memory:`,
over 10,000 sessions of six columns (slice-14's sidebar condition for the `exists` case); µs per run, the median of
seven bursts of 1,000 runs.

| Run | Node 24.4.1 (SQLite 3.50.2), A → B | Node 26.11.1 (SQLite 3.53.4), A → B |
| --- | --- | --- |
| a first page of 51, own condition | 45.2 → 36.7 | 46.1 → 38.4 |
| a first page of 51, the `exists` | 82.9 → 68.4 | 84.0 → 68.3 |
| a list window's run through its end, 51 rows | 49.2 → 39.2 | 49.5 → 39.5 |
| a list window's run through its end, 1,000 rows | 749.9 → 734.7 | 774.4 → 756.8 |
| a `more`'s load, 51 rows behind the end | 49.7 → 39.3 | 50.1 → 40.1 |
| a window's keyed lookup (`paired`, limit in the text: control) | 2.50 → 2.46 | 1.93 → 1.93 |
| a count, 3,334 rows (control: binds no limit) | 68.3 → 69.8 | 62.7 → 62.9 |
| the documents engine's page of 100 records | 175.6 → 164.5 | 180.4 → 168.4 |
| the outbox's read of 100 commits | 178.6 → 173.5 | 166.9 → 161.9 |

So 5 to 18 µs a run, the statement's compile (about 15 for the first page with an `exists`, whose subquery compiles
too), whatever the rows it reads. The two controls stay within their rounds' spread (the count 67.6 to 70.1 µs on B, 67.6 to
69.9 on A).

**Through the read paths** (Node 24.4.1):
- `test/bench/live-query.ts`: a commit that runs a live query of 100 rows, 77.1 → 72.1 µs median watched, 72.6 → 68.2
  unwatched; a commit of another table 8.3 → 8.4. A commit of no query, 9.7 → 12.3 (B's rounds 10.0 to 14.4), runs no
  read, so this change cannot slow it (round 1 of this bench: 9.7 → 9.7).
- `test/bench/slice-14.ts`: §9's first reads of a list (one run each), a sidebar's active list 0.214 → 0.163 ms, its
  recent list 0.228 → 0.171, the guest's 0.105 → 0.080, a sparse guest's 0.051 → 0.029, the team page of 300 0.397 →
  0.309; a touch at the mix 1.28 → 1.21 ms (one run, 87 probes); a probe 0.005 → 0.005 ms and a touch of a session
  nobody shows 0.353 → 0.358 ms median (65 probes, which had their limit in the text already); an archive's 21 runs
  are counts, single-shot (5.65 → 5.57 ms).
- `test/bench/store.ts` (each figure taken once per round): a table handle's page of 100 rows in an index's order
  134 → 131 µs (A's rounds 133 to 181, B's 121 to 169: the first round of each side is the slow one), a migration of
  10,000 rows 55 → 51 ms with each 100-row chunk's commit 0.22 → 0.22 ms median (a chunk's read is one statement of
  its about 0.2 ms).
- `test/bench/list-heap.ts` (35 lists of 1,000 rows, a message follows each by key, no run): 427 → 431 µs median,
  within the rounds' spread (A 416 to 434, B 422 to 439); it runs no statement this changes.
- Durable's `test/storage.bench.ts` (one run each side, mean µs): `SqliteStorage`'s filtered task scan of 50 20.2 →
  14.8 and `StoreStorage`'s 20.5 → 14.8. The entry page of 100 (97.1 → 116.9, the store's 96.5 → 113.8) and the
  fork-depth history scan (119.6 → 118.5) ran on B as the machine's load peaked; in review round 1's run at load 3.5
  they were 97.0 → 94.1 and 119.6 → 105.5. One run per side is all this bench takes.

**What a keyed lookup costs against a run** (design §11): `bound-limit.ts`' lookup takes 2.5 µs and its runs 0.73 to
0.77 µs a row (39.2 µs for 51 rows, 734.7 for 1,000), so a lookup costs what about 3 rows of a run of six columns
cost. ERNDL-1177's figures (2.0 µs against 0.36 to 0.59 µs a row, "The follow's two thresholds" above) were taken
when every run still paid its compile; less that, its 50-row run costs about 0.4 µs a row of its narrower table, so a
lookup costs what about 5 rows cost there. Following up to an eighth of the window's rows stays below a run in both.

**Plans (D83's condition):** with `LIMIT +?` the planner no longer sees the value. Every statement with a bound limit
that Chord's and Durable's suites (Chord, Durable with `SqliteStorage` and on the store) and the benches above
(`bound-limit.ts` included) ran was compared, by `EXPLAIN QUERY PLAN`, with the same statement with its limit as a
literal: 317 statements, 2,509 statement and limit pairs, all the same plan (Chord's stores run no `ANALYZE`). This is
the comparison D83 set, not a replay of the old bare `LIMIT ?`, whose plan depends on the bound value's type.

## What a followed source keeps (2026-11-29; ERNDL-1289, D27, D92, D95)

A followed source keeps only its attachment's `detach`, and Durable's conversation view and task graph mounts keep each
observer's latest revision only (`design.md` §24; decision "A followed source keeps only its attachment's detach").
A = origin/main `4a5b4a0f0`, B = this change; the same bench files on both sides (copied into a worktree
of A), alternating A and B over 3 rounds, each case a process of its own started with `--expose-gc
--no-flush-bytecode` (bytecode flushing frees megabytes mid-run and hides small growth), no telemetry recorder. Heap
after repeated collections; the rounds agree to 0.01 KiB, one round shown. slayer, Node 24.4.1, source layout, through
`heavy.sh bench` (1-minute load 5.6 to 6.3, peak 6.32).

**`test/bench/follow-heap.ts`** (Chord): 1,000 followed sources, each value 4 KiB of its own (512 numbers), every value
replaced whole; heap per source over the heap once every source attached (holding its first value), KiB.

| case | after 1, A / B | after 10, A / B | after 100, A / B |
| --- | --- | --- | --- |
| `self.follow(attach)` | 4.078 / -0.007 | 4.087 / 0.001 | 4.085 / -0.001 |
| `self.follow(over, attach)` | 4.079 / -0.007 | 4.087 / 0.001 | 4.084 / -0.002 |

A keeps each source's first value for the attempt's life (4 KiB plus its object); B keeps only the current value.
Bounded on A as well: it does not grow with replacements.

**Durable `test/observer-heap-bench.ts`** (`npm run bench:observer-heap`): 1,000 `observeConversation()` observers of a
conversation of 50 entries (SQLite), each caller keeping only `detach` as Chord does, one entry per commit; heap per
observer over the attached heap, KiB.

| | after 1 commit | after 10 | after 100 |
| --- | --- | --- | --- |
| A | 0.503 | 0.517 | 0.863 |
| B | -0.318 | -0.304 | -27.301 |

Each attachment reads its own window, so each first view has 50 entries decoded for it. After 1 and 10 commits those
entries are still in the observer's latest window on both sides; A also keeps the first view object and its entry
array (0.82 KiB per observer). After 100 commits the window spliced its first entries out: B frees them (27.3 KiB per
observer), A keeps them through the first view, 28 MB for 1,000 readers.

## Shared entries across plugin roots (2026-11-29; ERNDL-1292, D5, D72, D98)

**`test/bench/plugins.ts`**, one `heavy.sh bench` run (CPUs 0-7, peak 1-minute load 13.66), three alternating rounds:
A is origin/main `4a5b4a0f0`'s Chord source with the kind imported by relative path within one root (the only way
there), B the branch (`8b547b4cf`) with the kind imported by package name from another root, and B with the relative
import. Each shared case: the first run apart, then the median (min-max) of 20. Node 24.4.1.

| Measurement | A: main, relative | B: package name, another root | B: relative |
| --- | --- | --- | --- |
| (a) build of a facet with an npm dependency's bare import | 8.23-8.87 ms (first 9.40-10.04) | 8.49-9.08 ms (first 9.27-10.30) | 8.41-9.03 ms (first 9.53-10.38) |
| (b) build of a facet importing the kind (and its `title.ts`) | 15.49-16.46 ms (first 15.32-16.11) | 8.48-9.22 ms (first 9.12-9.58) | 15.62-16.12 ms (first 15.56-16.37) |
| (c) apply after an edit of the kind until both importers are rebuilt and reloaded | 18.67-19.98 ms (first 18.55-21.39) | 10.53-11.38 ms (first 10.24-11.88) | 18.79-19.48 ms (first 19.49-20.43) |
| cold build of the 20-plugin set | 80.8-82.8 ms | 81.9-88.2 ms | 81.9-84.6 ms |
| rebuild of one facet | 15.0-15.6 ms | 15.2-16.8 ms | 16.0-16.1 ms |
| reload of one plugin; heap after 100 reloads | 0.40-0.42 ms; +301-302 KiB | 0.40-0.42 ms; +301 KiB | 0.40-0.41 ms; +301 KiB |

The resolver adds nothing measurable to a bare import that is no shared entry ((a), and the 20-plugin set, whose
copied contract is relative, within the rounds' spread). A kind by package name builds in about 8.5 ms where the same
kind by relative path takes about 15.5 ms on both sides: the shared entry's file is found by one `readdir` of the
plugin's top and handed to esbuild as a path, while a relative specifier goes through esbuild's own resolution
(`builder.resolve`) first, as before this change; (c) is two such builds plus the rollout. The relative path's cost is
unchanged from main (A against B relative).

Shared entries were removed again (2026-11-29; ERNDL-1305, D149, D152): `test/bench/plugins.ts` is back to its cases
before ERNDL-1292 (the 20-plugin set, a rebuild, a reload, the heap after 100 reloads), and the numbers above are a
record. A kind other plugins use is now a contract of the app's API (a host package, never bundled) or a pinned
dependency (case (a)'s path, a bare import from the plugin's `node_modules`); the removal adds no work to any build.

## A facade over named queries (2026-11-29; ERNDL-1290)

Decision "A facade re-exposes a reference's named queries". `test/bench/query-facade.ts <via> 1000 21`: 1,000 reader
objects, each with `self.liveQuery` of its own arguments (one person's id, `first: 1`) over a store of 1,000 persons,
reading the store's `ofIds` directly (`direct`), through a facade (`facade`: `People`, `persons: store.persons`) or
through a facade over the facade (`chain`).

- **per read:** the time to get the 1,000 readers live (each opens its read and runs it once), per reader;
- **per change:** one commit renaming every reader's person, the time until the last reader's watch has it, the median
  of 20 warm writes after a cold one; and the query runs per write (counted by the host's telemetry);
- **heap per reader:** (H_N − H_0) / N, H_k the settled heap with k readers live and watched.

Measured through `heavy.sh bench` (CPUs 0-7, Node 26.11.1, peak 1-minute load 15.6), three rounds, each A
(origin/main 4a5b4a0f0, `direct` only) then B (b9cac173d); each cell is the median of the rounds, the range after it.
(Review round 1, Fable: 8 pairs in ABBA order of `direct`, B − A per read median +1.7 µs, mean −1.3 µs; noise.)

| case | per read | per change | runs per write | heap per reader |
| --- | --- | --- | --- | --- |
| A direct | 112.7 µs (112.1-116.5) | 15.42 ms (15.35-15.96) | 1,000 | 11.63 KiB |
| B direct | 122.7 µs (115.1-131.6) | 16.67 ms (15.48-17.06) | 1,000 | 11.63 KiB |
| B facade | 114.5 µs (114.0-114.6) | 15.46 ms (15.29-15.81) | 1,000 | 11.51 KiB |
| B chain | 128.9 µs (117.7-132.0) | 16.45 ms (15.38-16.81) | 1,000 | 11.49 KiB |

- **The direct path is unchanged:** B's direct readers run the same code per read and per change as A's (a reader has
  no `queries` member: its member check and `Attempt.queryMember` add one tag test on the store's side). The B direct
  spread (115 to 132 µs per read, 15.5 to 17.1 ms per change) is the measure's noise: B facade, which does that work
  and more, falls inside A's range in every round, and the heap is the same to the byte.
- **A facade costs its readers nothing per change:** the same runs (one per reader whose row changed), the same reads
  (the owner's, shared with direct readers of the same arguments), the same frames. Per read it adds one resolution
  hop when a read opens or moves (the facade's attempt's member map, then its reference to the owner), within the noise
  here.
- **Heap per reader is 0.12 KiB lower through a facade:** the reader's reference is to `People`, whose contract has
  only its `queries` member (the store's has a method too, a function per reference); the facade keeps nothing per
  reader (its one follow of the store belongs to its attempt).

**Round 2 (D115: tagged changes, a facade's end tells `gone`).** The restart path changed: a facade's restart now
retires its readers at its seal and they read the successor's path, as a direct reader does on its provider's restart.
`heavy.sh bench` (CPUs 0-7, Node 26.11.1, peak 1-minute load 9.86), three rounds; log
`/tmp/rework/1290/bench-1aa15b72d.log`.

The direct path, A/B with round 1's bench file (A = origin/main 042616491, B = 1aa15b72d; order A,B / B,A / A,B):

| case | per read | per change | heap per reader |
| --- | --- | --- | --- |
| A direct | 98.1 µs (88.4-98.6) | 10.37 ms (10.18-11.52) | 11.63 KiB |
| B direct | 94.2 µs (89.3-107.1) | 10.43 ms (10.39-10.71) | 11.42 KiB |

The 0.21 KiB less per reader: a reader's given query is its reference's follower itself (no closure, no release
closure).

The head's bench with the restart (`query-facade.ts <via> 1000 21`; the facades are served in every mode). Restart:
`direct` reloads the store, `facade` and `chain` the facades' plugin (the store stays):

| case | per read | per change | heap per reader | restart: to every reader's successor read | runs | per change after | heap per reader after |
| --- | --- | --- | --- | --- | --- | --- | --- |
| direct | 109.3 µs (89.0-109.6) | 10.93 ms | 11.38 KiB | 28.3 ms (25.6-28.9) | 1,000 | 8.78 ms | 12.01 KiB |
| facade | 91.9 µs (87.2-93.4) | 10.36 ms | 11.29 KiB | 25.6 ms (25.5-27.2) | 1,000 | 8.35 ms | 11.95 KiB |
| chain | 87.9 µs (86.6-89.2) | 10.24 ms | 11.29 KiB | 25.5 ms (25.4-26.4) | 1,000 | 8.12 ms | 11.96 KiB |

- **A facade's restart costs its readers what a provider's restart costs direct readers:** one run per reader read it
  alone held (1,000 here, each reader its own arguments), in about the same time; per change afterwards the same.
- **Nothing of the old path is kept:** the heap per reader after the restart is the same in the three modes. What it
  adds over the heap before the restart is a total of about 0.6 to 0.9 MiB whatever the reader count (about 0.65 MiB
  here at 1,000 readers; 0.9 MiB at 500 and 0.66 MiB at 2,000 in a probe outside the bench): what the reload itself leaves
  (compiled code, the reload's records), not something per reader.
- The direct per-read spread (89 to 110 µs) is again the measure's noise: facade and chain do that work and more.

## Followed members (2026-11-29; ERNDL-1242)

What a holder that never looks at a list costs, and what followed members cost an object that has none. Review round
2: A = origin/main `70cfa42bc`, B = rw-1242 `bfff13021` on it. Same machine (slayer, Node 26.11.1), one `heavy.sh bench`
run (bench CPUs 0-7, peak 1-minute load 15.0), A and B alternating; the unread-list bench file copied into A's checkout
for its side. Log: `/tmp/rework/1242/bench-r2.log`.

**The unread list** (`apps/p3/bench/notes-unread-list.ts`: one notebook, Ann watching her list and writing; a client
admitted as session s1's worker holds it without reading `list` (`held`), watches it (`read`) or does not hold it
(`none`); 50 seed notes, then 1,000 more; each mode its own process; round 1's two rounds and this run agree exactly).
Since ERNDL-1177 a list follows each write by keyed statements, so a list's cost per write shows as statements and rows
read, not query runs (0 on both sides):

| mode | statements A | statements B | rows read A | rows read B | bytes to the agent A | B | heap growth A | B | agent's rows A | B |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| none | 3,000 | 3,000 | 1,000 | 1,000 | 0 | 0 | 5.58 MiB | 5.58 MiB | none | none |
| held | 4,000 | 3,000 | 2,000 | 1,000 | 294,914 | 0 | 10.57 MiB | 5.59 MiB | 1,050 | none |
| read | 4,000 | 4,000 | 2,000 | 2,000 | 294,914 | 294,914 | 10.57 MiB | 10.36 MiB | 1,050 | 1,050 |

A holder that never reads the list now costs what no holder costs: the agent's list is no read on the server (its
1,000 keyed lookups and rows are gone; the 2,000 other statements are the writes), nothing crosses its link, and the
process grows by Ann's share alone. Watched, it costs what it did (0.2 MiB less heap: the test harness's own watches
now take their frames).

**An object without followed members pays nothing (D134)** (`test/bench/hot-paths.ts`, 170 admitted objects over an
in-memory link, 60 rounds; three runs per side, A B A B A B):

| case | A | B |
| --- | --- | --- |
| hold and release, time | 37.6, 47.9, 44.3 µs | 38.1, 45.5, 37.2 µs |
| hold and release, allocated per object | 50.0, 49.5, 49.7 KiB | 50.0, 50.0, 49.9 KiB |
| re-read, the same decision | 0.6, 0.9, 0.7 µs; 0.7 KiB | 0.7, 0.8, 0.6 µs; 0.7 KiB |
| rebuild, another grant | 20.1, 26.7, 22.3 µs; 33.1-33.4 KiB | 23.0, 27.7, 22.8 µs; 32.6-32.9 KiB |

B's hold and release lies inside A's spread in time and in allocation. Round 2's first run (on `0c089ad50`) had
allocated +0.8 KiB per hold and release (50.6-50.7 against 49.8-49.9); a sampling attribution named the sites, all
gone: a derive's start allocating a start object (its computed state is now the start), readers' state objects (a tag
and a field now), the reader step's race closure (only versions with followed members take it), a `sameIndexes`
closure, iterators over empty follow lists, and per-hold and per-remote-object fields (one `HoldFollows` and one
`ConsumerFollows` field each, shared or made by the first follow; fresh members in a per-hold map, not a field per
subscribed member).

**Review rounds 3 and 4** (Fable's attribution copy of hot-paths' case 1, 200 sampled rounds). Round 3's review
measured +0.22 KiB per hold and release. The proven part was `#ownSteps`' larger suspended frame: 48 registers against
main's 34 (frame 384 B against 272 B, +112 B). It went: the steps only versions with followed members take moved to
`#followedSteps` and the derive check to `#computeDerives` (`#ownSteps` has 32 registers). The other part, about +95 B
at the admission line of the bench, was not the decision's follow: it is still there in round 4, offset by as much less
in the admission's `declare`, which calls that admit callback; an inlining boundary moves the allocation from one side
to the other, and the totals are equal. (Round 4 also has an admission follow its decision only when it got a
reference to a contract with followed members, which a decision without one never needed.) Round 4's run (A =
origin/main `741ea775c`, B = rw-1242 `1fc0e13d2`, ABBA twice in one `heavy.sh bench` run, peak 1-minute load 3.47; log
`/tmp/rework/1242/bench-r4.log`):

| | A | B |
| --- | --- | --- |
| hold and release, allocated per object | 43.4, 43.4, 43.5, 43.4 KiB (mean 43.43) | 43.5, 43.4, 43.3, 43.4 KiB (mean 43.40) |
| hold and release, time | 37.6, 42.5, 42.1, 38.6 µs (mean 40.2) | 37.3, 40.1, 41.0, 36.9 µs (mean 38.8) |

The measured remainder is none: B's allocation is A's within 0.1 KiB in every pair, and its time within A's spread.
The per-function attribution shows no allocation of this item on the path, only inlining shifts (`message` against
`#hold`, a derive's `start` against its `get value`). Review round 5 adds no work on this path (a `try` around a
source's `start`; the given-up flag sits on the wait a reader step of a version with followed members already made),
so it has no run.

**The heap per held object** (`test/bench/hold-heap.ts`, as in "Hold memory"): +0 to +0.05 KiB per object, the
follower count of every source (8 B, D135's one field per source) and one field per hold, remote object and reference
member source.

| Case | A | B |
| --- | --- | --- |
| a local object with a constant member, with its reference | 2.53 KiB | 2.54 KiB |
| the same with one derive | 3.15 KiB | 3.16 KiB |
| the same with a reference to a store | 3.77 KiB | 3.77 KiB |
| the same with one live query of that store | 7.00 KiB | 7.02 KiB |
| a remote object held over a link, no admission | 2.33 KiB (client 2.57) | 2.34 KiB (client 2.58) |
| the same, a constant admission granting two names | 3.16 KiB (client 2.98) | 3.18 KiB (client 3.00) |
| the same, its admission a derive over one reference | 6.77 KiB (client 2.98) | 6.82 KiB (client 3.00) |
| three state members derived from its document | 5.32 KiB (client 3.03) | 5.37 KiB (client 3.06) |
| a local object with one live query every object shares | 4.73 KiB | 4.75 KiB |

## What a worker runs decides a rollout (2026-11-29; ERNDL-1296, D110, D144, D150)

**`test/bench/workers-rollout.ts`** (new), one `heavy.sh bench` run (CPUs 0-7, peak 1-minute load 17.0), three
alternating rounds: A is origin/main `70cfa42bc`, B the branch (`2083ace05`, review round 2). 20 running fixture
workers with 20 worker plugins each (the fixture's notes and 19 generated ones); 20 rollouts per case, the median
(min-max) in ms to the microsecond; the heap after 80 rollouts and two GCs. Node 26.11.1. Values per round, A then B;
log `/tmp/rework/1296/bench/ab-2083ace05.log`.

| Measurement | A: main (`shipped` key) | B: what the worker runs |
| --- | --- | --- |
| rollout of an unchanged set | 0.039 / 0.071 / 0.034 ms (max 0.72-0.91) | 0.062 / 0.091 / 0.046 ms (max 0.84-1.03) |
| rollout with one changed plugin | 5.81 / 7.48 / 5.40 ms (3.9-31.8) | 6.68 / 7.22 / 4.82 ms (3.8-16.9) |
| server heap per idle worker | 83.3 / 83.4 / 83.2 KiB | 86.7 / 86.8 / 86.8 KiB |

- **An unchanged set costs about 20 µs more per rollout across 20 workers, about 1 µs per worker:** each worker takes
  a queued turn (a few promises) and a lookup per plugin (`runsAll`, field by field), where main compared one key
  string. Once per worker per rollout, never per call.
- **A changed plugin:** both sides within the rounds' spread (one reload per worker dominates).
- **Heap: about +3.4 KiB per idle worker.** It is the worker's `runs` map, 20 plugin names and 64-character digests as
  the IPC channel delivered them. It does not grow with rollouts, by construction: each `ready`, `reloaded` and
  `reload_failed` replaces it. The comparison above is after rollouts, where main kept one key string shared by every
  worker (that rollout's); a worker started after the last rollout kept its own key on main (about 1.5 KB at 20
  plugins), so such a worker costs about +1.5 KiB over main. Before its `ready` a starting worker holds what a decision
  reads of its start message's set (D144): its scripts' digests (the server's own strings) and its failed builds by
  identity, never the builds' sources (review round 3).

**Message sizes**, V8-serialized as the IPC channel sends them, computed by the bench from its own shipped scripts
(their real names and digests: `ready` lists every plugin added, `reloaded` one changed). Both sides compute the same
shapes (the bench builds main's message without `runs`), so this is a size, not a measured A/B:

| Message | 1 plugin | 20 plugins |
| --- | --- | --- |
| `ready`: main / with `runs` | 144 / 230 B | 365 / 1,926 B |
| `reloaded`: main / with `runs` | 140 / 226 B | 140 / 1,701 B |
| the `reload` request it answers | 1,925 B | 38,125 B |

About 78 bytes per plugin on `ready` and `reloaded` (5.3x at 20 plugins), once per worker per start and reload, on the
IPC channel only; a reply stays about 4 % of the request it answers. Nothing on the client links changes.

## Ticks in remote contracts (2026-11-29; ERNDL-1304, D149, D153)

What admission, binding and declaration cost with ticks (a decision's names read as closures of ticks, the granted set
holding the ticks and the members they give, `bound` indexing ticks and given members) against main's grantable
members and flags. Review round 4, one `heavy.sh bench` run (D84): main `ec4f8c0e3` (its `test/bench/*.ts` as they are
there, granting member names and flags, plus main-API copies of the two benches this range adds and of `hot-paths.ts`'
rebuild wait: flags where the branch has ticks of their own, grantable methods where it has ticks giving them, and
where the branch lists `admin` main lists the 100 flags it stands for), branch `5b8a4fa1a` (`hot-paths.ts`' and
`hold-heap.ts`' thing gives `add` through the tick `adder`, `history` through `historian`, `export` a tick of its own).
Bench CPUs 0-7, Node 26.11.1, peak 1-minute load 5.5; `hot-paths.ts` and `admission-names.ts` three runs per tree, the
trees alternating, the medians (each run's figures in `/tmp/rework/1304/r4/bench/ab.log`); the rest one run per tree.

| Bench | Case | main | branch |
| --- | --- | --- | --- |
| hot-paths (170 objects over a link) | hold and release | 40.4 µs (40.1-41.6), 49.6-49.9 KiB | 36.3 µs (36.2-39.7), 49.6-50.1 KiB |
| hot-paths | re-read, the same decision | 0.7 µs (0.7-0.9), 0.6-0.7 KiB | 0.7 µs (0.6-1.1), 0.7 KiB |
| hot-paths | rebuild, another grant | 21.4 µs (19.3-21.7), 32.3-32.4 KiB | 22.1 µs (18.2-22.7), 32.7-32.8 KiB |
| admission-names (100 objects, one host) | 43 ticks (main: flags), re-read of the same 31 names | 0.73 µs (0.72-1.05) | 0.91 µs (0.76-0.98) |
| admission-names | 43 ticks, 31 names, one changed (all rebuilt) | 19.74 µs (18.64-20.25) | 18.37 µs (17.14-19.24) |
| admission-names | 4,096 ticks, a name never granted before (all rebuilt) | 16.46 µs (15.43-16.54) | 15.54 µs (15.19-15.60) |
| admission-names | 100 ticks, everything re-read (branch: `admin` giving the other 99; main: the 100 flags) | 4.01 µs (3.99-5.23) | 0.41 µs (0.40-0.50) |
| admission-names | 100 ticks, everything and one alternating (all rebuilt) | 28.24 µs (27.90-36.15) | 21.11 µs (19.63-22.09) |
| hold-heap | a remote object held over a link, no admission: server, client | 2.34, 2.58 KiB | 2.35, 2.58 KiB |
| hold-heap | the same, a constant admission granting two names (branch: a tick and a tick of its own) | 3.18, 3.00 KiB | 3.20, 3.00 KiB |
| hold-heap | the same, its admission a derive over one reference | 6.81, 3.00 KiB | 6.83, 3.00 KiB |
| state-binding | same host / over a link: get and release | 5.05 / 5.66 µs, 2,624 / 3,583 B | 5.15 / 5.82 µs, 2,602 / 3,649 B |
| state-binding | over a link: rebound (loading, bound) | 4.14 µs, 6,901 B | 4.24 µs, 6,903 B |
| contract-declare (cold) | declare: 40 methods, 20 ticks (main: 40 grantable methods, 20 flags) | 89.9 µs, 22.7 KiB kept | 107.9 µs, 29.1 KiB kept |
| contract-declare (cold) | ten versions on it (branch: a rename, a moved method and a new tick each; main: a changed result and a new method each) | 404 µs, 66.6 KiB kept | 533 µs, 130.6 KiB kept |

- **Admission is unchanged in time** where the branch lists what main listed (43 and 4,096 ticks of their own): a
  decision reads its listed ticks as an OR of precomputed closure masks up to 60 ticks (an equal re-read compares two
  numbers), and above 60 compares the listed names, sorted and once each, as main compared them. The 43-tick re-read
  differs by noise across runs: the branch's median is above main's here (0.91 vs 0.73 µs) and was below it in round 2
  (0.99 vs 1.06), on the same bit path. Where a tick gives many (`admin` giving 99), the branch lists one name where
  main listed 100: an equal re-read sorts one name (0.41 vs 4.01 µs); only another listing expands closures, and the
  same names with other admission data keep the last granted set (rounds 3 and 4).
- **Held memory is equal** (hold-heap within 0.02 KiB). The rebuild allocates 32.7-32.8 against 32.3-32.4 KiB per
  object (+0.3-0.4 KiB) in the valid timed runs (peak 1-minute load 5.5), both trees now waiting alike (the server's
  rebuild count, then one shared predicate: round 4, as the polling had waited on different set sizes); the time is
  equal and nothing of it is held (accepted, D204). By the code, a rebuild over the link allocates more where the
  granted set holds the tick besides its members: one more index in the `bound` the provider writes, in the list the
  consumer decodes and in the names it maps them to, and one more field in a decision (`listed`), some 50-100 B per
  object; the rest is not attributed (no valid listing of the allocations was taken: an attribution run after this
  bench exceeded heavy.sh's load limit and is not evidence).
- **The wire:** a `bound` of that grant carries three indexes instead of two (`add`, `adder`, `export` in the version's
  sorted grants): one more byte in the binary codec. An older consumer's names (`grantedAt`) are read once per version
  and grant and kept weakly by the history's images; a binding of the current version takes the granted set as it is.
- `state-binding` has no admission; single runs.
- **Declaration is cold, once per load** (`contract-declare.ts`): 18 µs and 6.4 KiB more per contract of 20 ticks than
  main's flags (each tick's closure and the members it gives, the version's tick names and grants, the history's record
  of which members ticks give). Ten versions of tick edits take 533 µs and keep 10.2 KiB per added version (main's
  column does other work, a member edit per version, 4.4 KiB, and is there for scale): each version keeps its ticks
  with their closures and its step (the previous version's ticks mapped to its own); an older version's images are
  composed only when a stored row or an older consumer asks for it (round 3: round 2 composed every older version's
  images at every `evolve`, quadratic in the history's length, 762 µs and 13.2 KiB per added version).
## A base change answers restart needed (2026-11-29; ERNDL-1294, D129, D130, D136, D154, D172, D179, D191, D207)


## A base change answers restart needed (2026-11-29; ERNDL-1294, D129, D130, D136, D154, D172)
An apply rebuilds no base: it answers the changed base files (`restartNeeded`); it first reads and hashes every file the
watcher tracks (in 64 KiB steps, ended by a read of nothing or by a short read once the size `fstat` gave is in) and
lists every tracked directory, so every save completed before it counts, without trusting a timestamp (D136, D172, D179;
one hash per reader, contents read at most 8 at once, D154); a plugin's published files are encoded once and shared by
the sets kept; the scan of the server's own code runs in the base child (`design.md` §21, §23; decision "A base change
answers restart needed"). A = this change (`67f0b11e3`: every build discovering again, D191, each discovery call through
the watcher's limiter, D207), B = origin/main
`ec4f8c0e3`; the same `test/bench/surfaces.ts` on both sides (copied into a worktree of B; feature detection for the
surface's signature and where `nodeBaseInputs` lives), alternating A and B over 4 rounds, each a process of its own with
`--expose-gc --no-flush-bytecode`. A server host with the web surface over a root of 20 web plugins (each about 4 KB of
script); the page base is example 56's page entry (React, react-dom, Chord's page), kept by using its `start`, its
inputs recorded with `watchBase` (251 files outside `node_modules`, about 2.4 MiB; the 10 under `node_modules` are not
recorded). The read-all rows record 1,000 and 3,000 base files (20 directories) on a component without plugins. The
asset rows: one web plugin whose build read a 10 MiB WebAssembly file, no-op applies, and the longest gap of a
setImmediate chain during each. The heap row: a watcher given one facet's build of 10,000 files, heap after a GC, the
build's inputs kept alive (and flat strings, as esbuild's metafile gives them) as the plugins component keeps its latest
build. Medians of the rounds (range in brackets). slayer, Node 24.4.1, source layout, through `heavy.sh bench` (CPUs
0-7, peak 1-minute load 3.56).

| Measurement | A | B |
| --- | --- | --- |
| apply, nothing changed (A: it reads every tracked path, discovers again, answers the base) | 9.07 ms (8.89-9.10) | 0.034 ms (0.034-0.035) |
| apply after one web plugin's edit, cold | 11.07 ms (10.54-11.65) | 4.92 ms (4.89-5.00) |
| apply after one web plugin's edit, warm | 10.18 ms (10.12-11.02) | 3.13 ms (3.11-3.29) |
| apply after a page-base edit, cold (A: the files named) | 11.31 ms (10.76-12.29) | 0.064 ms (0.062-0.066) |
| apply after a page-base edit, warm | 8.77 ms (8.53-9.10) | 0.044 ms (0.038-0.046) |
| apply, nothing changed, 1,000 base files recorded | 18.31 ms (17.08-19.02) | 0.003 ms |
| apply, nothing changed, 3,000 base files recorded | 62.90 ms (62.00-63.82) | 0.003 ms |
| `changedBase` alone, 1,000 / 3,000 base files (A only) | 17.92 / 62.47 ms | — |
| apply, nothing changed, a plugin's 10 MiB asset tracked | 7.35 ms (7.31-7.71) | 0.004 ms |
| longest event-loop turn during that apply | 0.058 ms (0.055-0.078) | 0.000 ms |
| heap kept per file of a facet's build (10,000 files) | 135 B (135-135) | 33 B |
| heap kept per file once the facet is forgotten | 1 B | -1 B |
| heap after a GC, after 1 / 10 / 50 plugin edits | 21.85 / 21.95 / 22.07 MiB | 21.46 / 21.76 / 21.95 MiB |
| `arrayBuffers`, after 1 / 10 / 50 plugin edits | 1.16 / 1.31 / 1.32 MiB | 4.05 / 4.34 / 4.36 MiB |
| scan of example 53's start script, cold | 285 ms (281-297) | 183 ms (181-191) |
| scan, warm | 277 ms (276-278) | 160 ms (157-163) |
| files the scan records | 311 | 307 |
| server RSS growth after 1 scan (the kit's one per start) | 2.17 MiB (1.89-2.57) | 22.09 MiB (21.50-24.82) |
| server RSS growth after 5 scans | 2.41 MiB | 23.58 MiB |
| server heap growth after 5 scans, after a GC | 0.24 MiB | 0.63 MiB |

- **Reading every tracked path** is what an apply now costs on top: each tracked file opened, checked, read and hashed
  (SHA-256) in 64 KiB steps through the 8-descriptor limiter, each tracked directory listed: about 21 µs per file (1,000
  files 18.3 ms, 3,000 files 62.9 ms, the pages cached; a small file is one read, its end the short read once its size
  is in). A large file costs about 0.7 ms per MiB (the 10 MiB asset 7.2 ms) and never holds the event loop for its hash:
  the longest turn during that apply was 0.06 ms (one whole-file hash of 10 MiB is about 5.5 ms in one turn). The no-op
  apply with the page grows from 0.034 to 9.07 ms (251 base files, the 20 plugins' files and directories, and their
  discovery again, about 1.5 ms of it); the apply after a plugin edit by about 7 ms. It buys the rule that an apply sees
  every save completed before it, whatever events arrived and whatever the file system's timestamps say (D172: the stat
  sweep that came first cost about 3.8 µs per path but trusted timestamps, and four review rounds found bugs in that
  logic; rejected too, waiting one poll phase, exact on Linux only and blind to lost events). An apply is a person's or
  an agent's action that already builds (3 to 100 ms per plugin), not a hot path. Nothing under `node_modules` or `.git`
  is read: a build's files there, base paths given there and those directories in a tree are never tracked (a dependency
  changes by an install). Memory: about 100 B per tracked file a build used (135 B against main's 33 B for the facet's
  record alone: one entry with its reader and hash, the path and hash strings shared with the build), released with the
  facet (1 B: back to where it was).
- **Discovery at every build** (D191): a build (an apply's, a reload's) runs discovery again in full but over
  installed roots and takes its result, instead of tracking what discovery read. Measured once through `heavy.sh
  bench` (`/tmp/rework/1294/work/design-b/measure.ts`, today's `discoverPlugins`, 41 warm runs, peak load 3.18): p3's
  plugin root (19 plugins) 1.94 ms (1.78-3.09), p2's built-in root (48 plugins) 4.24 ms (4.07-5.23), a root of 100
  directory plugins 7.96 ms (7.62-9.09); a first discovery 5.2 to 9.0 ms; comparing two results by value 0.01 to
  0.07 ms. The apply rows above include it for the bench's 20 plugins (about 1.5 ms of the no-op apply). Each of its
  calls takes a descriptor of the watcher's limiter (D207: the sweep's rules for discovery, ending at the close): the
  no-op apply with the page is 9.07 ms against round 9's 9.09 ms without the limiter, so the admission costs nothing
  measurable (one promise per call, the discovery's calls sequential).
- **Published sets:** each set B kept encoded every plugin's script, stylesheet and the combined file again; A encodes
  a plugin's files once and shares them across the four kept sets, so `arrayBuffers` holds about 3 MiB less for 20
  plugins (it scales with the plugins times the sets kept).
- **The scan** runs in the base child because it must end at the close (ERNDL-1243 round 2, must 3; D130): a scan in
  the server's process cannot be interrupted while a read is blocked. It also keeps about 20 MiB of resident memory out
  of the server for its life (the kit scans once per start: the one-scan row). It costs about 100-120 ms more in the
  source layout (a Node process starting and type-stripping Chord's scan code; an installed app's child loads built
  files), once per start, after the bases are built, off every request's path (`app.baseWatched`). A scans four more
  files (`node-base.ts`, `base-process.ts`, `fingerprints.ts` and `content-reads.ts`, Chord's own, now in the start
  script's graph).

## Lists over an ordered source (2026-11-30; ERNDL-1317, D231, D232)

A list over a reference's ordered member keeps a window over rows a provider holds in memory: a change reaches it as
splices clipped to the window, `more` reads the rows behind the end at its call. Measured against a list over a named
query on the same rows (the SQL list, design §11 "Lists"), and the SQL list against origin/main after the shared code
moved (`list-ops.ts`, the generic reader, `list-lifecycle.ts`). After review rounds 1-3 (D241, D250, D254): the source
reads a change's ops once, touching splices as one and no-op ones dropped, and each window walks the splices only as
far as the sorted rows can still reach it. slayer, Node 24.4.1, source layout, `heavy.sh bench` (bench CPUs 0-7, peak
1-minute load 14.19, other work on the test CPUs); log `/tmp/rework/ordered/r4/bench.log` (earlier rounds:
`/tmp/rework/ordered/r3/bench.log`, `r2/bench.log`, `bench.log`, `bench-listheap.log`).

**`test/bench/ordered-list.ts ordered|sql 2000 30`**: 2,000 rows by name, 30 lists (one object each) of a first page of
50 and two more pages (150 rows loaded), each watched by a listener that takes every frame, on one host (no link: the
numbers are the list's own work and the frame's delivery to a same-host watch). `ordered`: the rows in an in-memory
index that tells each change as one splice (its array copy included in the change); `sql`: the same rows in a SQLite
`:memory:` table read by a named query, each change a write. Medians of 200 rounds after 20; the median of 5 runs
alternating the modes (min-max over the runs); rounds 3, 2 and 1's medians in brackets.

| | ordered | SQL list |
| --- | --- | --- |
| `more` (one page of 50, the call to its resolution) | 22.9 µs (21.4-24.5) [24.0, 22.6, 23.8] | 85.7 µs (84.2-89.6) [83.8, 84.8, 86.6] |
| a row put in and taken out in front of every window, per affected screen, frame delivered | 1.4 µs (1.3-1.8) [1.3, 1.3, 1.5] | 6.0 µs (5.6-6.5) [5.9, 5.9, 6.0] |
| a row put in and taken out behind every window, until the host is idle (all 30 lists) | 6.3 µs (6.3-8.3) [6.3, 6.4, 7.7] | 76.1 µs (75.0-80.9) [75.7, 75.2, 76.5] |
| frames for a change behind every window | 0 | 0 |
| heap one more list object adds (150 rows loaded) | 24.9 KiB [24.9, 24.9, 24.8] | 106.8 KiB (105.6-106.8) [106.8, 105.6, 106.8] |

x-lists' estimate for this mechanism (`/tmp/rework/lists-q1/report.md` §4.1: about 0.18 ms per affected screen with the
frame's encode and link delivery, `more` about 0.1 ms) is met by a wide margin on the list's own work. The timed change
behind every window (one op) copies no row in any window and sends no frame; a change whose rows a run of several ops
brought adds one slice of those rows at the source, shared by every window, and none when it falls back to whole rows
(D263). The cost guards in `ordered-list.test.ts`, `ordered-window.test.ts` and `ordered-source.test.ts` count:
- `chord.ordered.rows_copied` (the windows' copies): 0 for a change behind every window, 30 × 51 for a row in front of
  30 windows of 50;
- the source's slices of the new rows: one per run several ops brought, whatever the lists (8 lists, two such runs:
  two slices), none for one op's rows, none for a change that falls back to whole rows;
- the op visits: the source reads a change's ops once;
- the splices a window visits, of a change a real source read, for ten windows: a run of 62 single-row removals behind
  them, 1 each (620 in round 3); 62 no-op splices, none (620); 62 single-row inserts past the end before a removal, at
  most 2 each (630);
- the comparisons: a run of 62 rows put in at the windows' end costs each one comparison.

The time left for a change behind every window is the index's own array copy and each window's one splice. It went
from 7.7 to 6.4 µs in round 2 (the splices read once at the source instead of in every window); rounds 3 and 4's walk
and reading (D250, D254) moved nothing beyond the runs' spread: the benchmark's changes are one splice each, which
reads as before. A list's heap is its window's row array (references to the source's rows, which the provider holds
once for every list) and its end; the SQL list keeps its window's stored rows, their keys, decoded rows and the read's
registration.

**`test/bench/list-heap.ts 1000 1|35`** (the SQL list; A = origin/main `2786a5989`, B = this branch, the same file on
both sides, fixed here to watch a list before reading it: since ERNDL-1242 a list nobody follows has no value; three
rounds alternating A and B):

| loaded × lists | a message, A | a message, B | heap per list A / B |
| --- | --- | --- | --- |
| 1,000 × 1 | 37 µs (37-47) | 42 µs (37-47) | one sample per run: 1,023.5 / 991.9 to 1,030.6 KiB |
| 1,000 × 35 | 427 µs (427-428) | 429 µs (426-436) | 479.5 / 479.8 KiB |

The SQL list is unchanged against main (round 3: 424 against 435 µs; round 2: 431 against 428; round 1: 428 against
426; 479.5 against 479.7-479.8 KiB in each). 0.3 KiB more per list at 35 lists, where 30 lists are averaged (the
window's object that tells its splices' rows apart, `StoredKeys`, made once per window). The one-list heap is one
sample per run with no warm-up list to subtract, too noisy to compare (990.7 to 1,030.6 KiB over the rounds).

## Messages in a language (2026-11-30; ERNDL-1320, D281, D282, D286)

Script: `test/bench/messages.ts`, run from `packages/chord` with
`node --conditions=source --experimental-strip-types --expose-gc test/bench/messages.ts` through `heavy.sh bench`
(Node 24.4.1, Intel Core i9-13900, pinned to CPUs 0-7, peak 1-minute load 4.89). A German language over a host's
composed catalogs (the plugin's own and a partial override pack); per case 2,000 warm runs, then 7 bursts of 10,000,
the median µs per run (min-max). A = origin/main `de5344be5` (the same script; it has no `renderMessage`, so those rows
are skipped), B = rw-1320 `301c05f08` (review round 2).

| case | A | B |
| --- | --- | --- |
| `t.render`: a text | 0.098 (0.088-0.252) | 0.088 (0.077-0.181) |
| `t.render`: a function with `formatTime`, constant options (notes' `written`) | 35.457 (34.917-36.002) | 1.191 (1.110-1.228) |
| `t.render`: a key the override lacks (the plugin's own catalog) | 0.057 (0.056-0.436) | 0.085 (0.058-0.110) |
| `renderMessage`: a text | | 0.052 (0.047-0.069) |
| `renderMessage`: a function with `formatTime`, constant options | | 1.142 (1.141-1.157) |
| `renderMessage`: a key the override lacks | | 0.065 (0.064-0.077) |
| `formatTime`, constant options, in the language | 34.928 (34.440-70.783) | 0.969 (0.964-0.995) |
| `formatTime`, an options literal per call, in the language | 29.580 (29.329-30.412) | 36.323 (35.560-36.761) |
| `composeTranslations`: 64 plugins in 2 locales and a pack | 97.657 (97.578-99.889) | 100.258 (100.156-100.395) |

- A message whose function formats a time with options costs about 1 µs instead of 35: the formatter is kept per
  language and options object (a 50-note page's authors: about 60 µs a render instead of 1.8 ms).
- `renderMessage` is the bound `t.render` over the same declaration: the text and fallback rows of both are
  sub-microsecond (a few hundredths of a µs apart, their spreads overlapping or not); the formatted rows overlap.
- Composing the index costs 2.6 µs more for 64 namespaces (about 40 ns each: the declaration kept in a map, read off
  the entry in the same pass; round 1's rebuilt own catalogs walked a contribution once per namespace).
- **An options literal per call is about 7 µs slower than before** (36.3 against 29.6 µs): each call makes its
  formatter as before and also files it in the language's `WeakMap` under a key that dies with the call (an ephemeron
  entry the collector processes). This is the case the docs tell callers to avoid (declare options once as a
  constant, 1 µs); a cache by the options' content would compare them by serializing them, which the code rules refuse
  (accepted, D286).

## Cached tables (ERNDL-1354, ERNDL-1380, ERNDL-1382, ERNDL-1390)

`test/bench/cache.ts`: a links table of the things layer's shape (UUID workspaces and things, a path, a sort), cached
with the access model's indexes (by workspace, by thing, under a path, ordered by sort per workspace). Per run: the load
of every row (ms) and the heap it holds per row; one `updateWhere` of a workspace's rows (the whole commit, µs per row);
single keyed updates moving a row in its ordered index (µs per commit); the counters `chord.cache.read_back` and
`chord.cache.bytes_moved`. ERNDL-1380 added: the heap an index takes per row over entries of one row each and of two
rows each (a marks table keyed by row and mark, indexed by row, against the same cache with no index); and a workspaces
table of the World's shape (50,000 rows: 50 homes, 500 projects, sessions under them; UUID ids, paths of ids,
millisecond timestamps, a JSON summary) with the World's four indexes, cached whole and as the owner's records through
`map` (the sidebar's fields, timestamps in seconds, kind, attention and author interned). ERNDL-1382 added `parts` (the
links row's heap part by part, each spec adding one part) and `costs` (an update without a cache, the whole uncached
commit; with the cache but no ordered index; and with the bench's spec: keeping the cache current per row, and the
ordered index's share amortized over this workload's moves, derived from the medians); the first line of a run names the
commit measured. Run through `heavy.sh bench`:

```
node --conditions=source --experimental-strip-types --expose-gc test/bench/cache.ts [rows] [batch] [extra]
```

Targets, re-stated per part by ERNDL-1382 (they were one total each: at most 300 bytes per cached row of the things
layer's tables, and an update's read-back and adoption at most 5 µs per row; a row's shape and indexes vary, so one
total says nothing about a part, and both were missed). Each part's figure below is the fixed code's measured one,
with what it holds; a change that raises one is a regression the bench names. Where a figure is this bench's workload
rather than the part's own (the prefix index, the update's two shares), its row says so. The UUID's, the interner
entry's and the strings' figures are primitives measured alone (`/tmp/rework/1382/bench/D-primitives-e01162746.log`):

| part | measured (ERNDL-1382, run D below) | why it costs that |
| --- | --- | --- |
| the key of two columns, one an id held by that row only | 264 B a row | the row object, the id's own text (62 B for a UUID), the composite key's short text and its slot in the rows map, the id's interner entry (85 B: its number and holder count, shared by every holder of the value) |
| each further column | its slot (8 B) and its value: a text column's own string unless interned (40 B for 11 characters, 64 B for 40) | a row holds its values |
| an index entry shared by many rows | 29 B a row | a slot in the entry's `Map` |
| a one-row index entry | 77 B a row | a `OneRow` (its key and row) and its slot in the index: no allocation per read, since the rules read entries on hot paths and an entry made per read would be steady young-generation garbage |
| a prefix index | per prefix the row is under: a slot in a shared entry (29 B), or a one-row entry (77 B) where the prefix is the row's alone | its column is interned, which saves the row's own copy of the value only where rows share it; here +10 B a row: two shared entries (`pi/`, `pi/<workspace>/`, of 1,000 rows or more) less the row's own 64 B path; a row whose path is its alone (a World session's) pays a one-row entry and saves nothing |
| an ordered index | 11 B a row | a slot in the entry's array |
| keeping the cache current in an update | 5.90 µs a row (three indexes; derived) | all the cache adds to an `updateWhere` of 1,000 rows: the key selection, the read-back (one statement per table), decoding, interning, recording the group's overlay, filing in each index; the whole uncached commit, 1.45 µs a row, is outside it. The overlay is recorded for a later step of the same group even when none follows: recording it only when one reads it was considered and not taken (up to about 0.7 µs a row, an estimate from the profile), since it changes when the overlay is built |
| the ordered index's share of an update | 2.08 µs a row, 8.4 ns a slot moved (derived; amortized over this workload's 248 slots a row) | the entry's array shifts the slots between a row's old and new places; the figure also holds the index's routing, its search for the places and the slot's replacement: this workload's cost, not a copy's alone |
| the load of 2,000,000 rows | 6,884 ms, 487 B a row (about 974 MB) | every row read in key order, 1,000 a statement, in one turn of the commit queue; lower a row than at 200,000 rows (518 B), likely where the maps' and arrays' doubling growth lands; not broken down |

One run each, slayer, Node 24.4.1 (`/home/badlogic/node-v24.4.1-linux-x64`, put first on `PATH` by the runs' shell;
the logs, made before the bench printed its Node version, do not show it), source layout, `heavy.sh bench` (CPUs 0-7;
peak 1-minute load 14.8 and 17.6, under the limit of 24): A = main `dd3e229c1` (logs
`/tmp/rework/1380/bench/main-dd3e229c1.log`; arguments `200000 1000 entries,whole`: `map` absent, so no records
row), B = rw-1380 `8651d6e7f`, landed as `428ab8d4d` (`/tmp/rework/1380/bench/rw-1380-8651d6e7f.log`; no
arguments: 200,000 links rows, batches of 1,000, every section). Times are medians of 50 rounds (min-max).

| measure | target | A (main) | B (ERNDL-1380) |
| --- | --- | --- | --- |
| heap per cached links row (200,000 rows) | ≤ 300 B | 703 B (missed) | 518 B (missed) |
| `updateWhere` of 1,000 rows, per row | ≤ 5 µs | 17.32 µs (15.85-20.96; missed) | 17.52 µs (15.75-20.18; missed) |
| keyed update moving a row, per commit | – | 89.61 µs (74.35-367.56) | 80.61 µs (73.80-191.20) |
| load of 200,000 rows | reported | 596 ms | 591 ms |
| an index's entries of one row each, per row | – | 261 B | 77 B |
| an index's entries of two rows each, per row | – | 130 B | 110 B |
| World workspaces cached whole, per row (50,000) | – | 1,591 B | 1,224 B |
| World workspaces as records through `map`, per row | – | – | 945 B |
| load of 2,000,000 rows (ms, heap) | reported | not run | not run (ERNDL-1382 ran it: below) |

- An entry of one row (a `OneRow`: its key and row) costs 77 B a row with its slot in the index, against 261 B as a
  `Map` each; entries of two rows lose their wrapper object (130 to 110 B). The links row's drop (703 to 518 B, 185 B)
  matches what its index by thing saves (its only index of one-row entries: 261 to 77 B, 184 B), an inference from the
  two measurements. The whole World row's drop (1,591 to 1,224 B) likely has the same cause (each session's own path
  opens a one-row entry in both prefix indexes); not broken down by this run.
- The World's records hold 945 B a row, 279 B less than the whole row: the routed fields (key, parent, kind, path) and
  the interned enums and the summary's `turns` stay; the name, flags, made-at, order, summary version and the rest of
  the summary go. How the 945 B divide between the records and the four indexes was not measured in this run.
- **Both totals were missed, before and after this change** (518 B against 300 B a row, 17.5 µs against 5 µs an
  update row). [ERNDL-1382 Chord: cached rows and updates miss their
  targets](https://linear.app/earendil/issue/ERNDL-1382) broke them down, fixed the update's waste and re-stated the
  targets per part (above).
- The World's prototype measured its own shape (deeper paths, names; its page gives 1,747 B for a workspaces row); this
  bench's shape is smaller, so its whole-row figure is not that one.

**ERNDL-1382's fixes** (F1: ordered moves by a loop, not `copyWithin`, which V8 runs on its generic path; F3: a
commit's changed keys read back by one statement per table, bound as one JSON array; F4: a change's key computed
once). One run each, slayer, Node 24.4.1, source layout, `heavy.sh bench` (CPUs 0-7, peak 1-minute load 3.6 and 13.8),
200,000 links rows, batches of 1,000, every section; each log's first line names its commit: C = main `abd4511f4`
(`/tmp/rework/1382/bench/final/main-abd4511f4.log`), D = rw-1382 `8dae136d8`, landed as `fd40ff42c`
(`/tmp/rework/1382/bench/final/rw-1382-8dae136d8.log`). Times are medians (min-max).

| measure | C (main) | D (ERNDL-1382) |
| --- | --- | --- |
| heap per cached links row (the activation) | 516 B | 518 B |
| `parts`, a load of its own: the key's columns / + other columns / + shared entries / + one-row entries / + prefix / + ordered | 264 / 392 / 421 / 497 / 507 / 518 B | 264 / 392 / 421 / 497 / 507 / 518 B |
| `updateWhere` of 1,000 rows, per row | 16.28 µs (15.15-19.72) | 8.68 µs (7.70-11.28) |
| the same in `costs`: no cache (the whole uncached commit) / without the ordered index / the bench's spec | 1.46 / 8.53 / 17.71 µs | 1.45 / 7.35 / 9.43 µs |
| keeping the cache current, per row (derived) | 7.07 µs | 5.90 µs |
| the ordered index's share, per row (derived; amortized over the slots moved) | 9.18 µs, 36.7 ns a slot (250 a row) | 2.08 µs, 8.4 ns a slot (248 a row) |
| keyed update moving a row, per commit | 83.99 µs (74.93-286.85) | 55.49 µs (46.83-120.72) |
| load of 200,000 rows | 541 ms | 549 ms |
| an index's entries of one row each / two each, per row (the index alone) | 77 / 110 B | 77 / 110 B |
| World workspaces cached whole / as records, per row (50,000) | 1,223 / 945 B | 1,223 / 946 B |

- The activation and `parts` are separate loads of the same rows: main's differ by 2 B (516 and 518), D's agree.
- F1 is most of the update's gain: the ordered index's share went from 9.18 to 2.08 µs a row (derived from the `costs`
  medians). F3 and F4 together took keeping the cache current from 7.07 to 5.90 µs a row, one run each (ERNDL-1382's
  prototypes varied by up to 1.3 µs a row between two runs of one commit). The heap is unchanged.
- **Measured, not taken:** an interned value held once kept as its number alone (F2, run
  `/tmp/rework/1382/bench/final/rw-1382-58326b43e.log`): the links row went from 518 to 470 B, 48 B less for each value
  held once, but a value held more than once is then two strings (a map gives no key back, so its second holder's
  string becomes the shared one): the two-rows-each table without its index went from 188 to 216 B a row (a UUID is 62
  B in the primitives run). The interner exists for values an owner's tables share, and almost every interned id is
  shared (a workspace's id is its row's key and its children's parent, a thing's its row's key and its links' thing),
  so it would cost more than it saves.
- F3's first form read 128 keys a statement, a short batch padded with its last key; a Durable Object's SQLite refuses
  the 128 to 256 bound variables that takes, so a commit of two cached rows failed there. Its runs (rw-1382
  `08a3875dc`, `/tmp/rework/1382/bench/final/rw-1382-08a3875dc.log`, and `rw-1382-08a3875dc.INVALID-1.log`, invalid at
  a peak 1-minute load of 32.6) are superseded by D.
- Before F3, one statement and one await per changed key cost about 2 µs a row: 11.6% of 17.21 µs with the bench's spec
  and 26.7% of 7.98 µs without its ordered index, in V8's sampling profiles of main `e01162746`
  (`/tmp/rework/1382/bench/D-profile-base-e01162746-spec6.log` and `-spec7.log`, with their `.stages.txt`; a stage's
  share times its run's median, derived).
- **The load of 2,000,000 rows** (rw-1382 `e1c762262`, landed as `a4789d02d`; a load reads every row, 1,000 a
  statement, and no read-back, so D's read-back leaves it as it was; `heavy.sh bench`, peak 1-minute load 10.6;
  `node --max-old-space-size=8192 … test/bench/cache.ts 2000000 1000 load`, the first three sections only; log
  `/tmp/rework/1382/bench/final/rw-1382-e1c762262-2M.log`): 6,884 ms, 487 B a row (about 974 MB held).

**Archived rows leaving a cache (ERNDL-1390)**, the `archive` section: the World's tables' shapes (workspaces with
their ordered index `recent`, things, links, members, ticks, switches), each with `archivedAt` and a cache keeping
only `archivedAt = 0` (the flag not cached). The proof's largest project, 10,188 sessions of 12 rows each (122,256
rows), is archived by one commit of a bulk `updateWhere` per table, beside 122,256 live rows of another project, and
unarchived by the same update back to 0; 3 rounds. One run, slayer, Node 24.4.1, source layout, `heavy.sh bench`
(CPUs 0-7, peak 1-minute load 13.8), rw-1390 `759795d23` (log `/tmp/rework/1390/bench/rw-1390-759795d23.log`, its
first line naming the commit and Node; `test/bench/cache.ts 200000 1000 archive`).

| round | archive commit | a keyed write behind it waited | unarchive commit | a keyed write behind it waited |
| --- | --- | --- | --- | --- |
| 1 | 753 ms | 752 ms | 732 ms | 731 ms |
| 2 | 684 ms | 683 ms | 744 ms | 742 ms |
| 3 | 742 ms | 741 ms | 834 ms | 833 ms |

- One archive of the largest project takes 0.68-0.75 s in one commit, about 6 µs a row (read-back, adoption, the
  ordered index's 10,188 splices moving 198 MB of slots), and a write queued behind it waits that long: the store's
  queue is held for the commit. Unarchiving takes 0.73-0.83 s.
- Each archive lets go of 122,256 rows and 30,567 interned values (61,141 to 30,574), 20.5-26.3 MB of heap after
  collection (about 170-215 B a row); unarchiving takes them back.
- An earlier run without the ordered index (rw-1390 `1f5b88462`, `/tmp/rework/1390/bench/rw-1390-1f5b88462.log`:
  0.67-0.74 s) is superseded: the World's workspaces have that index.
- Chord's part only: the World's own apply on top of the commit is ERNDL-1379's to measure.

## A read naming many keys (2026-12-02; ERNDL-1403)

Each page of a paged read binds its condition's `inArray` lists again: SQLite parses the JSON array and builds and
sorts its `IN` list at every run of the statement. `rows()` now reads pages of `max(100, listed)` rows (design §10), so
a list of n values is bound at most ⌈rows / n⌉ times: at most n + rows values (a bound on binding, not on a page's
time: a page prefetches up to `max(100, n) + 1` rows). Counted with a SQLite facade that adds up the elements of every
JSON array bound to a `json_each(?)` placeholder (`test/sqlite/helpers.ts`' `listCounting`; the tests in
`test/store/table-handle.test.ts` and `test/documents/transaction.test.ts`), `inArray` over the table's leading key
column, 3 rows a key:

| Read | Pages before → after | Values bound before (n × p) → after |
| --- | --- | --- |
| 1,000 keys, 3,000 rows, `rows()` | 30 → 3 | 30,000 → 3,000 |
| 2,000 keys, 6,000 rows, `rows()` | 60 → 3 | 120,000 → 6,000 |
| 4,000 keys, 12,000 rows, `rows()` | 120 → 3 | 480,000 → 12,000 |
| 1,500 keys of one row each, `tx.rows` | 15 → 1 | 22,500 → 1,500 |
| 10 keys of 30 rows (a short list: pages of 100, unchanged) | 3 → 3 | 30 → 30 |

**`test/bench/store.ts`**, (e) other costs: a list of 10,000 keys of 3 rows each read through `rows()` (3 pages, 30,000
values bound) against the same read in pages of 100 (300 pages, 3 million values bound); its times come from the first
daily run on main.

The same probe found a second cost, not about binding: a page continuing within a key its condition fixes re-reads the
key's rows before the cursor (one key of 3,000 rows in pages of 100: 49,500 rows visited for 3,000 read; a cursor SQLite
seeks: 3,030). That is [ERNDL-1406 Chord: a paged read seeks to its cursor within a fixed key, not re-reading the
key's rows on every page](https://linear.app/earendil/issue/ERNDL-1406).

## Bounds SQLite seeks to (2026-12-02; ERNDL-1406)

A page's cursor and a window's end are row values over the order's leading columns. SQLite tested them row by row in
three cases, re-reading every row of the key before the cursor on every page: an order column fixed by the condition,
a range of the condition on the bound's column, and a list on it. Design §10 says how the statements are written now.
Counted with a SQLite facade that calls a counting function first in the `WHERE` of each own-table select, for every
row its loop reaches (`test/sqlite/helpers.ts`' `visitCounting`; the tests in `test/store/read-plan.test.ts`,
`test/store/table-handle.test.ts` and `test/store/window.test.ts`). "Before" is main's statement (cdb4803db) for the
same rows and pages (100 rows a page, 101 fetched), counted the same way (`/tmp/rework/1406/main-shapes-probe.ts`,
`main-list-probe.ts`, `through-probe.ts`):

| Read | Rows | Rows visited before | After |
| --- | --- | --- | --- |
| one key, pages of 100 (`eq(workspace)`, key order), ascending or descending | 3,000 | 46,529 | 3,029 |
| a window's run through its end within one key | 50 of 3,000 | 3,000 a run | 50 |
| the World's restore (`eq(archivedAt)`, `prefix(pathText)`, ordered by `pathText`), pages of 100 | 3,000 | 46,529 | 3,058 |
| a list of 1,000 keys × 3 rows plus one key of 3,000 rows, pages of 100, ascending / descending | 6,000 | 183,059 / 183,059 | 6,087 / 6,059 |

A page reads one row more than it returns (whether more follow): about one visit a page more. A row value is sought by
its first column and the rest tested, so where the cursor's first column is not unique the cursor's own row is reached
again: about two a page. A cursor from another `where` lying before the condition's own range tests the rows between
once (4,900 rows before a `prefix` range of 51 in the test).

The arms bind each list once a statement, in materialized CTEs, one per list term: two lists (2 keys and 13 values)
over 400 rows in pages of 100 bind 60 values, 15 a page (`test/store/table-handle.test.ts`), as ERNDL-1403 counts.

**`test/bench/store.ts`**, (e) other costs: one key of 10,000 rows through `rows()` (100 pages), and a window's run
through the key's 50th row; its times come from the first daily run on main.

## A list read whole (2026-12-02; ERNDL-1411)

A list read whole (`self.list(name, source)`, design §11 "Lists") is a window that never has an end: over an ordered
member it holds a reference to every row of the source and every change reaches it; over a named query its first run
reads every matching row and it keeps each one stored, keyed and decoded. Its costs per change are a list's (one flat
copy of its rows per change that reached it, the splices' rows; for a SQL list one keyed statement per written row),
but over every row of the source.

**`test/bench/ordered-list.ts whole 10000 30`** and **`whole-sql 10000 30`**: 10,000 rows by name, 30 lists (one
object each) read whole, each watched by a listener that takes every frame, on one host. Measured: each screen's first
value (from `host.get` to its watch's value), a row put in and taken out in front of every list per affected screen
(frame delivered), a row put in and taken out after the last row (every list takes it: until the last screen's frame,
all 30), and the heap one more list object adds. Run from `packages/chord` through `heavy.sh bench`:
`node --conditions=source --experimental-strip-types --expose-gc test/bench/ordered-list.ts whole 10000 30` (and
`whole-sql`); its times come from the first daily run on main.

## Answers past the window (2026-12-03; ERNDL-1477)

A hold's first `bound` goes past the flow-control window (design §3, "A hold's first `bound` is its answer"). What
changes is round trips, not work: no timing bench was run for it (benches run once a day on main).

**Round trips spent waiting for an `ack`**, counted from the frame timelines of perf-open (2026-12-03: p4's page opens
recorded on main 74d028fd6 at a 100 ms round trip; every wait is the third message of a wave arriving one round trip
after the first two) and from the tests that send no ack (`test/remote/provider.test.ts`, "a hold's first bound past the
window"; `hold.test.ts`, "fresh starts and the window"; `relay.test.ts`, "answers through a relay"). The follows' first
rows still wait under the window when the page sends its follows after the binding; with ERNDL-1476's follow sets in the
`hold` they ride the first `bound`:

| Open | Waves past two messages | Waits before | Waits after (follows sent later / in the hold) |
| --- | --- | --- | --- |
| a workspace from the switcher (6 holds, 4 follows) | bindings: bound at 216, 232, 317 ms; first rows: 335, 421, 437 ms | 2 | 1 / 0 |
| a cold deep link (11 holds, 5 follows) | the page's holds, the view's holds, the lists' first rows | 3 | 1 / 0 |
| cold Home (5 holds) | bound at 1,232, 1,239, 1,335 ms | 1 | 0 / 0 |
| five holds bound in five turns, no ack (test) | 5 bounds | 3 (the 3rd, 4th, 5th each after an ack) | 0 |
| three boards held with their follows, no ack (test) | 3 bounds, each with its list's rows | 1 | 0 |

At Mario's 35 ms round trip, with the follow sets in the hold, that is about 70 ms off a workspace open and 105 ms off
a deep link; on mobile data (50 to 100 ms or more) proportionally more.

**What else moves:** a first binding is sent at the end of its turn (a microtask) with the origin's other first
bindings of that turn, after the origin's waiting state (a message more only while state waits), not synchronously in
the turn it bound in: `links.ts`, `relay.ts`, `shared-holds.ts` and `state-binding.ts` time holds to live and may show
that microtask; a burst of holds of live objects is one `bound` and one `ack` instead of one each. A served hold keeps
one field more (whether its first `bound` went: about 8 B, `hold-heap.ts`); a provider side three (the turn's first
bindings, whether their microtask is scheduled, and the function it runs); a relayed hold one (whether a `bound` that
answers it was forwarded downstream). A re-hold's
`rebind` is a bit of the hold's flags byte: no byte more. Pushes are as before: the throttled tab of `relay.ts` folds
its commits exactly as it did. Their numbers come from the first daily run on main.

## One file watcher: rescans stat first, an apply verifies (2026-12-13; ERNDL-1781)

The marks are computed by comparing disk with what runs (decision "One file watcher: changed is what differs from what
runs"). An event asks for a rescan of the tree or directory it concerns, which lists every directory and stats every
entry, and reads a compared file only when its stamp changed or while it is racy; an apply's verify reads every
compared file as the sweep of "A base change answers restart needed" above did (its rows stand for that read: about 21
µs per file, the 64 KiB steps, the event loop's turns). Measured on GitHub Actions runners (2 vCPU; Windows NTFS,
Ubuntu ext4), over `apps/p4/plugins` (1,663 files, 79 directories, 12.1 MB), with a standalone script, not this
package's bench harness; the first run, then the median of runs 2 to 5, in ms:

| | Windows, Node 24 | Windows, Node 26 | Linux, Node 24 | Linux, Node 26 |
| --- | --- | --- | --- | --- |
| list every directory | 4.2 / 2.3 | 1.7 / 1.3 | 1.7 / 1.4 | 2.9 / 1.7 |
| stat every file | 290 (cold, once) / 14 | 11.5 / 11.8 | 8.2 / 7.4 | 7.7 / 6.6 |
| read and hash every file | 72 / 55 | 75 / 45 | 31 / 23 | 43 / 29 |
| a rescan, stat first, nothing changed | 14 / 13 | 8.7 / 9.4 | 9.5 / 7.6 | 7.5 / 9.4 |
| a rescan, stat first, one file changed | 11 / 13 | 7.2 / 9.0 | 7.4 / 7.8 | 9.7 / 9.7 |

- **Stat first** costs a rescan about a third of reading everything (Windows) to a quarter (Linux) and reads nothing
  while nothing changed: a burst of Windows read events (one per file read, with last-access updates on) costs one
  debounced rescan of stats, nothing read.
- **The racy rule** is why a file modified within 5 s of its read is read again by every rescan: a rewrite of the same
  size right after a write kept size, modification time and inode in 19 of 20 tries on Windows and 20 of 20 on Linux.
  It costs one read per such file per rescan for those 5 s.
- **A build's end** asks for a rescan of the targets covering what its view looks at (in practice its root's tree): a
  rescan as in the table, about 10 ms for these plugins, shared by the builds that end while one runs (scans run one at
  a time, and every call waiting meanwhile takes the next one), so an apply's builds add one or two rescans.
- **Memory:** one entry per file under the watched trees (its kind, a stamp string, and the hash of a compared file),
  one set of names per directory; a layout handed out (a build's start) is shared until a commit changes it, and a
  record keeps only its view of it (the names sets and link targets it compares), not the layout.
- The daily bench on main measures applies with this watcher (`test/bench/surfaces.ts`).
