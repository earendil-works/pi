# remote

Remote objects over links (§3 hosts, links, routes, flow control and recovery, §4, §7, §22, W1; decision "Relay flow
control per origin"): both sides of every link of a host, the paths its upstream holds take across links, relayed
holds, the window of `bound` and `state` messages per origin, the call window (none on trusted links, relayed calls
queued per upstream window), events (their window and tickets per origin, decision "Events: fire-and-forget members"),
and (slice 4b) parts made and opened
within each link's limits, compression at the origin, activation chains and revocation from the parent. Apps use them through `host.accept`, `host.connect`,
`host.route` and references; nothing here is exported for apps.

## For Chord's layers (`internal.ts`)

- `HostLink` (one per link: `accept`, `connect` or a route's `resolve`): one `Channel` (handshake, codec, checks,
  heartbeat), a role (`parent`, `child`, `route`), the peer's principal as this host stamps it, a provider side per
  **origin** and one consumer side. Message kinds are directional, so each goes to its side: `hold`, `release`,
  `call`, `abort`, `retry` and `ack` to the provider side of their `origin` (0 when absent; a `hold` makes it, other
  messages for an origin without one are ignored), `closed { origin }` ends that provider side; `bound`, `state`,
  `failed`, `loading`, `result`, `error`, `gone` and `event` to the consumer side; `revoke` to the host, from a parent link only
  (`host.revoke` with this host's own `revokedBy`; anywhere else it is ignored), and so is `principal`, which goes to the
  provider side of its origin. `origin` is honoured only on parent and route links, where a relay's messages arrive; on a child link a message
  carrying one is a protocol error (decision "Origins only from relays"). It announces the host's `callWindow` in its
  `hello` unless it was given as trusted, then none (decision "Call windows only for untrusted links"). A provider side
  (one per origin) goes once it has no holds, no calls, no `bound`/`state` messages and no event tickets in flight; its origin's next hold makes a new one (origins are never reused).
  Closing it, from either end, ends both sides: the provider sides release the peer's holds and abort their calls, the
  consumer side's calls reject and its path tells the holders. It makes the parts this host originates (`part`:
  deflated above 16 KiB with the host's compressor) and opens the parts it owns (`openPart`: within the limits its
  owner gives, inflated in place with the host's compressor). On a host without a compressor the owner decides first
  what it owns (`inflates`: a call's arguments on a bound hold served here, the values of its own known holds' `bound`
  and `state`, the result of a call still waiting; never a part it relays, never one for an unknown id, Q1, never one
  past the wire limit), then inflates those asynchronously one after another within their decoded limit (`inflate`)
  and handles the message again; the channel holds the link's later messages until then, and the link's close cancels
  the inflate at once.
- **Whom a hold acts for** (`ProviderSide`): on a parent link, the hold's `principal` and `incarnation` fields when
  present, else the link's principal and the peer's incarnation; on child and route links always the link's (fields
  ignored: a tab cannot claim to be the owner). Calls carry no principal: a call runs as its hold's caller
  (`ctx.principal`, `ctx.incarnation`). Trust never grants the fields.

  What a host sends in those fields when it holds over a route link (`actingFor`, for `RemoteObject` and
  `RelayedHold`); on a parent link it sends none (the parent ignores them from a child: upward is a boundary, a worker
  that acts for a user towards the server passes the user as data). A relay never passes on the fields it received
  (`HoldRequest` has none): it decides whom the hold acts for once, when it arrives:

  | The reference was made by | `principal` | `incarnation` |
  | --- | --- | --- |
  | `host.get` / `host.hold` | the host's own | this host's |
  | `ctx.get` in a handler | the handler's `ctx.principal` (the caller's) | the handler's `ctx.incarnation` |
  | `self.get` in a remote object | that object's principal | this host's |
  | `self.get` in a local object or a facet | the host's own | this host's |
  | a relayed hold | the arriving hold's principal | the arriving hold's incarnation |

- **Principal updates** (`host.updatePrincipal`, design §4). A hold's `HoldCaller` is read as each of its calls starts, so
  an update sets the principal there alone: in the one caller a child or route link's holds share per provider side
  (`HostLink.actAs`), or in each named hold's own on a parent link (the `principal` message). The provider side then tells
  the route links it relayed those holds to, one `principal` message per link with the holds' ids; one on no link now (its
  route resolving, behind a denial's fence, its link down) is told by its next `hold`. The host's presence lists follow
  (`callersReplaced`). This host's own references (`RemoteObject`) keep their maker's principal.
- **Origins.** An origin is whose work a message is: 0 for the sender's own, or a relay's number for one of its
  downstream origins (a downstream link, and the origin its messages carry), one counter per host (`host.relays`),
  never reused. Messages carry it as `origin` (absent for 0) and answers carry it back.
- `ProviderSide` (one origin of a link: the holds and calls the peer sent for it, by their ids): a message naming an id
  it does not know is ignored (Q1), one reusing a live id is a protocol error, and so are more running calls than this
  side announced in `hello` (N per origin, the host's `callWindow`; none on a trusted link, which no count closes; a
  call on an unknown hold is ignored before it is counted, a relayed call waiting for its upstream window counts). Its table
  has two kinds of entries: `Hold` (served here) and `RelayedHold` (relayed, never hydrated). A call on a pending hold
  is answered `not_ready`, one crossing a `failed` or a removal with the cause its consumer was told; a call sent with
  the indexes of a binding its consumer has not acknowledged a newer `bound` of yet is decoded by them (another
  grant's indexes name other methods; one the new binding lacks fails `forbidden` when not granted, else
  `invalid/member`); an aborted, released or gone
  call gets no reply. While the host closes, its holds are only
  dropped (the host ends the objects itself). It sends with its origin. A hold's `chain` is kept only from a trusted
  link and its stamped `limit` only from a parent link; its decoded limit is the smaller of the link's and the stamped
  one, which a relayed hold carries upstream as `limit`. A call on a relayed hold whose arguments are past the link's
  wire limit, or on a served hold whose arguments are past its limits, is answered `too_large/part` and never
  admitted. Compressed params (on any link) and compressed arguments from a child are protocol errors: params are never
  compressed, and clients never send compressed parts. Holds of a principal being revoked that hold nothing (before the
  publication, refused, relayed and waiting for their link) end with `gone` (`revokeUnbound`).
- **The window** (K = 2, `ProviderSide`; decision "Answers go past the window", design §3's invariants): at most two of
  this host's own `bound` and `state` messages unacknowledged per origin; past it only a turn's first bindings and a
  call's answer, each with the one waiting-state message it sends first (at most two messages per `hold` the consumer
  sent), counted; a relay forwards a downstream hold's first `bound` after its own waiting state, as a call's answer.
  Every other message is control and never waits. The consumer sends `ack` with the origin after applying each. The side
  keeps the sender of every message in flight in order (`local`, or the upstream link a relayed one came from); each
  `ack` answers the oldest: its own frees a slot, a relayed one goes to that upstream link as `ack` with the origin's
  number there. One with nothing in flight is ignored.
  - At the end of a batch, with a slot free and nothing waiting, one `state` message carries an entry per hold the
    batch touched. Otherwise each touched hold's ops join its members' pending queues (`PendingOps` from `delta/`: raw
    ops, folded by the leaf index, past 10,000 only "replace with the current value") and the hold waits.
  - A hold that goes live for the first time answers its `hold` (`answer`): every such hold of the origin in one turn
    goes in one `bound` at the turn's end (a microtask), after the waiting state, past the window. One that goes live
    again, or arrived marked `rebind` by a relay, is a rebinding (`rebind`): now when a slot is free and nothing waits,
    else it waits for a slot. Its snapshot and subscription are taken in one synchronous step when its `bound` is sent
    (race 2).
  - When an `ack` frees a slot: waiting state goes out as one `state` message (each waiting member's pending ops encoded
    once, or `[["r", value]]` after an overflow), waiting rebindings as one `bound` with every waiting hold; when both
    wait they take turns, state first, so neither a hold that keeps changing nor a stream of rebindings starves the
    other.
  - A hold whose object leaves `live` while its `bound` waits goes back to pending.
- **Events** (decision "Events: fire-and-forget members"): at the host's event flush each served hold's tap hands its
  entries to its provider side (`queueEvent`). It admits an entry only while this host's event window has room
  (`eventWindow` of its own messages unacknowledged; the window cannot change during a flush): else the entry is
  dropped as it is visited, counted (`chord.events.dropped { reason: "window" }`), nothing encoded, built or queued.
  An admitted value is encoded once per representation for every hold and link (the part kept on the flush's entry);
  then `sendEvents` sends the admitted entries as one `event` message of its origin. A hold whose object no longer
  shows it live untaps its event members at once, while its state still follows the admitted commits. Each message in flight has a ticket, `local` or the upstream link a relay
  forwarded it from; `ack { events: n }` consumes the first n tickets: a local one frees a slot, a relayed one is
  returned to its link (`ack { origin, events }`, summed per link; a closed link takes nothing). Event acks never touch
  the state window or its fence. A relay forwards an upstream `event` message at once with its entries filtered as for
  state (holds not relayed over the link it came from), also with none left, and never acknowledges one itself.
- **At a relay** nothing is folded, dropped or reset: each upstream `bound`/`state` for an origin is forwarded at once
  and acknowledged upstream when the downstream acknowledges it. A slow tab fills only its own origin's window at each
  worker, whose pending queues fold its commits; other tabs are other origins. A tab served by W workers may have 2W
  messages in flight, plus its relay's own 2.

  Trace (tab D through relay R, worker U, a derive over A and B on the tab): U's window for D's origin is full; a
  commit touching A and B joins U's pending queues. D acks one: R returns the `ack` to U, whose freed slot carries one
  `state` with A's and B's entries: the derive sees both at once, never A new with B old.
- `Hold` (one per `hold` served here, a `Holder` of its object, an `UnboundRequest` of the host's index): before the
  host's publication it waits in the unbound index (`unplaced`, nothing sent: the consumer is `loading`) and the
  publication starts it; then it takes its object in the turn it arrived; the hold's `params` part is parsed then
  (malformed: a protocol error). A type not served here (or as a local type), a mismatch, or params the provider's code
  places on another host leave it refused `failed { waiting }`, indexed under its type until a publication re-runs its
  start (`loading`, then `bound` or `failed`); invalid params or a cycle leave it refused `failed { broken }`; both are
  kept for a `retry`, which re-runs the start. An object its admission denies (slice 14) is `failed { denied }`: the
  hold unbinds, every call made before its consumer learnt of it is answered `forbidden/revoked` (in flight, waiting for
  a call-window slot at the consumer or at a relay, or crossing the `failed`), except one that committed: its instance
  answers it with its result (design §6, "A call that committed answers"); and the consumer keeps its replicas as
  its references' last values, unbound (design §7, "A reference that goes away"); the next allow sends `loading`, then
  `bound`. **Bindings are fenced per acknowledgement:** one fence per unacknowledged `bound`, so a call is decoded by
  what its consumer had applied when it sent it (A, B, C before the first `ack`: a call sent between B's and C's
  application by B's names), and a call sent after the consumer was told a failure is refused with it. A path of a route
  with an admission (`path.ts`) holds on its links only the holders its gate admits (a lost link asks the gate,
  `unlinked`, which takes back what it cannot forward on the next one: a new link fails closed): a denial releases a
  holder upstream (`withheld`), an allow tells it `loading` (`admitted`) and holds it again under its id behind a fence
  (`release`, a `ping`, the hold after that ping's `pong`), which relies on the route's `resolve` returning the link to
  the final provider of the address. While pending it follows its object's `state`: each failure is sent as `failed`
  (with `retryIn`, the rest of the object's backoff window, for a transient one; absent for broken and waiting), each
  new cause of an object parked on a failed dependency too, the current one at once when the object is failed already;
  the next attempt (or the parked object's next `loading`) is announced with `loading`; the hold stays, so a `retry`
  (from any holder) renews even a broken object for every holder (a parked object passes it on, one walk of this host
  with one hop less of the message's budget). Across a reload's restart it stays bound while the old attempt serves its
  version; a fresh `bound` follows once the new instance is live, the hold answering calls by the names it was bound
  with until that is sent (the window may hold it). An object leaving `live` unbinds it with `failed` (its calls in
  flight rejected) or `loading`: then its calls in flight stay, each answered by the instance it runs on or by the
  object's gate, and calls by the names it was bound with still arrive and wait at the gate until its fresh `bound`
  (decision "Calls in flight survive a `loading` unbind"). Live, it binds through the window (`boundEntry`: the granted
  names as indexes, an older version's read back by `grantIndexes`, and each granted member's value as a part, names as
  indexes into the bound version); its `bound` also taps its instance's event members from the host's counter value then
  (an older version's through the instance's mapping), untapped when it unbinds. Its members' frames arrive as
  `Subscriber` calls inside the batch; at its end the hold's entry lists the members that changed with their ops, each
  encoded with that member's own Delta encoder (`entry`), or queues them (`queue`, later `pendingEntry`). Each entry
  counts one `chord.link.encodes`. A call's method is an index into the binding's methods; one outside them is a
  protocol error, its arguments are parsed when it arrives. A member that fails is listed in the header of the message
  that carries the failure, once per failure episode; while the window is full a member keeps one pending failure at
  most (a later one replaces it, dropping the member's pending ops; a value after it replaces it), and a retirement of a
  failed member waits for its next value (never listed beside its failure). Its object's end sends `gone` with its error
  (`forbidden/revoked` for a revocation; its running calls aborted with it). A released hold before the publication
  leaves the index at once. Params past the link's wire limit, or its decoded one, fail the hold broken
  `too_large/part`; a cycle its chain closes, broken `invalid/cycle` (`host.serving`). It counts as one of the host's
  `references` (`host.activity`) from its arrival to its end, bound or not (relayed, it counts at its destination
  instead).
- `RelayedHold` (a hold this host neither serves nor parses, `host.place` decided it): id `h` of its downstream origin,
  held with the same id on its path's current link under that origin's number, as the arriving hold's caller, from its
  kept `hold` message (params copied once out of the received message, so no view keeps the buffer), marked `rebind`
  once a `bound` for it from the link it is held on, or on which a denial released it (one from another link answers an
  earlier hold of the id), was forwarded downstream, even empty (its entry filtered: its provider spent the answer all
  the same), which the provider binds as a push. `abort`, `retry` and `release` go upstream at once; a call with no
  upstream link is answered `unavailable`, else it waits in the upstream link's window for its origin (`relayWindow` on
  that link's consumer side: the upstream's N, none when it announced none) and is forwarded as a slot frees
  (`RelayedCall`: `sent` once forwarded). A queued call of the hold is rejected `unavailable` before its `loading` is
  forwarded and before a relayed `bound`'s `ack` goes upstream (it carries the old indexes), with the cause before its
  `failed` or `gone`; an `abort` takes a queued one out unsent, a release goes upstream first, then drops them and frees
  its forwarded ones' slots (so a call another hold waits with reaches the upstream after that release, which ended the
  forwarded ones there), the upstream's drop fails them all `unavailable`. What comes back with the origin reaches its
  downstream `ProviderSide` (`forward`), which sends it whole with its own origin, ids and parts untouched. A link
  answers only for what was relayed over it: an entry, notice or reply whose hold (or call) is not relayed over the link
  it came from is dropped (Q1), a `bound`/`state` left empty is forwarded empty with its sender in the FIFO (the
  downstream's ack credits it in order, as for events), and a link the origin relayed nothing to is ignored whole.
  Answers travel unchecked and unparsed: the end that parses a part checks it against its own link's limits. A
  revocation ends a relayed hold of the principal still waiting for its path's link (`revoked`: `gone` downstream),
  since the link it would be held on next gets no past `revoke`. Two downstream holds are two upstream holds with their
  own encoders (R1).
  - Upstream drop (its path tells it): relayed calls in flight `unavailable` (never resent), `loading` downstream; the
    path's next link holds it again with the same id and origin, and its `bound` is forwarded.
  - Downstream drop: the origin's provider side forgets its relayed holds and sends one `closed { origin }` to each
    upstream link it relayed to (no `release` or `abort`).
  - `gone` from upstream is forwarded and the relayed hold forgotten.
- `ConsumerSide` (the holds and calls this host's own references sent on a link, by its own counters from 0):
  `attach(holder)` holds a `RemoteObject` with a new id. A message with an origin goes to that origin's provider side
  (`host.relays`; an unknown origin is ignored). A `bound` or `state` message is prepared for every entry first (one
  that does not fit, an index outside the bound version or a member twice included, closes the link before anything
  changed), then adopted in one batch of this host, then one `ack` is sent (for a `bound`, before its references go
  live: the calls they parked while rebinding follow the `ack`, decoded by the new binding's indexes). An `event`
  message hands each entry to its holder and is consumed; a value nothing listens to (an unknown hold, one not live, a
  member without subscriptions) is dropped before any inflate or parse (on a host without a compressor the rest are
  inflated asynchronously first); the message is consumed all the same: one event `ack` per inbound turn, queued in a microtask after the
  first, so after the event flush that delivered it. Per downstream origin it keeps the window of the calls this host
  relays on this link (`relayWindow`, opened with the peer's `hello`, dropped with the origin's `closed`). Each call
  record names its owner (the reference's binding, never on the wire): `cancelCalls(hold, owner, label)` cancels one
  of several references sharing a hold, its waiting calls out of the window unsent first, then an `abort` for each of
  its sent calls, the last sent first (a relay drops a later call still waiting in its upstream window before an
  earlier abort frees a slot for it), then their slots freed and the calls rejected `released`; their abort listeners
  go with them, so the reference's own end finds none. A malformed reply rejects its call
  `unavailable` before the link closes. When it closes, calls in flight and waiting reject `unavailable` (never
  resent) and its tables are dropped: nothing of a closed link reaches the next.
- `CallWindow` (one per consumer side, one per relayed origin on it): at most the peer's N calls (from its `hello`;
  none before it, every call at once when it announced no window) in flight; further calls wait in one FIFO queue,
  sent in order as replies free slots; it does not preempt running calls; a waiting call is taken out before a slot it
  would get is counted free (one, a hold's, or those a predicate matches: one owner's, `removeWhere`). A slot is freed once per call: its
  `result` or `error`, its `abort` (when sent), its hold's `release` or `gone`, or the link's close. A call still
  waiting when its hold gets `loading` is rejected `unavailable` (it may name a method of the old binding); one sent
  already waits for its reply.
- `Path` (the parent, or one route address): its current link and its holders (`RemoteObject`s and `RelayedHold`s), held
  on that link and again on every next one; when the link drops, every holder is told (`dropped`). `changed` tells its
  owner (a route) what happened without a link: a holder `attached`, the link `dropped`, the last holder `released`.
  `unreachable(error)` fails every holder `failed { waiting }` (a route's `resolve` failed, a suspension): a
  `RemoteObject` moves there, a `RelayedHold` sends `failed` downstream; the next link binds them again.
  `unused()`: a placement chose it and nothing attached (a private retry's reference released while the placement ran);
  with no holder its route is told as at a last release, and forgets an address nothing keeps. `requested(holder)`: a
  reference joined a holder it has already; without a link that counts as an `attached` (a route
  whose resolve failed resolves again). `releasedOn(holder, link)`: whether a denial released the holder on `link`, the
  current link, and its fence has not held it there again (what still comes from that link answers its released hold: a
  relayed hold's first `bound`). `suspended` tells whether its route suspended it (never for the parent's or the
  unplaced path): a new reference then holds on its own.
- `RemoteObject` (one per sharing key, owned by its host across the links of its path; decision "References share one
  wire hold"): the host's table per path (`ChordHost.#shared`, a `WeakMap` from the path) maps the key (type, version,
  fingerprint, params key, placed address, the caller's principal JSON and incarnation) to it; it is stored and its
  first binding bound before it attaches (a resolver re-entering finds it, and a reference that resolver releases is not
  its last), and only it takes its entry out (by identity): at its last release, a broken failure, `gone`, revocation
  and the host's close, each before anything is told, and never put back. `self.get` references, a private retry's
  object and one made where the key's object is failed `waiting` over a link are never stored. It keeps its type's
  name and its contract's current `VersionData`, never a reference's contract (whose `hostAddress` is a plugin
  generation's code; decision "A shared remote object keeps no consumer's contract"). Its bindings (one per
  reference, in the order they joined): `hold` adds one (one joining a bound object records, per member it has not seen,
  the replica's count of values then: every member when the object is not live, else those failed or missing;
  `Replica.generation`), `unhold` removes one (not the last: `cancelCalls` on the current hold, nothing else sent; the
  last: `release`). Its `state` (`loading` until a link's hold is bound and again on every drop or `loading`, `failed`
  from `failed` with `retryAt = now + retryIn` for a transient cause, `retryAt` undefined for a broken or waiting one,
  `live` on `bound`, `released`; every change tells every binding, all retargeted in one batch, then each told
  (`moved`), whose parked dependent checks again: no new hold, no backoff), `remote` and `blocksFirstPass` (never: a
  wait on another host ends this host's first pass), `lastFailure`, `granted` (set in `bound`'s batch, before derives
  recompute; the last binding's set when equal) and `member` (the last binding's, kept while loading, failed or denied:
  its references' last values; one it lacks fails, `forbidden` when not granted), `call` (only while live; one it lacks
  fails likewise), `retry` (sends `retry` while failed on an open link, for every binding; after a part past the limits
  only the retrying binding moves, `Binding.transfer`, to a private `RemoteObject` with copies of the replicas,
  `Replica.fork`, placed first by the retrying binding's own contract with `host.placementOf`, its path, hold address
  and span's address kind from that one placement, and held with a new id, now or on that path's next link; a
  placement that throws fails only that object broken; a binding released or moved while the placement ran gets
  nothing, and the path it made is told `unused`). Its holds made while the object that declared it activates carry that
  object's chain (`activationChain`). A snapshot or state part past the link's limits fails only its hold (`tooLarge`):
  released at the provider, out of the table, every reference broken `too_large/part` and moved to the host's `unplaced`
  path, so no reconnect holds it and no route resolves for it, until `retry`; the message's other entries apply. Its
  call arguments go up a parent link uncompressed (the parent may have accepted it as a child). It keeps its first
  binding's caller: two references with different principals are two remote objects. Its `chord.hold` span is shared
  work: a root on the host's adapter, linked to its first getter's span when traced; a joining getter links to it while
  it is open. Its holds carry the params as a part and the address its `hostAddress` computed. A `bound` (a first
  binding, a re-hold; also on a live hold) replaces the replicas in the message's batch: members it had get the snapshot
  as one frame `[["r", value]]` and a fresh decoder, members a new binding lacks vanish (reads throw `forbidden` when
  not granted, watches get one `failed` call and stay open, derives over them fail; a later binding with the member
  brings it back as `[["r", value]]`, as on the provider's host), new members are made, and new event nodes (a new
  binding's: its reference's subscriptions move there from their counter value); then the reference goes live (its
  parked calls are sent). An `event` entry for its hold (`event`) goes to its member's node as a host event (the
  receiving host's next counter value), dropped when it is not live, when nothing taps the node (not even parsed) or
  past the link's limits (`too_large`, counted, the hold stays bound); an index outside the bound version is a protocol
  error. Its last release sends `release` on the current link and rejects its calls `released`; `gone`, revocation and
  the host's close end every reference with their error, each exactly once: it ends first (a reference released
  meanwhile changes nothing), then each reference, which keeps its last values read through `followed` from the
  replicas, and only then does it drop its binding and end the replicas (design §7, "A reference that goes away").
- `Replica`: a state member on the consumer, a `Source` with its own Delta decoder: built from the snapshot, then
  `decode(wire)` (the new value by Delta's `applyImmutable`, structure shared, nothing validated) and `adopt(value,
  ops)` inside the batch, `fail(error)` (a failure call: the watches stay open; the provider's next value for it is
  `[["r", value]]`, which `decode` alone accepts while failed); inside a re-hold's batch `reset(snapshot)` and
  `vanish(error)`; `end(error)` outside a batch when its object ends. `generation` counts the values it took (a joining
  reference's seen members); `fork(batch)` copies its state, last good value and count for a private retry.

Rules:

- One encoder and one decoder per member of a hold: references from one host with the same sharing key are one hold;
  two downstream holds a relay forwards are two.
- A host serves over all its links (a server holds a worker's types over a route link and serves the worker's holds of
  server types on the same link) and holds over the parent link and its route links. Who reconnects a parent link is
  the app (its adapter calls `connect` again); route links are resolved again by their route. Chord only re-holds.
  Calls on a loading reference park in its `Binding` (`host/`), so links see only calls on live holds.
- Costs per hop: a relay decodes the envelope, swaps the origin (one shallow copy) and encodes the envelope, copying
  parts once (never parsing them), one FIFO entry per `bound`/`state`; a provider encodes once per commit per touched
  member, or once per waiting member per freed slot; a consumer adds one `ack` per `bound`/`state` message.
