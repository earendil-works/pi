# Chord v2: target design

The design of Chord v2 (`packages/chord/src`, the package's root export `@earendil-works/chord`) and of how apps (the playground, p3) use it: **the one current statement of every rule** (owner,
2026-10-24). Every decision is recorded in the decision log `packages/chord/docs/decisions.md` (the history and the
reasons, kept complete) and folded into this document in the same commit. Where a rule is built, the slice is named
(`slices.md`); the code follows this document. It replaces `apps/p2/docs/target-design.md`.

Marks: everything is decided unless marked **Decision needed** (problem with an example, then options; nothing in such
a block is settled; section 26 lists them all). **(carried over)** marks behaviour of today's Chord that v2 keeps
without a new decision. API names are working names.

Contents: 1 goals · 2 concepts · 3 hosts and links · 4 principals · 5 object types · 6 objects · 7 references · 8 ctx ·
9 documents · 10 store and storage · 11 kinds of state · 12 derives · 13 natives · 14 routines · 15 jobs · 16 the facet
· 17 registries · 18 start data and platform bindings · 19 presence · 20 input into running work · 21 reload and rollout
· 22 wire · 23 optional components · 24 Durable integration · 25 apps: ownership and porting · 26 decisions needed · 27
versions and adapters · 28 building: slices · 29 telemetry · 30 cost model · 31 rejected

---

## 1. Goals and principles

1. **Reload without restarts.** A plugin's new code takes over inside the running app: hosts keep running; data, open
   connections and running work survive where they can. Reloads are explicit (a button or a command), never on save.
   Base code (Chord, the app runtime) restarts the hosts.
2. **Ownership.** Every thing has exactly one owning object, the smallest it belongs to. The owner holds the data,
   enforces its rules in its methods and offers the operations others need. Nobody reaches past it.
3. **Factories declare, Chord activates.** A factory is synchronous and only declares; Chord performs activation.
   Handles a factory gets are valid for the object's whole life.
4. **Natives only in objects.** OS-level values are opened and closed by the object that owns them, and reach other
   plugins only through that owner's methods, state or registry entries.
5. **Errors look like disconnects.** No request-id framework; consumers handle a failed call as they handle a dropped
   link. References re-hold by themselves.
6. **Tagged unions, always.** States, results and outcomes are discriminated by `kind`; each state carries exactly its
   own fields.
7. **Portable kernel.** A host is a logical identity plus an incarnation; facets may come pre-imported; values are
   JSON plus bytes independent of the transport. Node first; Cloudflare Durable Objects and similar stay possible.
8. **Context last.** Parameters are the required arguments, then the context (`ctx` or a Durable `Context`), then
   optional arguments: `self.tx(fn, ctx)`, `handle.change(key, fn, ctx)`, `chord(fn, context)`, `job.start(args, ctx,
   { key })` (owner, 2026-10-21).
9. **Few concepts, no ceremony.** No special directories, no `defineNative`, no lints standing in for design.
10. **Aligned with Durable** (owner, 2026-10-27): where Chord and Durable solve the same problem (commits, lines,
   loads, storage errors, watches), they use the same rules and mechanisms.

---

## 2. Concepts

| Concept | What it is |
| --- | --- |
| host | one participant (a process, a tab, a DO): a logical identity plus an incarnation |
| link | a connection between two hosts |
| host kind / address | typed description of addressable hosts / one host of a kind (`Session({ id })`) |
| facet | a plugin's declarations for one host kind: the types it serves, its contributions; no state or behaviour of its own |
| object type | a contract: name, params (which instance), host address, members, version |
| object | one instance per (type, params, principal key); `local`: per (type, params) |
| principal | who calls; stamped by links, typed by the app |
| reference | what `get` returns; keeps its object alive; live and hydrated when awaited |
| event member | a JSON value an object emits (`self.events`), delivered once to the references bound to it before the emit (over a link, per wire hold: references sharing one get what arrives after they bound, §7), never kept; read with `ref.member.on(listener, ctx)`, a subscription (section 11) |
| document | a named JSON value an object owns, written in transactions |
| derive | a value computed from watchables |
| named query | a query a store offers under a name, its argument schema in the contract (`queries`, `self.queries`, section 11; slice 14) |
| live query | rows kept current by commits: the owner's own window (`self.query`), or a named query read by any object on the store's host (`self.liveQuery`) (section 11) |
| list | a named query or an ordered member a screen loads more of: its rows from the start of the order through one end (`self.list`, section 11; slice 14, ERNDL-1317) |
| ordered member | rows a provider keeps in memory in a declared, total order, which lists read (`ordered(Row, { key, order })`, `self.ordered`, section 5, 11; ERNDL-1317) |
| cached table | a table's rows kept in memory by the commit step, filed in declared indexes (`byEq`, `byPrefix`) and ordered indexes, read synchronously (`self.cache`, section 10; ERNDL-1354) |
| `cached` member | a record of an owner's caches (rows, key, the indexes readers may read) other objects on the host read inside step checks (`cached(cachedFacts(...))`, sections 5, 6; ERNDL-1354) |
| step check | a function a transaction declares, run in its commit step over the caches; a throw refuses the commit (section 6; ERNDL-1354) |
| column set | the columns of a table its contract declares for other plugins' conditions and joins (`defineColumns`, section 10; slice 14) |
| probe | one keyed statement by which a commit asks whether a written row can be in a read, before running the read again (section 10; slice 14) |
| admission | a remote type's, or a route's, decision before anything is built or started: a typed value for the factory, or a denial (sections 3, 6; slice 14) |
| native | an OS-level value opened with `self.open`; only in objects |
| routine | standing behaviour of an object: `self.on(source, fn)`, `self.onLive(fn)` |
| job | owned work a call starts that outlives it: intent, run, finish; optional state document per run |
| registry | an owner's extension point: one contribution per contributor, composed by the owner |
| shared store | a `local` object holding shared data once, behind per-principal `remote` views |
| `ctx` | per call: cancellation, principal, call-scoped references |
| revision | (server incarnation, sequence): the complete code set a host runs |

---

## 3. Hosts and links

### Roles

A Node app has one shape:

```
client client client      browsers, TUIs: not addressable
   └──────┼──────┘
        server            exactly one, addressable
   ┌──────┼──────┐
worker worker worker      addressable by a typed address, started on demand
```

| Role | Addressable | Principal comes from | Lifecycle |
| --- | --- | --- | --- |
| client | no | authentication of its link | connects by itself |
| server | yes, one | its own declaration | runs |
| worker | yes, many | stamped by the parent | started on demand by the app |

Clients serve only `local` types (they are not addressable): a host without a principal or without an address refuses
to serve a remote type (a declaration error: `load` leaves that plugin out and reports it, a reload keeps it on its
old code; a remote object is owned by a principal of the host serving it, owner,
2026-10-24; and placed by its host address, owner, 2026-10-29). No client providers for now (owner,
2026-10-28): client-side capabilities (a camera, WebMCP tools) go through an owner's requests that clients answer
(section 20, the Questions service). A client's local
calls have no principal; what a client calls on the server is stamped with the client's authenticated principal.
Clients reach workers only through the server, which relays; workers reach each other through the server too. A
detached process (e.g. a terminal host) would be another child kind of the server. Things that are not hosts: a code
mode sandbox (a worker thread inside a worker), remote environment daemons (their own protocol, owned by an object),
the TUI sandbox behind its launcher (the launcher only passes frames). A Durable Object deployment is a mesh routed by
the edge (section 24 and the research note).

### Host kinds and addresses

```ts
export const Server = hostKind("server");
export const Session = hostKind("session", { id: str() });      // params like a contract's

export const Notes = remote("notes", {
  version: 1,
  params: { session: str() },                                   // flat record of required scalars
  hostAddress: ({ session }) => Session({ id: session }),       // a typed function of the params
  state: { … }, methods: { … },                                 // and ticks, what an admission grants (§5)
});
export const Catalog = remote("catalog", { hostAddress: () => Server(), … });
```

- `hostKind(name, params?)` declares a kind of addressable host; its params follow the params policy of contracts
  (section 5). `Session({ id: "S1" })` is an **address**: `{ kind, params, key }`, the key built like an identity key
  (`session|S1`); two addresses are equal when their keys are. No host-name strings appear in app code.
- **`hostAddress`** (owner, 2026-10-21 as `placement`, renamed 2026-10-29) is a typed function of the params returning
  the address of the host that serves the object, required on every `remote` contract (owner, 2026-10-29); `local`
  contracts have none. It is not part of the contract fingerprint; a changed rule surfaces as a refusal (below).
- **`params`** (owner, 2026-10-21; was `input`) select the instance among objects of its type and are part of its
  identity (section 5).
- **The caller computes the address** and sends it in the `hold`; a host that relays routes by that address alone and
  never needs the contract or parses params. **The provider computes it again** from the params: a hold naming this
  host whose params the provider's code places elsewhere (code skew) waits unbound `version` (`failed { waiting }`,
  `invalid/host_address`, dependency model §1; slice 7a); a hold naming another host's address is relayed, never served
  here (misrouted holds are never captured by a relay that serves the same name). These checks (and a relay's
  `authorize`, and the provider's admission against its contract and accepted versions, §5) run when a new hold is
  made; a reference joining a held remote object (§7) uses that hold without a new provider or relay admission or
  snapshot, also while an old attempt drains after a reload; the consuming host still places and admits it (its
  params, `hostAddress`, a route's `authorize`) before the lookup (decision "References share one wire hold").
- **Every reference is a request** (dependency model, slice 7a): it has one holder (an attempt, a call, outside code,
  a link's peer) and ends only when its holder ends it (release, a call settling, a getter giving up, the peer's link
  or origin closing, revocation, the host closing), never because its provider is missing, went away or does not fit.
  A remote reference joining a held remote object (§7) is a holder of that object on this host; the provider sees one
  hold (decision "References share one wire hold").
- **Where a reference made on a host, or a hold arriving on one of its links, goes**, by address alone (slice 4a;
  slice 7a: no same-name check on the consumer's host):

  | Case | Goes |
  | --- | --- |
  | a `local` type | here |
  | a `remote` type whose host address (computed here from the params) is this host's address, served here or not | here |
  | an arriving hold naming this host's address | here |
  | the address (computed, or named by the hold) is of a kind this host has a route for | over that route's link (the address's params checked against the kind, then `authorize`) |
  | otherwise (a remote type) | over the parent link; a hold that arrived *on* the parent link is never sent back to it: `unavailable` |
  | no parent link: the host never had one | `unavailable` |
  | no parent link: it is down (a drop) | waits on the parent path, `loading`, until the next link (design audit, 2026-10-27) |

  A `hostAddress` or `authorize` that throws fails the request broken with that error; an address whose params fail
  the kind's check is broken `invalid/host_address`.
- **The publication gate** (slice 7a): a hold arriving on its links before the host's first publication (`load`'s
  batch of declarations) is not placed yet: it is `loading`, and the publication places it (a worker connects first,
  W6). The gate lasts only for the synchronous setups, never for activation, so it cannot deadlock. **This host's own
  requests before `load` is called** (`get`, `hold`, `registry`, a root's `ctx.get`) would wait for a publication
  nobody started: they throw `not_ready` at once, "call `host.load` first"; a client host with nothing to load calls
  `load([])` (decision "Mistakes that wait are reported at once" (a), 2026-11-03; footgun 1 of the p2 port).
- **Then the selected provider is checked** (here: served, the version and fingerprint, the params, the provider's
  own host-address check; over a path: at the provider host). Version checks never look at a same-name registration
  elsewhere. What the check finds:

  | The check finds | The request |
  | --- | --- |
  | a fitting provider | bound (to the object here, or to the hold over a path) |
  | not published yet | unbound `unpublished`: `loading` |
  | nobody serves the name at its address (or serves it as the other kind) | unbound `not_served`: `failed { waiting }` (`unavailable` "X is not served here") |
  | no fitting version, a fingerprint that differs at the same version, a host address the provider computes elsewhere | unbound `version`: `failed { waiting }` (`contract_mismatch`, `invalid/host_address`) |
  | a registry served, but its first `compose` (or the reader's version mapping) threw | unbound `compose`: `failed { waiting }` (§17) |
  | the path has no link (a drop, a route resolving) | on the path: `loading` |
  | `authorize` refused, invalid params, a cycle | `failed { broken }`, never indexed |

  The unbound reasons that wait for a name are indexed under it on the host that decided them: the consumer's host
  for a request made there, the provider's host for a hold that arrived over a link (kept refused there; a `retry`
  re-runs its start). A publication serving a name (`load`'s, or a reload's commit, which wakes only the requests of
  the names it serves, slice 7b) wakes its requests, which run their check again
  (a refused hold sends `loading`, then `bound` or `failed`); no new message kind. Index entries go when their request
  ends (GC-tested). The consumer never re-holds a request by itself: no backoff, no polling.
- **A request waiting unbound is reported** (decision "Mistakes that wait are reported at once" (c), 2026-11-03): one
  indexed with a cause after the publication (`not_served`, `version`: a reference made here, a hold refused here for a
  name) and a registry value waited for while it has none (a parked `self.registry`, a `host.registry`: `not_served`,
  `version`, `compose`; one wait per value, not per waiter) is reported once through `onError` after 5 s as
  `unbound_long { waitingFor, error, since }` (`waitingFor` the type's name or `registry <name>`, `error` the cause,
  `since` `Date.now()` time); it keeps waiting until its `readyTimeout` as before. One clock per host, one timer armed for
  the earliest wait not reported yet (no timer per request); a wait that binds, ends or is woken leaves it, and one
  woken and left unbound again starts anew. Reported on the host that decided it: a consumer whose hold a provider
  host refused sees `failed { waiting }`, the provider host reports. Not `parked_long`, which reports an attempt
  (an object) parked past its `readyTimeout` whatever its blocker (loading included); a `self.get` waiting unbound
  gets both, `unbound_long` for the request after 5 s and `parked_long` for its object later.

### The low-level host API

```ts
// server.ts
const server = createHost<P>({ address: Server(), principal: { kind: "server" }, onError });
server.route(Session, {
  authorize: (p, address) => p.kind === "owner" || p.kind === "server" || (p.kind === "guest" && p.session === address.params.id),
  resolve: async (address, context) => {
    const child = fork("worker.ts", [], { serialization: "advanced" });   // no `signal`: see below
    child.send({ id: address.params.id, init: await initFor(address.params.id) });   // the app's own start message
    return { link: ipcLink(child), principal: { kind: "worker", session: address.params.id }, trusted: true };
  },
});
await server.load([{ name: "@app/core", facet: coreServerFacet(config) }, ...serverPlugins], ctx);

wss.on("connection", (ws, req) => {                     // an entry point: app or adapter code
  const principal = authenticate(req);
  if (!principal) return ws.close(4401);
  server.accept(webSocketLink(ws), { principal }, ctx);
});
radius.onChannel((ws) => server.accept(webSocketLink(ws), { principal: { kind: "owner", access: "relay" } }, ctx));
```

```ts
// worker.ts: connect first (W6), then load; start data through the core facet (section 18)
const { id, init } = await startMessage(process);
const worker = createHost<P>({ address: Session({ id }), principal: { kind: "worker", session: id }, onError });
worker.connect(ipcLink(process), { principal: { kind: "server" }, trusted: true }, ctx);   // stores may reference server types
await worker.load([{ name: "@app/core", facet: coreWorkerFacet(init) }, ...workerPlugins], ctx);   // serves SessionInfo
await (await worker.get(Harness, {}, ctx)).resume(ctx);              // tasks run only after every plugin loaded

// a browser tab
const tab = createHost<P>({ onError });
await tab.load(webPlugins, ctx);
tab.connect(webSocketLink(new WebSocket("/chord")), { principal: { kind: "server" } }, ctx);
const notes = await tab.get(Notes, { session: "S1" }, ctx);   // tab → server → route(Session) → worker
```

```ts
// a test: everything in one process
server.route(Session, {
  authorize: () => true,
  resolve: async (address) => {
    const [up, down] = memoryLinkPair();
    const principal = { kind: "worker", session: address.params.id } as const;
    const worker = createHost<P>({ address, principal, onError });
    worker.connect(up, { principal: { kind: "server" } }, ctx);          // W6: connect, load, resume
    void worker.load([{ name: "@app/core", facet: coreWorkerFacet({ id: address.params.id }) }, ...workerPlugins], ctx);
    return { link: down, principal };
  },
});
```

Do not pass `context.abortSignal` to `fork`: `host.close` aborts it, which kills the worker and makes Node emit an
`error` event that crashes an app without a handler. Chord closes the link at `host.close`; the worker exits when its
parent link closes. `resolve` returns the link before the worker has loaded (the worker connects first, W6): made
later, the link would leave the worker's `hello` unread and the heartbeat would close it during a long `load` (slice
10's spec review; the deadlock once feared here does not happen: 7a's barrier ends its first pass on a wait on another
host). The workers component (§23) does this.

| Call | Meaning |
| --- | --- |
| `createHost<P>({ address?, principal?, ...options })` | with an address: addressable, serves only objects placed there, acts as `principal` on its own host; without: a client. `P` is the app's principal type |
| `load([{ name, facet }], context)` | facets with their plugin names (the plugin's folder path in its root, `acme-suite/polls`: an invalid name is a programming error, `load` throws before it changes anything; a duplicate is refused and listed in `failed`); runs every facet's setup, publishes all of them in one batch (types and registries served, registries composed once, contributions; requests waiting for the publication are placed after it; a registry with contributions and no provider is reported `registry_undeclared`), then waits for the start barrier (section 21: the first outcomes of its host-lifetime objects, slice 7a); a plugin whose setup throws is left out and reported (`load` resolves with `{ failed: [{ plugin, error }] }`, decision "Per plugin at startup and reload"); runs once. Loaders are adapters; base code passes its core facet the same way |
| `reload([{ name, facet }], context)` | the complete new plugin set after `load` (a facet passed as the same object is an unchanged plugin): staging, then one commit, then every object of a changed or removed plugin takes its fate; resolves with a report (a plugin whose new code fails keeps its old code, listed in `failed`); an invalid plugin name throws before anything changes; one at a time (section 21, slice 7b) |
| `connect(link, { principal, trusted?, codec? }, context)` | the link to the parent, at most one open; once it closed (a drop), `connect` takes the next, and every remote reference over the parent is held again on it. `principal` = who the parent is |
| `accept(link, { principal, admittedOrigin?, trusted?, codec? }, context)` | a link from a child; holds and calls on it act as `principal`; `admittedOrigin`: the web origin the entry point admitted the link from, which its calls read as `ctx.admittedOrigin` (§4) |
| `route(Kind, { authorize, resolve, admit? }, context)` | how to reach hosts of a kind (below); called before `load`, once per kind; work arriving on its links runs under `context`; returns a `RouteHandle`: `retry(address)` resolves the address again (D10b), `suspend(address)` stops resolving it until `retry` (R1) and says whether it suspended (held), `recover(address)` is `retry` except that it leaves a suspended address as it is (ERNDL-1293) |
| `get(Type, params, context, { readyTimeout? })` | a reference once its object is live, waiting through `loading`, `failed { transient }` and `failed { waiting }` up to its `readyTimeout` (section 7); before `load` it rejects `not_ready` at once |
| `hold(Type, params, context, { readyTimeout? })` | a reference at once that follows its object until released (section 7); before `load` it throws `not_ready` |
| `close(context)` | closes the links (children, routes, then the parent), then ends every object at once and tears them down, the last to go live first (reason `close`); rejects with an `AggregateError` of the native closes that threw |
| `revoke(r, context)` | revocation (section 4; slice 4b) |
| `root(fn, context, { principal? })` | a call scope for code outside objects (a Durable hook, a CLI, an HTTP request): `fn` gets a handler's `ctx`, sealed when `fn` settles, `context` aborts or the host closes (slice 8 D3, section 8); an omitted `principal` acts as the host, an explicit `undefined` runs anonymous (slice 10) |
| `registry(R, context, { readyTimeout? })` | registry `R`'s composed value for code outside objects once it is usable; while it has none it waits up to its `readyTimeout`, then rejects with the last error (slice 8, 7a, section 17); before `load` it rejects `not_ready` at once |
| `usableRegistry(R)` | the same value synchronously, when it is usable now (what `registry` would resolve with at this moment: one predicate, a composition or a failure with a last good one), else `undefined`: before the publication (also before `load`), without a provider, before a first good `compose`, a version not served here, from `close` on. It waits for nothing, so a component's first render or a terminal's first draw has the value (`useRegistry`, `TuiScope.registry`, §23; ERNDL-1744) |

**Options of `createHost`:** `address`, `principal`, `principalKey` (section 4; the same function on every host),
`telemetry` (section 29), `onError`, `closeTimeout`, `readyTimeout`, `heartbeat: { ping?, close? }`, `callWindow` (the
call window it announces on untrusted links, 10,000) and `eventWindow` (its own `event` messages unacknowledged per link
and origin, 32; below, "Flow control"); later `revokedBy`
(section 4, slice 4b) and `store` (section 10, slice 6a: the store, opened by the app with `openStore(backend, ctx)`
and closed by the app with `store.close(ctx)` after `host.close`; the host never closes it). **`onError`** receives everything that fails in the
background, as a tagged `HostError`: `listener_error` (a watch listener threw), `delivery_failed` (a frame delivery
threw), `activation_failed { object, failure }`, `close_failed { object, native, error }`, `close_timeout { object,
native }`, `drain_timeout { object }`, `protocol_error { error }`, `link_closed { reason: "heartbeat", role }` (slice 15
§4), `resolve_failed { address, error }`; later routine
errors (slice 5), `derive_failed { object, member?, error }` (a derive's compute threw, once per failure episode, slice 6a), the registries' `registry_conflict { registry, message, plugins }`, `registry_failed { registry, error }`, `contribution_failed { registry, plugin, type?, error }` and `contribution_refused { registry, plugin, type?, version }` (each once per episode, slice 8), `object_failed { object, failure }` (a live object failing, slice 6a, `broken`; a reload fate whose start threw, or a new host-lifetime object's start after a reload's commit, `broken`, the object removed and the reload going on; `transient` when a `self.follow` source failed, slice 6b R4; `failure` where the value is a `FailureCause`, `error` otherwise, 2026-10-27), `reload_step_failed { step, name, error }` (a step of a reload after its commit threw on one item, a fault in Chord: reporting the undeclared registry `name`, or waking a request waiting for `name`, which lets go of what it took and ends with the error; the reload went on, §21), `follow_failed { object, error }` (a `self.follow(over, attach)` source failed while live: the member is failed, the object live; once per failure episode, ERNDL-1191; also an ordered source's failure, once per episode for the source while its lists fail quietly, ERNDL-1317, reported on a microtask once the failing call is applied, ERNDL-1381), `query_failed { object, query, error }` (a live read's run failed after its object went live, once per episode; for a list over an ordered member a failure of its path or a `project` that threw, `query` the member's label, reported on a microtask once the failing call is applied), `job_interrupted { object, job, id, restarts }` (a persisted run ended at the restart limit, slice 6b D6), `parked_long { object, waitingFor, state, since }` (an attempt parked longer than its `readyTimeout`, whatever its blocker, once per parking episode: a diagnostic of a ring across hosts started at the same moment or a long wait, slice 7a, audit A11, §6), the reports of mistakes that would otherwise look like slowness (decision "Mistakes that wait are reported at once", 2026-11-03): `registry_undeclared { registry, plugins }` (at a publication, or when a host-lifetime object's contributions enter, a registry with contributions and no provider here, naming its contributing plugins; again only once they change), `unbound_long { waitingFor, error, since }` (a request waiting unbound after the publication, below) and `transaction_cancelled { object, error }` (§8), and `storage_failed { error }`
(slice 6a), which every app must handle: Chord never ends the process,
the app exits with its own code for its supervisor or reopens.

**Timeouts** are host options; no fixed numbers in the code. Two host timeouts (C13, owner, 2026-10-22):

| Timeout | Bounds | Host default | Override |
| --- | --- | --- | --- |
| `closeTimeout` | a native's `close` (then reported as a possible leak; the rest continues); the drain of an ending object's running handlers (callers are rejected at once) | 30 s | per native: `self.open(open, close, { closeTimeout })` |
| `readyTimeout` | an activation attempt's own steps (its wait for the previous instance's teardown included; paused while the attempt is parked on its dependencies, slice 7a); a getter's whole wait; how long a call made while its reference is loading waits (the park deadline) | 60 s | per `get`/`hold`/`registry`: `{ readyTimeout }` |

The park deadline's per-type override is not built (only if a real case needs it). Timeouts of later slices belong to
their mechanisms: a restart's old attempt is bounded by `reloadDrainTimeout` (default 5 s, at most `closeTimeout`;
section 21), a job `finish` backs off 1 s to 60 s, provider-side `linger` is per type; a reload has no install timeout
(it takes the app's context, slice 7b); a per-type drain override only if a case needs it (section 26). A route's `resolve` is bounded by the app.

- **Incarnations** are minted by Chord (uuidv7, code copied from pi-ai, no dependency), never passed in, and carried
  in the link handshake (`hello`): the other side sees a restart as a new incarnation of the same identity;
  references to it re-hold.
- **`uuidv7()`** (the root's export) is the same generator, for apps' own new UUID ids (a row's key, a record's id):
  the ids one process's generator mints sort in the order it minted them (a clock going back included), so new keys
  sit together in their index instead of anywhere in it. That is locality, not an order: ids of other processes
  interleave by their milliseconds only, keys of another format sort where they sort, and mint order is not commit
  order. An id derived from a key (a UUIDv5) is the app's to make: Chord has no helper for it. Chord's own random
  UUIDs are uuidv7 too: the files index's folder ids (stored), the telemetry recorders' span-id scopes of the server's
  store and of a worker, and the kit's aside directory of an import that replaces a worker's data. Ids are opaque, so
  rows stored with random (v4) ids before stay as they are.
- **Entry points vary** (loopback or tunnel WebSocket servers, Radius dialing out and delivering channels, a DO edge,
  memory), so the kernel has no `listen`; each entry point authenticates and calls `accept`. Radius no longer needs to
  pose as a loopback request with a secret header.
- **App code, not Chord:** starting processes, init data, authentication, keep-alive decisions. Helpers come only when
  apps repeat the same code.
- Compared with today's Chord: same shape (`createHost`, `connect`, `accept`, `route`, `load`); gone are string host
  names and prefix parsing, app-managed generations, the duplicate `upstream` option, `opaque` runtime objects and the
  loader inside the kernel.
- **Worker keep-alive** works as in p2: the worker counts, the app's supervisor decides. **`host.activity`** (slice 4b;
  owner, 2026-10-24) is a JSON `Watchable` of `{ references, calls, jobs, lingering }`: holds arriving over links,
  method calls running on this host, running jobs, provider-side lingering objects. Counters are kept where the work
  happens; a change marks it dirty and it is published at most once per microtask turn with changes. A hold placed
  here counts from its arrival to its end, bound or not (one waiting for a missing provider keeps the worker alive;
  slice 7a); a hold this host relays counts at its destination; same-host bindings do not count.
  `host.references` (§19) lists bound holders only: same-host bindings and arriving wire holds. Several references of a
  consuming host sharing one hold (§7) are one entry there and one count here, until that hold ends. Core code
  reports it plus Durable tasks (the core `Harness`); the server's supervisor stops the worker when all are zero for
  the idle time (p2: 5 minutes, checked every second). Chord provides the counts, no idle logic.

### Routes

```ts
host.route(Session, {
  authorize(principal: P, address: Address<typeof Session>): boolean;
  resolve(address: Address<typeof Session>, context: Context):
    Promise<{ link: Link; principal: P; trusted?: boolean; codec?: Codec; opened?(incarnation: string): void; refused?(): void }>;
  admit?(principal: P, address: Address<typeof Session>, self: AdmitSelf): Watchable<Admission<null>>;   // slice 14
});
```

- **`authorize`** runs for every hold routed over the route, with the hold's principal (section 4), before anything
  starts; `false` fails the hold broken `forbidden`.
- **`resolve`** runs at most once at a time per address: the first hold starts it, later holds wait for the same
  link. The returned principal is stamped on that link; `trusted` and `codec` as for `accept`. Its `context` is
  aborted only when the host closes; a link it returns after that is refused. A `resolve` whose holds were all
  released meanwhile finishes and its link is kept (a worker start that produced a link finishes even if its first
  requester left). **A `resolve` that completes while its address is still suspended serves nobody** (decision "A
  resolve that completes while its address is still suspended serves nobody", ERNDL-1293): a stop asked while a
  worker starts suspends the address, and that start's outcome, a link or a rejection, is the stop's. A link is
  refused: `refused()`, when the result has one, then the link closed; the holders, if the address is still suspended
  after that close (its close listener may `retry`, or release the last holder, which forgets the suspension), wait
  `failed { waiting }` "suspended". `refused` is how the starter learns it, so it stops that worker as a stop, not a
  crash (a close alone is no sign: the heartbeat closes links too, and a wrap adapting the link may close it
  otherwise); it is never called for a link the route takes, and neither it nor the link's close listener may throw.
  A rejection (the started worker died before it returned its link) is no failure of the route: not reported
  (`resolve_failed`), not kept as the address's failure; the holders wait suspended. A starter whose start failed
  for a reason of its own reports that itself (the workers component's `worker_failed`). "Still suspended" is at the
  moment the `resolve` completes. A suspension lifted meanwhile for a holder (a `retry`, or the last holder's release
  followed by a new hold) takes the link as usual, and a rejection then served nobody too: the address resolves again
  (D120: such a lift asks for a start; the new `resolve` ran under no suspension of its own, so its rejection is a
  failure). A suspension the last holder's release lifted with nobody holding the address at completion asked for
  no start: the link is refused and the address goes, a rejection lets it go (D131), so the stop that suspended it
  still stops its worker. The `chord.resolve` span of either ends `refused` (no error
  status; a rejection's message in its `error` attribute). A `resolve` that never settles is the app's (it bounds its own `fork`); getters still time out.
  `opened(incarnation)`, when returned, is called once at the link's handshake with the incarnation of the host at
  the other end (its calls' `ctx.incarnation`), before anything else that host sent is handled and before this host
  sends on the link (the workers component records it in its state, §23); never for a link that closes before its
  handshake.
- **Failure and re-resolve** (slice 10 R2, owner, 2026-10-30; replaces the per-address backoff): a route has no
  timer. A rejected `resolve` (reported `resolve_failed`; a `resolve` that throws synchronously is the same rejection,
  settled in the call that started it: the workers component's resolve of a failed address does that, D176) or a
  returned link already closed fails the route's holders
  with its error (`failed`, not an endless `loading`); the route resolves again only for a new hold (a reference
  joining a held remote object on such an address, §7, counts as one), on
  `RouteHandle.retry(address)`, or once after the address's link dropped while holds exist (a drop of a healthy link
  recovers at once; whether a crashed worker comes back is the `resolve`'s answer). `RouteHandle.suspend(address)`
  (R1) stops resolving an address while it has holders, until `retry` or its last holder: they wait `failed {
  waiting }` "suspended" once its link is gone (a `resolve` running meanwhile serves nobody, above); a reference made
  meanwhile holds on its own and fails `unavailable` (it joins no held object, §7). `RouteHandle.recover(address)` is
  `retry`, except that a suspended address is left as it is: a failed address resolves again now if held, a
  suspended one stays suspended (a rollout clearing failures keeps a stopped address stopped). A network route that wants to reconnect
  keeps its own policy in its `resolve`. The workers component answers a failed address's `resolve` with its stored
  failure at once: workers never restart by themselves (§23).
- **A route's admission** (slice 14, `slice-14.md` §2.3; `host/route-admission.ts`): with `admit`, the route asks
  before anything starts. One decision per (principal key, address) with holds on the route, asked after
  `authorize`, shared by those holds, released with the last. `admit` declares what it reads as a type's admission
  does (§6: references, registries, derives, live queries; they act as the host) and returns a watchable of
  `allow(null)` or `deny(reason)`. Before its first allow a hold is `loading` and **nothing is resolved or
  forwarded** for its principal (a `resolve` already running for another principal finishes). **`deny`:** the
  principal's holds to that address show `failed { denied }`; the relay releases them upstream and rejects their
  calls in flight and waiting `forbidden/revoked`; a hold of this host's own keeps its replicas as its references'
  last values (§7, "A reference that goes away"). A later allow
  shows them `loading` at once (the caller has access again: not "no access" through the fence and a host's
  start) and forwards them again (the fence, "Relays"). A decision is told only when nothing it reads changed
  while it was settled (a settle is asynchronous: a denial arriving in it is never answered with the allow read
  before, which would start a host). A source that only loads keeps the last decision; **a failed or ended
  source** (a decision that throws when read included) fails the holds held back `failed { waiting }` and leaves the
  ones bound on the address's link alone, however often it fails. **A new link fails closed** (owner, 2026-11-15):
  a hold is forwarded on a new link only under an allow that can be read then; when the link drops, or while the
  next one is on its way, the holds forwarded under the last allow are taken back (`failed { waiting }` on the
  source, nothing resolved for them) until the source recovers. A new link is new work at the address's host,
  perhaps its start. A throwing `admit` fails the hold `broken`; a hold of
  a type placed behind the route itself fails `invalid/cycle` (it would wait on itself). **Its `admit` reads only
  contracts the app's API owns:** a route is base code, it never reloads and keeps the contract tokens it was
  built with, so a plugin's own contract, bumped without `accepts`, would fail every decision until a restart; a
  plugin serves the contract. `RouteHandle.retry(address)` resolves nothing while every hold of the address is
  denied or undecided; a new link of the route forwards a hold only under its current decision. A route's decision
  lives with its holds on the routing host and takes no fate in a reload; its references follow the reference
  rules (§7).
- Chord closes a route link itself only at `host.close`, on the heartbeat and on a protocol error; stopping idle
  workers is the app's (`host.activity`, the workers component, §23).
- Work arriving on a route's links runs under the context given to `host.route(Kind, options, context)` (slice 4b).

### Links

- **A link is delivery only:** an ordered, bidirectional channel of `Uint8Array` messages; adapters only move bytes
  and close both ends. Session recovery is the adapter's policy. Implementations (slices 3a, 4a):
  - `memoryLinkPair()`: delivers with `queueMicrotask` (no Node APIs); closing one end closes the peer a microtask
    later.
  - `ipcLink(port)` over a Node IPC channel (`fork` with `serialization: "advanced"`, or `process` in the child),
    typed structurally (no Node import in Chord). A `Uint8Array` crosses as one message; other messages on the
    channel (the app's start message) are skipped. It listens from the moment it is made and queues until its
    listener is set. `send` returning `false` is backpressure, not failure; a thrown `send`, an error callback or
    `disconnect` closes the link once; listeners are removed on close.
  - `webSocketLink(socket)` over a WebSocket (`ws` in Node, the browser's), typed structurally: one binary frame per
    message, `binaryType = "arraybuffer"`; messages sent while the socket connects are buffered until `open`; a socket
    closing or closed already gives a closed link; `close`, `error` and a text frame close it. The transport's
    `maxPayload` stays its hard cap (code 1009 closes the connection).
- **One link object per link carries both directions** (slice 4a): the channel (handshake, codec, checks,
  heartbeat), a **provider side per origin** (holds and calls the peer sent, its own or those of a relay's downstream
  link, by the peer's ids) and a **consumer side** (holds and calls this host's own references sent, by its own
  counters). Message kinds are directional, so each goes to its side. A link carries nothing until a hold or call
  (W6).
- **Roles:** `parent` (made by `connect`), `child` (`accept`), `route` (`resolve`). The role decides whose principal a
  hold acts as (section 4). **Trusted links** are an explicit option (`trusted: true` on `accept`, `connect` and in
  `resolve`'s result; default untrusted; never inferred from the link kind; owner, 2026-10-23). Trust decides two
  things: the `MESSAGE` schema check (skipped; framing, the codec's decode, `checkParams`, `checkArgs` and Delta decoding
  still run) and the call window (none announced, below; decision "Call windows only for untrusted links"). Trust never
  grants the principal fields (they are read only on the parent link).
- **Remote objects belong to a path:** the parent, or a route address. Each new link of a path holds every remote
  object of that path again (with new hold ids); a closed link drops its tables and the objects go `loading`.
- **Heartbeat on every link kind, in the protocol layer** (owner, 2026-10-23): each link keeps a `lastReceived`
  timestamp (every received message; sends do not count); the host runs one interval timer for all its links (none per
  message). A link silent for 15 s sends `ping` (after its handshake); the peer answers `pong` at once, never queued
  behind the window. A link silent for 30 s, the handshake included, is closed (its references go `loading`). Both
  numbers are host options (`heartbeat`). The heartbeat detects a silent transport (TCP does not notice a sleeping
  laptop), not a peer that answers pings but withholds acks (bounded by the window and the pending cap instead). A
  handler that blocks the event loop longer than 30 s gets its links closed (documented). Time this process did not
  run (a tick at least one interval late: a sleep, a blocked event loop) is no silence: each link's silence stays
  what it was before, at least `ping`, so an open link pings at once (decision "A pause of the process is no
  silence"). **A link the heartbeat closes is reported** (slice 15 §4): once through `onError` (`link_closed {
  reason: "heartbeat", role }`), and every closed link is counted in `chord.links.closed { reason }` (`local`,
  `heartbeat`, `protocol`, `peer`). A stalled host keeps its links (its late tick is no silence); its peers, which did
  run, find it silent and close theirs past `close` (a stall shorter than `close − ping` is sure to close nothing): their
  holders wait `loading`, never live with an old value, until a new link holds them again (a page's connection
  reconnects).
- **Flow control: an ack-clocked window per origin** (owner, 2026-10-23; per origin 2026-10-24; a hold's first `bound`
  past it, decision "Answers go past the window", 2026-12-03). Per (link, origin), at most **K = 2** of the provider's
  own `bound` and `state` messages are unacknowledged; past it go only a hold's first `bound`, a call's answer, and the
  one waiting-state message each of them sends first (below). Only these two kinds count (everything else is control,
  a consumer's `follow` included, never queued behind them; `event` messages have a window of their own, below). The
  consumer sends `ack` (with the message's origin) after applying each, after its batch; an `ack` crossing nothing in
  flight is ignored.
  - **A hold's first `bound` is its answer.** It answers a `hold` message the consumer sent, and goes at once, past the
    window: at the end of the turn in which the hold's object went live for it (one microtask per turn, no timer), in
    one message with every hold of the origin that binds for the first time in that turn (a page's holds of objects
    live already arrive in one turn, a publication wakes several, an object going live binds all its holds of the
    origin), after the origin's waiting state (one `state` message first, as before a call's answer); counted and
    acknowledged like any other message (once, in order, its binding fence the same), so the window opens again only
    when fewer than K are in flight. A hold that names its follows (`hold.follows`, ERNDL-1242) gets those members'
    values in its first `bound`. Whether a binding is a hold's first is decided where its `hold` arrives and holds for
    the hold's life; a `hold` a relay marks `rebind` ("Relays") had its answer downstream, so its binding is a
    rebinding. A relay forwards a first `bound` after its own waiting state for the origin, as it forwards a call's
    answer ("Relays").
  - **Everything else waits for a slot:** commits' `state`, rebindings (a `bound` after the first: a reload's restart,
    a failure, an admission's change, a relay's `rebind` re-hold) and the first values of members followed later (fresh
    starts, §22); waiting ops fold in the pending queues, waiting rebindings share one `bound`, and rebindings and
    waiting state take turns when both wait.
  - **Invariants**, each pinned by a test (`test/remote/provider.test.ts` unless named):
    1. **Order.** Nothing that goes past the window overtakes the waiting state: a first `bound` and a call's answer go
       after the origin's waiting state, at the provider and at each relay that forwards them, so an answer never shows
       a commit whose ops for another hold of the consumer still wait. Messages under the window keep their turns (a
       rebinding that has the turn may show a commit before an older hold's waiting state does). Tests: "sends a first
       bound after the waiting state of the commit it shows: no commit torn across two holds", "answers a hold that
       binds while the window is full at once, after the waiting state", the call's-answer tests ("an answer after its
       state"), relay.test.ts "forwards a worker's first bound after the relay's own waiting state" and "forwards a
       rebinding's bound without the relay's waiting state".
    2. **Bound.** Per hop (the provider, and each relay that forwards), past the window go at most one first-binding
       `bound` and one waiting-state message per turn's group of first bindings, and one waiting-state message per call
       answer: at most two messages per `hold` the consumer sent and did not mark `rebind`, each in one group; calls are
       at most N. Every other `bound` and `state` is under K. A hold's wire input (params, follow set, the `rebind`
       flag) is checked before any work for it; the answer adds no state per member and none past the turn (one set
       entry per hold until its turn's end). A relay marks every upstream re-hold of a hold whose first `bound` it
       forwarded, even empty, from the link it is held on or a denial released it on (a readmission and the path's next
       link), so one `hold` of a client buys one answer; a `bound` from another link answers an earlier hold of the id.
       Tests: "answers holds that bind in five turns without an ack: every bound in one round trip, the window counting
       them", "binds a hold a relay marked a rebinding as a push", "keeps rebindings under the window: a reload's
       restarted objects wait for a slot", route-admission.test.ts "marks the re-hold of an answered hold a rebinding,
       and holds one never answered again as a first hold", "keeps a second readmission of the same tab hold under the
       window", "spends a hold's first answer even when the relay forwards it empty: every readmission after is a
       rebinding" and relay.test.ts "spends no replacement's first answer on a stale bound: the id held anew on another
       worker still gets the waiting state first".
    3. **Fairness.** The pushes keep the window and its turns: K = 2, folding, waiting rebindings sharing one `bound`,
       rebindings and state taking turns; an answer only counts as in flight, it never takes a waiting push's turn and
       holds no push back beyond its own unacknowledged messages. Tests: the window's tests ("holds at most two
       unacknowledged bound and state messages…", "ignores acks that cross nothing", the overflow), "lets a rebinding
       that waits take turns with waiting state", "lets a follow's first rows wait under the window like any state",
       "never starves a waiting rebinding while acks arrive…".
    4. **Linear cost.** Per message the provider's work is linear in the message, the holds it names and the origin's
       pending calls: no step walks wire input against earlier input; an `ack` takes one entry off the senders FIFO and,
       for a relayed `bound`, passes once over the pending calls whatever the number of holds it bound; a turn's answers
       cost one set entry per hold and one microtask. Tests: "schedules one answer microtask per turn, however often
       holds come and go in it", hold.test.ts "inspects O(N) for two follows of N members on a hold not yet bound" and
       "reads none of the previous set when a follow adds a member on a hold waiting to rebind", relay.test.ts "rejects
       the waiting calls of a group's holds in one pass when its bound is acknowledged", route-admission.test.ts "walks
       nothing on an ack after a readmission".

    Why: the window keeps what a slow consumer has not read out of transport buffers, where it would go stale, and
    folds the commits that wait; holding back a hold's first `bound` folds nothing (the consumer waits for it) and cost
    a round trip per K holds: picking a workspace waited two, a deep link three, of 451 and 768 ms at a 100 ms round
    trip.
  - while the window is full, each touched hold member keeps its ops in its **pending queue** (section 11: raw, never
    mutated, folded through the leaf index, at most 10,000 ops, then only "replace with the current value"); when an
    `ack` frees a slot, one `state` message carries every waiting hold's entry, its members' pending ops encoded once
    (or `[["r", value]]` after an overflow), all reflecting the latest commit, still atomic for the consumer. So a slow
    consumer gets coarser updates, never stale ones (measured: a `bufferedAmount` cap alone left state 9.4 s old behind
    kernel and proxy buffers; acks kept it 0.0 s old);
  - **bindings:** a hold's snapshot and subscription are taken in one synchronous step when its `bound` is sent; a
    rebinding waits for a slot (now when one is free and nothing waits), waiting rebindings share one `bound`, and they
    and the waiting state take turns when both wait, so neither starves;
  - a hold whose object leaves `live` while its `bound` waits (for its turn's end or for a slot) goes back to pending
    (owner, 2026-10-24; built in slice 7b with the reload, which makes a live object leave `live`); so does a bound
    one, unbound (§7, §22);
  - **a call's answer follows its state** (decision "A call's answer follows its state", owner, 2026-11-05): before
    the provider sends a call's `result` or `error` (its own, or one it forwards as a relay), it sends the origin's
    waiting state (every hold with pending ops, one `state` message), past the window if it is full. So when the call
    settles at the consumer, every change the answering host committed before answering is applied there, and an
    optimistic value (React's `useOptimistic`, `TuiScope.optimistic`) is replaced by the real one, never by the old.
    Trace: window full (`bound`, `state` unacknowledged), a call commits (its ops wait), its `result`: the provider
    sends `state` (the waiting ops), then `result`; without the rule the result overtook its own commit and the page
    showed the old value until the next `ack`. A message past the window is counted and acknowledged like any other
    (once, in order; the window opens only when fewer than K are in flight again); there is at most one per answer, and
    its consumer acknowledges it before it sends the call that answer frees a slot for, so running calls and messages
    past the window stay within N per origin together. Nothing extra is sent when nothing waits (the common path: a
    free window sent the commit's `state` already). Rebindings waiting for a slot are not sent past it: their `bound`
    carries the latest state when it goes (a hold rebinding after a restart's old attempt ended shows its old values
    until then).
    Not covered: changes committed after the answer (a method that returns before its effect lands) or on another host
    that does not relay the answer.
  Not built, by decision: a byte window, credit messages, snapshot admission or debt, an adapter `backlog()` API,
  `reset` from anyone.
- **Calls: a call window N** announced in `hello`: how many concurrent calls a side accepts **per origin** (decision
  "Call windows only for untrusted links", owner, 2026-11-11): on a link it was not given as trusted, the host option
  `callWindow` (default 10,000); on a trusted link none (`hello.calls` absent), so the app's own hosts never queue calls
  behind each other. A side sends no call before the peer's `hello` ("no hello yet" is a state of its own, apart from
  "no window"); a side whose peer announced no window sends its calls at once. A host sends at most N of its own calls
  per link in flight; further calls wait in the link's **call queue**, one FIFO, sent in order as replies free slots;
  nothing is refused for being "too many" (K16). The window bounds calls in flight, not calls waiting to be sent: a
  caller's queue is the caller's (an app's latest-only outbox for motion, `events/spec.md` §7). A slot is freed once
  per call: by its `result` or `error`, its `abort` (when sent, at the caller; when received, at the provider), its
  hold's `release`, `gone`, its origin's `closed` or the link closing. A call still queued when its hold rebinds
  (`loading`) is rejected `unavailable` (it may name a method of the old binding); one already sent is answered by the
  provider (a `loading` unbind keeps it, below). A provider seeing more than N running calls of one origin closes the
  link (protocol error), one that announced none never closes it for running calls; a call naming a hold it does not
  know is ignored before it is counted (Q1). **There is no limit on
  calls in progress per link** (owner, 2026-11-03; Chord v1's `maxCalls` had no counterpart): the call window N per origin
  and the part limits (section 22) are the bounds; 200 concurrent calls over one socket all run, N at a time in
  flight. A per-link N, if ever needed, must bound a relay's forwarding too (relays honour each upstream window: below).
- **Events: an event window per origin** (decision "Events: fire-and-forget members", owner, 2026-11-11). Per (link,
  origin) the emitting host leaves at most `eventWindow` (default 32) of its own `event` messages unacknowledged; one
  that finds it full at an event flush (section 11) **drops** that origin's entries of the flush (counted
  `chord.events.dropped { reason: "window" }`), as they are visited, before a value is encoded or an entry built for
  them (the window cannot change during a flush; a value admitted for another origin or link is encoded once and its
  part reused); nothing is queued for later, so the provider holds no backlog for a slow
  consumer (what is already sent may still sit in transport and proxy buffers: a consumer whose path crosses W workers
  and the server may have (W + 1) × `eventWindow` in flight). The consumer sends `ack { events: n }` (n at least 1: the
  `event` messages of that origin it **consumed** since its last such ack: inflated, a browser's asynchronous inflate
  included, parsed, and its entries delivered or deliberately dropped; never on transport receipt), at most one per
  origin per inbound turn (coalesced in a microtask after the first message it consumed, so after the event flush that
  delivered it). An `ack` with `events` acknowledges events only, never combined with a state ack: state's window and
  its binding fence are untouched, and events flow while the state window is full, and the reverse. **Event tickets:**
  per link and origin the provider side keeps a FIFO of the `event` messages it sent and not yet had acknowledged,
  each with its sender, `local` (this host's emits) or the upstream link a relay forwarded it from; `ack { events: n }`
  consumes exactly the first n: a `local` one frees a slot of the event window, a relayed one is returned to its
  upstream link as `ack { origin, events }` (summed per link); a ticket of an upstream link that closed is consumed and
  returned nowhere. A provider side's record is retired only when it has no holds, no calls, no state messages and no
  event tickets in flight (or its link or origin closes). Late samples are the app's to discard by its own timeline.
- Holds are not limited by count (authorization and params checks protect them); size limits are a separate check
  (section 22). Byte-heavy traffic (terminals) uses separate channels (section 23), so a large state message never
  holds up keystrokes.

### Relays (slice 4a; decision "Relay flow control per origin", owner, 2026-10-24)

A host that receives a hold it cannot serve (the table above: a route or the parent) **relays** it: it holds
it again on that link (upstream) with the arriving hold's principal and incarnation, and forwards between the two
without parsing payloads. The provider keeps the window, the pending queues and the calls per origin; the relay never
drops, folds or resets.

- **Origins:** the relay gives each downstream origin (a downstream link, and the origin its messages carry when that
  link is itself a relay's) a number, one counter per host, never reused; 0 is a host's own work. Every message
  upstream for that origin carries `origin`; the provider keys holds, calls, windows and acks by (link, origin, id), and
  its answers carry the origin back. `origin` is read only on parent and route links, where a relay's messages
  arrive (a worker may relay a child's hold to its parent); on a child link it is a protocol error (decision "Origins
  only from relays", 2026-10-31); a per-origin record goes once it has no holds, calls or messages in flight;
  principals and incarnations stay parent-only.
- **Ids are not renumbered:** an upstream hold has the downstream hold's id under the origin's number; calls the same.
  Two tabs (two holds) of one principal are two upstream holds, each with its own encoders (R1). **A hold released
  by a route's denial is forwarded again, under its id, only behind a fence** (slice 14): on the allow the relay
  sends a `ping` and forwards the hold after that ping's `pong`. A link is ordered and a peer answers a `ping` after
  everything it sent before it, so every reply of the released hold has arrived, and was dropped (state messages
  still acknowledged, an `event` message forwarded with what is left of it), before the hold exists again. The
  channel counts pings and pongs, so a liveness `pong` in transit ends no fence; a denial before the `pong` ends
  it, and a lost link forwards under the current decision on the next one. **The fence relies on `resolve`
  returning the link to the final provider that serves the address,** as the route contract requires: an
  intermediate relay would answer the `ping` before the final provider's old replies have drained through it.
  **A re-hold is marked a rebinding** (decision "Answers go past the window"): once a `bound` for a relayed hold came
  from the link it is held on, or on which a denial released it (its fence's record), and was forwarded downstream,
  even empty (its entry filtered: the hold was denied while the `bound` travelled, and its provider spent the answer
  all the same), every later upstream `hold` of it (a route admitting it again, the path's next link) carries
  `rebind`, and the provider binds it as a rebinding, under its window. A `bound` naming the id from another link
  answers an earlier hold of the id, released (the downstream held the id anew elsewhere), and marks nothing. The
  relay holds nothing back and keeps one boolean per relayed hold beside its fence; it forwards a `rebind` its own
  downstream sent.
- **Nothing is parsed:** the relay routes by the hold's address and authorizes it; params, arguments, results,
  snapshots and ops travel as opaque parts. Cost per message: decode the envelope, swap the origin, encode the
  envelope; parts copied once into the outgoing buffer.
- **What the relay keeps:** per relayed hold, its upstream link and its original `hold` message (params copied once),
  which routes `call`, `abort`, `retry` and `release` upstream at once and holds again on the next link; per
  downstream origin, the FIFO of the sender of each `bound`/`state` message in flight, its event tickets, the set of
  upstream links it relayed to, and per upstream link the queue of its relayed calls past that link's window; per
  relayed hold also whether a `bound` that answers it was forwarded downstream, even empty (its re-holds are marked
  `rebind`).
- **Forwarding up:** `hold`, `call`, `abort`, `retry`, `release` with the origin's number; a hold waiting for its
  route is sent when the link exists; a `release` before that drops it. With no upstream link a call is answered
  `unavailable` (it crossed the `loading` notice). **Relays honour each upstream window** (decision "Call windows only
  for untrusted links"): a downstream origin's calls go upstream under that origin; when the upstream link announced a
  window, the origin's relayed calls past it wait in a FIFO per (upstream link, origin) and go as answers free slots
  (the consumer side's window logic), a new call never overtaking the origin's queue (none announced: at once). Queued
  relayed calls follow the relay's own queued calls' lifecycle: when the relayed hold gets `loading`, its unsent calls
  are rejected `unavailable` (they carry the old binding's method indexes) and its forwarded ones are kept; on
  `failed` or `gone` its unsent calls are rejected with that cause; before the relay forwards the downstream's `ack` of
  a new `bound` upstream (which ends the provider's decoding by the old indexes), it rejects every call of that hold
  still in its queue `unavailable` (one that crossed the `loading` notice carries the old indexes; calls arriving after
  that ack were made with the new binding, which a consumer's ack precedes: it acknowledges a `bound` before its
  reference sends the calls parked while it rebound). `abort` takes a waiting call out unsent (a forwarded one is aborted
  upstream, then its slot frees), `release` is forwarded upstream first, then the hold's waiting calls are dropped and
  its forwarded ones free their slots (a call of another hold that takes one reaches the upstream after the release,
  which ends the forwarded ones there: else an honest finite-window upstream counts one call too many and closes the
  link), `closed` and an upstream drop end them as the relay's own; a queue entry is removed before its slot is counted
  free.
- **Forwarding down:** a message from upstream with an origin goes to that origin's provider side, which forwards it
  with its own origin (none for a tab), ids and parts unchanged. **A link answers only for what was relayed over it**
  (owner, 2026-10-24): every entry of a `bound` or `state`, every `failed`, `loading` and `gone` by its hold, every
  `result` and `error` by its call is checked against the relay's table; an answer for a hold or call not relayed over
  the link it came from is dropped (Q1: also one crossing a release). A `bound` or `state` is forwarded with the entries
  left, also with none, its sender kept in the FIFO (decision "Answers go past the window", as for events below): an
  `ack` the relay sent for it at once would credit the upstream's oldest message of the origin, another sender's when
  the upstream is itself a relay (whose provider would then push past its window), so the downstream's acks, in order,
  stay the only credit. A message for an origin from a link the origin relayed nothing to is ignored whole. A `result`
  or `error` forwarded, and a `bound` that carries its downstream hold's first binding, go after the relay's own waiting
  state for that origin (the rule above: a worker's answer whose effect the worker pushed to the server arrives after
  that server state); the upstream host sent its own waiting state before its answer, and the relay forwarded that at
  once. A `bound` of rebindings only (holds answered already, or whose `hold` came marked `rebind`) is forwarded as
  it comes.
- **Events** (decision "Events: fire-and-forget members"): a relay forwards an upstream `event` message at once, never
  dropping it for congestion. A link answers only for what was relayed over it: entries of holds not relayed over the
  link they came from (released, rebound, from an old upstream link) are filtered out and the message is forwarded with
  what is left, also with no entries, its ticket naming its upstream link. A relay never acknowledges an `event`
  message itself: an early ack of a filtered message would consume an upstream ticket of an earlier message still
  unconsumed downstream (two senders behind an upstream relay), so the downstream's acks, in order, stay the only credit.
- **Acks:** the relay forwards each upstream `bound`/`state` at once and returns its `ack` to the upstream link that
  sent it when the downstream acknowledges it (the senders FIFO). A tab served by W workers may have 2W pushes in flight
  (plus the relay's own 2) and the first `bound`s of its holds, each worker's window bounding its own. A slow tab stalls
  only its origin at each worker; other tabs are other origins. Measured: a slow tab through the relay catches up like a
  direct one (a 60 s stall: 0.38 s, 23.7 KiB at 64 KiB/s; before the rework, 24 s and three full snapshots).
- **Upstream drop:** the relay sends `loading { hold }` downstream for every relayed hold on the dropped link, fails
  their relayed calls in flight or waiting for its window `unavailable` (never resent), re-resolves and holds again upstream from the kept
  message (same id, same origin); the new `bound` is forwarded. Acks for messages of the dropped link still in flight
  downstream go nowhere.
- **Downstream drop:** the origin's provider side ends: its served holds are released, its relayed holds forgotten,
  and every upstream link it relayed to gets one `closed { origin }`, which releases the origin's holds and aborts its
  calls there; the origin's number is never used again; messages crossing it are dropped.
- **`gone`** from upstream is forwarded; the relayed hold is forgotten. Relays never make a `gone`.

### Recovery

- After a drop the consumer re-holds every hold of the path over the new link and receives snapshots (a `bound` on a
  bound hold replaces its replicas in one batch, another grant allowed); calls in flight fail like on a disconnect;
  calls made meanwhile park (section 7).
- A slow connection never ends an object: nothing releases a hold for falling behind (the reference count is unchanged).
- A link drop is a departure (section 19).

### Values

- **JSON plus `Uint8Array` leaves**, with a bytes schema type, defined independently of the transport. Every link
  carries the same `Message` through its codec (section 22); parts are encoded at their origin; byte segments travel
  raw, never base64. Same-host calls (no link) pass values by reference.
- Schemas are plain JSON Schema built with `@earendil-works/pi-schema` (decision "The schema switch") and must
  describe data (no callbacks, no native types, no runtime codecs); `format` is an annotation, never checked. Method arguments are
  validated at the provider for every caller against closed schemas (section 5, R7, Q12, Q15); results and state are
  never validated (section 30). Values are immutable by convention once handed over (Delta's rule): nobody mutates a
  value it got, and nothing is copied or frozen to enforce it. There is no development mode (R9): one behavior
  everywhere.

---

## 4. Principals

- The app defines its principal type `P`: JSON, every member of the union with a `kind`, a type alias (not an interface),
  unversioned (owner, 2026-10-22): Chord never persists principals, base code changes every host at once, links stamp
  them. Objects persist a projection with its own schema, never the principal (p2: chat's `Author { kind, id, name }`).
  p2: `owner` (`access: "local" | "relay" | "device"`), `guest` (`session`, `mode`, grant revision), `server`,
  `worker` (`session`). p3: `owner`, `person`, `worker`, `server` (p3's decisions "The principal is identity only" and "Persons, guests
  and links": no guest kind; what a person may reach is data, read by admissions).
- **Links stamp principals.** A caller's own data never sets its principal.
- **The principal key** maps a principal to its object identity (`principalKey`, default canonical JSON; cached per
  principal object; the same function on every host; a facet reads it as `host.principalKey`, §16). It should include
  connection provenance and grant revision, so a revoked grant's objects are distinct from a new grant's **(carried
  over)**.
- **Principals on holds** (slice 4a; owner, 2026-10-23): a `hold` carries `principal?` and `incarnation?`. The receiver
  uses them **only on its parent link**; everywhere else they are ignored and the link's principal and peer
  incarnation apply (a tab cannot claim to be the owner; a relay overwrites what a client sent). Calls carry neither: a
  call runs as its hold's principal and with its hold's incarnation (refines R1/Q13, which stamped calls too). What a
  host sends in those fields when it holds over a route link (towards a child that honours them):

  | The reference was made by | `principal` | `incarnation` |
  | --- | --- | --- |
  | `host.get` / `host.hold` | the host's own | this host's |
  | `ctx.get` in a handler | the handler's `ctx.principal` (the caller's) | the handler's `ctx.incarnation` |
  | `self.get` in a remote object | that object's principal | this host's |
  | `self.get` in a local object or a facet | the host's own | this host's |
  | a relayed hold | the arriving hold's principal | the arriving hold's incarnation |

  So a guest's call on the server whose handler `ctx.get`s a worker type reaches the worker as the guest and gets what
  the guest is granted; two references with different principals are two remote objects. A server object that acts as
  itself towards a worker takes the reference with `self.get` in its own object or in a server root (`host.root`,
  acting as the host), never with the method's `ctx.get` (owner, 2026-11-03; p2's footgun 7): the owner calls
  `Search.rebuildIndex`, whose `ctx.get(IndexScan, { session })` reaches the worker as the owner, and a worker
  factory checking `principal.kind === "server"` refuses it.
- **Upward is a boundary:** a worker's hold of a server type goes over its parent link, and the server ignores
  principal fields from a child, so it acts as the worker, whoever the worker's handler serves. A worker that acts for
  a user towards the server passes the user as data and the server object decides.
- **The caller's incarnation** (R20, Q13): `ctx.incarnation` is the incarnation of the host where the call started
  (from the handshake, or from the hold's field on a parent link), next to `ctx.principal`, not part of the principal
  or its key, never sent as data by apps; it is this host's own for local calls (section 25 uses it as a fence).
- **The admitted origin** (owner, 2026-12-14): an entry point that admitted a child link from a web origin says so
  (`accept`'s `admittedOrigin`; the HTTP links endpoint gives the upgrade's `request.origin`, §23), and every call on a
  hold arriving on that link reads it as `ctx.admittedOrigin`, so server code learns where a page is (whether a browser
  can come back to Pi on this machine's loopback or on an allowed https host) from Chord's admission, never from the
  page's input. It is the link's, stamped like the principal and beside it: not part of the principal or its key (one
  person's tabs on two origins share their objects; each call sees its own link's), not in a reference's sharing key,
  not carried by `ctx.get` (a reference made in a handler acts with the principal and incarnation only) and never sent:
  a hold relayed to another host (a worker) has none there, and server code passes it on as data where a worker needs
  it ("upward is a boundary", above). None for any other call: this host's own, a local object's handler (it acts as
  the host), over a parent or route link, a root, a routine, a job. A context value on the link's context was rejected:
  an object a hold activates keeps that context, so its own work would see its first holder's origin.
- **Revocation** (slice 4b) is a typed app function, not field matching:

  ```ts
  type Revocation = { grant: string } | { device: string } | { session: string };
  const server = createHost<P, Revocation>({
    address: Server(), principal: { kind: "server" }, onError,
    revokedBy: (p): Revocation[] =>
      p.kind === "guest" ? [{ grant: p.grant }, { session: p.session }]
      : p.kind === "owner" && p.access === "device" ? [{ device: p.device }]
      : [],
  });
  server.revoke({ grant: "g1" }, ctx);
  ```

  `host.revoke(r)` ends every object and closes every child link whose principal `p` has `r` in `revokedBy(p)` (compared by
  canonical JSON of each value `revokedBy` returns, computed once per principal; never the host's own principal), and propagates `r` to the children as a `revoke` message on its route links,
  honoured only on a child's parent link, where each applies its own `revokedBy` (the same app code; nothing is
  replayed to a child connected later). Holders of a revoked object get `gone` with `forbidden/revoked` (owner,
  2026-10-24: a reason of its own, so a UI can say "access revoked"); holds still waiting for `load` are ended too.
  Order: the `revoke` message goes out on the route links before the revoked child links close, so a worker's objects
  end `forbidden/revoked`, not `released` by the tab's `closed`. Revocation ends a principal's objects at
  once, whatever references or jobs remain (R11); their jobs get the abort signal and the normal `closeTimeout`.
  There is no re-stamping: a changed grant (mode `write` → `read`) is a revocation of the old one; the client
  reconnects and authenticates anew, and its references re-hold. Reconnecting never restores revoked authority. Work
  started on behalf of a revoked principal in a shared store stops when its reconciling routine runs (R10's window,
  accepted; section 25); there is no revocation hook.
- `local` objects have no principal in their identity; their handlers and references act as the host (section 5).

---

## 5. Object types

```ts
export const Notes = remote("notes", { version, hostAddress, params, state, methods, events, ticks });
export const NoteStore = local("notes.store", { version, params, members });
```

| | `remote` | `local` |
| --- | --- | --- |
| reachable from | any host, across links | its own host only |
| identity | (type, params, principal key) | (type, params) |
| principals, ticks | yes | no |
| factory | `(params, principal, self)` returning every member; `(params, principal, admitted, self)` for a type with an admission (declared `admission` or ticks) | `(params, self)` returning the members |
| arguments | validated once at the provider for every caller (compiled closed schema, R7, Q12); unknown fields rejected; passed by reference on the same host | validated the same way (Q15), never copied |
| results | not validated; passed by reference on the same host | not validated, not copied |
| members | state (JSON), methods (JSON plus bytes) and events (JSON) | plain-data state, methods and events (`event(schema)`), keyed, `queries`, ordered and `cached` members; no `opaque`, no callbacks |
| `ctx.principal` in methods | the caller | the host's principal (none on a client); references a local object makes act as the host |

```ts
// One shape for every caller (slice 15 §1, D149): a member a tick gives exists for a caller only if a granted tick
// gives it; a tick may give other ticks; a tick that gives nothing is a right of its own.
state: { notes: arr(PublicNote), authored: arr(Note) },
methods: { add: method(AddArgs, NoteId), remove: method(RemoveArgs), read: method() },
ticks: {
  write:  { label: messages.message("tickWrite"), gives: ["authored", "add", "remove"] },
  export: { label: messages.message("tickExport") },              // a right that is no member
  manage: { gives: ["write", "export"] },                          // granting it grants both
},
host.serve(Notes, ({ session }, principal, admitted, self) => ({
  notes, authored: () => authoredNotes, add, remove, read,   // given state and events are builders
}), { admit: (params, principal) => constant(principal.kind === "owner" ? allow({ granted: ["manage"] }) : allow({})) });
```

- **Ticks** (superseding slice 15's `grantable(...)` and `flags`; decisions "Ticks replace grantable members and
  flags", "Ticks across versions"): a remote contract declares one shape for every caller and `ticks: { name: {
  label?, gives? } }`, what an admission may grant. `gives` names members (state, event or method) and other ticks of
  the same contract; a member some tick gives (a **given**, or grantable, member) exists for a caller only if a
  granted tick gives it, directly or through the ticks it gives; a member no tick gives is plain, there for everyone
  admitted; a tick that gives nothing is a right of its own (a permission or contribution that is no member, as notes'
  Export). Chord takes the closure: granting `manage` above grants `write` and `export` and the members they give; a
  tick that reaches itself is refused (`notes.ticks.b.gives: a cycle of ticks (a → b → a)`, named at the tick that
  closes it), as an unknown name or a name given twice. The label is a message as data (`MessageData`, §23:
  `messages.message("tickWrite")` of the plugin's `defineMessages`, typed by its catalog), optional in Chord, which
  the access UI renders in the viewer's language (decision "Flag labels are messages", 2026-11-26); declaration
  refuses a label that is no message (`MessageSchema`, the shape only). A contract file may import its plugin's
  `messages.ts` (`plugin-authoring.md`, "What a plugin may import"). A name is one member or one tick, never both,
  across the whole history (types and declaration): an older version's names are read by name. `TickName<C>` is the
  union of a contract's ticks, `GrantedName<C>` of its ticks and the members they give, and `CurrentTicks<C>` (type
  only) the current version's ticks with what each gives, for a helper that narrows a reference by ticks (p4's
  `withTicks`). `ticksOf(contract)` lists the current version's ticks with their labels and what they give (the things
  layer's Who may table reads them). A contract with ticks takes an admission (`admit` required, §6). `local`
  contracts have none. **The types read `gives` exactly**: it is absent, `undefined` or a literal tuple (inline, `as
  const`, or `as const satisfies TickDeclaration<...>`); an optional or widened one (a `TickDeclaration<"photo">`
  variable, a `"photo"[]`) could hold any of its names at runtime, while a provider returns a builder for exactly the
  members a tick gives, so it is refused, its `gives` typed as the message `"declare gives as a literal tuple: inline,
  as const, or as const satisfies TickDeclaration<...>"`; `evolve`'s `addTick`, `changeTick` and `splitTick` take the
  same, and a union refuses (a slot that may be either name, `[choose(flag)] as const`, a union of tuples, of
  declarations, also where one alternative is assignable to another, or of whole tick tables: each alternative may
  give other members). A generic wrapper that declares contracts for its callers (p4's `defineThing`) passes their
  ticks through a `const` type parameter, so the literals reach `remote()`, and types that parameter as `remote`'s
  checked input (`Parameters<typeof remote<…, { show: D }>>[1]["ticks"]`, example in `test/contracts/declare.test.ts`
  "let a generic wrapper ..."), so the check reaches its callers.
- **Followed state members** (ERNDL-1242; decisions 138, 141): `listOf(Row)` declares a list member (its value
  `{ rows: Row[], moreAfter: boolean }`; `moreAfter` stays false for a list read whole, section 11) and
  `whileFollowed(schema)` any other state member that is costly to keep live; both mark the member *followed*: a holder
  has its value, and the provider runs the reads behind it, only while something follows it (a watch, `self.on`, a hold
  that follows it, a derive someone follows; section 11, "Followed members"). Unmarked members are followed by their
  object for as long as it lives, as before. The marks go on state members of both kinds (remote `state`, local flat
  members), given by a tick too (`mine: listOf(Note)` that a tick gives); elsewhere (methods, events, keyed members,
  nested in a schema) declaration refuses them. A version lists its followed members (`VersionData.followed`); a
  followed member's node in the normal form is `{ state, followed: true }`, so a contract without one keeps its
  fingerprint. **The list rule** (decision 138): a plain member may not read a list or
  a followed member. A `self.list` value may back only a followed member, and a reference's followed member may feed
  only a followed member: a plain member whose value reaches a list or a reference's followed member (directly,
  through derives, through a reader's arguments) breaks the attempt naming both (`state member "count" reaches list
  "notes": …`, `… reaches followed member "rows" of app.feed: …`), and a reload's staging refuses such code (its
  recorded `self.get` hands out its followed members as such to the walk). Without it a plain member, which its
  object follows for its life, would keep the list running for every holder.
- **Admission** (slice 14; slice 15 §1.2): a remote contract may declare `admission: obj(...)`, the data its factory
  is handed about a caller besides `granted` (`AdmittedOf<C>`: the data and `granted: ReadonlySet<GrantedName<C>>`);
  a declared schema is an object without a field `granted`. It is not part of the fingerprint and is never validated
  at runtime (its own fingerprint, with the contract's ticks and what they give, is what a reload's staging compares).
  `evolve`'s `admission(schema)` replaces it (the last edit of a version). `local` types have none. Section 6.
- **Names** (owner, 2026-10-27): object type names, host kind names, document (`defineDocument`) and job (`defineJob`)
  names use `[a-z0-9@/._-]`, lowercase, checked at declaration (they become SQL table names in the store, joined with `:`;
  no `~`, so an app may delimit names and ids made of them with it: decisions "Names lose `~`"). A plugin's own name
  is no declared name: it is its folder's path in its root (segments `[A-Za-z0-9._-]`), the host's key for the plugin,
  never stored; the names a plugin declares are the app's to make (decision "A plugin is a folder of a repository").
- **Keyed state members** (owner, 2026-10-26; `local` contracts only): `members: { notes: keyed(NoteSchema) }`; the
  provider returns a keyed document handle; a consumer on the same host takes `ref.notes.at(key)` in its factory (a
  counted pin: the key stays loaded while the consumer lives) or `ref.notes.watch(key, ctx)`/`get(key, ctx)` anywhere;
  an absent key reads `initial()`, a retirement arrives as the `retired` flag (a derive over it carries the flag on).
  Across links, a view per entity (`NoteView { session, id }`) is held as an ordinary remote object. **Named queries**
  (slice 14; `local` contracts only): `members: { sessions: queries(SessionRow, { visible: argsSchema, one: argsSchema
  }) }`; the provider returns what `self.queries` gave, or, as a facade, a reference's `queries` member (`persons:
  store.persons`, listing a subset with the owner's schemas: section 11); a consumer on the same host reads one with
  `self.liveQuery`, `self.count` or `page` (section 11). **Ordered members** (ERNDL-1317, D231, D232; `local` contracts
  only, refused in a remote one's state and events): `members: { rows: ordered(ThingRow, { key: ["thing"], order:
  ["hidden", "name"] }) }` declares rows a provider keeps in memory in a total order: the `order` fields, then the `key`
  fields not among them (as a query's order), one `direction` (`"asc"` by default). Key and order fields are required
  fields of the row (an `obj(...)`) of `str()`, `int()`, `num()`, `bool()` or `oneOf(...)` of one type; strings compare
  by UTF-16 code unit, numbers by value, `false` before `true`. The declaration's `compare(a, b)` is that order, for
  providers to sort with. The member's node in the normal form is `{ ordered: { item, key, order, direction } }`
  (contracts without one keep their fingerprints); `evolve` carries it over unchanged (its edits and `accepts` mappings
  are deferred with the `queries` members', [ERNDL-1318 Chord: evolve and accepts edits for ordered and queries
  members](https://linear.app/earendil/issue/ERNDL-1318)). The provider returns what `self.ordered(attach)`
  gave, or `self.ordered(over, attach)` over a changing input (section 11, "Lists over an ordered source"); a consumer
  on the same host reads it only with `self.list(name, ref.rows, { first })` (or whole, `self.list(name, ref.rows)`):
  the reference's member is a handle, no watchable. **Limits** (decided with ordered members, ERNDL-1317): an ordered
  member is what the factory's own `self.ordered` returned, so a facade re-exposing a reference's ordered member is
  refused at the member check; and a list reads an ordered member through a reference, so `self.list` over the object's
  own `self.ordered` source is refused (both also in a reload's staging). **`cached` members** (ERNDL-1354; `local`
  contracts only, refused in a remote one's state and events): `AccessFacts = cachedFacts({ lines: { row: LineRow, key:
  ["workspace"], indexes: { under: byPrefix("pathText") }, ordered: { … } }, members: { … } })` declares a record of
  named caches: each cache's row schema (a snapshot), its key, the rows it keeps (`where?`, ERNDL-1390: names and scalar
  values, not checked against the row's fields, as the condition is on the table's columns) and the index forms and
  ordered indexes readers may read (the owner's own forms, checked against the row's fields); `members: { facts:
  cached(AccessFacts) }` the member. Its node in the normal form is `{ cached: { <name>: { row, key, where?, indexes,
  ordered } } }` (`where` only when declared), so an index renamed or changed, or a `where` added, is another contract
  (contracts without one keep their fingerprints); `evolve` carries it over unchanged. The owner
  returns `{ lines, members }`: its own `self.cache` handles by name; the member check refuses a missing or extra name,
  anything but this attempt's own cache (a reference's read handle re-exposed included: no facade), and a cache whose
  rows (its cached columns by type, without defaults; a mapped cache's records by the `schema` its `map` came with, and
  one without a schema is refused, the error saying so), key, `where` (exactly the facts', none for none), or any
  declared index or ordered index (by name, its form: kind, columns, `eq`, `where`, order, direction) are not the
  facts'; the cache may have more indexes of its own. Also in a reload's staging. A holder's reference has a read handle
  per name (`ref.facts.lines`), typed by the declaration; it holds no cache and has no reads of its own (a call is a
  `TypeError`, a property it lacks): a step check's `read` (section 6) is its only reader, its reads typed (`get(key)`
  by the key, `index(name).get(...)` by the declared forms, `rows()` by the row). Each read resolves through the
  reference's binding to the caches of the instance the object serves now, so the owner's restart moves every reader
  to its successor's caches. **Host-keyed members** (decision "Documents and table
  rows can belong to a host", 2026-11-09; spec `host-keyed/spec.md` §1): `keyed(schema, Session)` keys the member by
  addresses of a host kind; its implementation is a handle of a definition keyed by that kind (`keyed: Session`; another
  key kind fails the activation), the reference's member takes addresses (`ref.meta.at(Session({ id }))`, checked and
  encoded to the canonical key), and the kind's name joins the member's normal form (`{ keyed, key }`; string-keyed
  members keep their fingerprints). A changed key kind is a change `accepts` can only refuse (a value mapping cannot
  map keys).
- **Methods:** `method()` (no arguments, no result), `method(args)`, `method(args, result)`, `method(undefined,
  result)`. A method without arguments omits them in the API (`ref.bump(ctx)`, implemented as `bump: async (ctx) =>
  …`); `null` is their internal and wire form (owner, 2026-10-22).
- **Implementations** (owner, 2026-10-22): a state member is a JSON `Watchable` the factory returns (a document handle,
  a derive, a reference member, `constant(...)`), never a getter; a method is a function `(args, ctx)` or `(ctx)`; an
  event member is an `EventSource<T>` of the attempt's own (`self.events<T>()`) or a reference's `EventMember<T>`
  (re-exposed); a `queries` member is what `self.queries` returned or a reference's `queries` member (re-exposed: a
  facade, section 11); an ordered member is what the attempt's own `self.ordered` returned; a `cached` member an object
  of the attempt's own `self.cache` handles by its facts' names. Activation checks what the
  factory returned (plugin code): exactly the members it exposes for what was granted (the plain ones and the granted
  ones; a given state or event member is a builder `() => …` called right after the factory, with declarations open,
  only if granted; slice 15 §1.3), methods as functions, state members as JSON watchables (a `NativeWatchable` or
  anything else fails the object `broken` naming the member, Q14), event members as one of those Chord-made values
  (anything else, another attempt's source included, fails it `broken` naming the member), a re-exposed `queries` member
  against its source's schemas.
- **Event members** (decision "Events: fire-and-forget members", owner, 2026-11-11): the third member kind, a JSON value
  an object emits, delivered once to each reference that was bound to the object before the emit and still is when the
  event is sent, never folded, never kept, never sent to a later holder, dropped for a holder that cannot keep up. Over
  a link the provider's holder is the wire hold: references of one host sharing it (§7) get what arrives at their host
  after each bound, also an event emitted before it that was still in transit (decision "References share one wire
  hold"). A remote contract lists them under `events` (`events: { paddle: Paddle, reported: Report }`, `reported`
  given by a tick), a
  local contract marks them in its flat members with `event(schema)`, as `keyed(schema)` marks a keyed member. Their
  schemas describe JSON only (no `bytes()`); a redacted value is a member of its own (a plain one, and a given one
  with more). Types: `EventMember<T>` (the read
  side, `on(listener, ctx): Promise<EventSubscription>`; references expose only it, never `emit`), `EventSource<T>`
  (the owner's, adds `emit(value)`), `EventSubscription` (`stop()`); a listener gets `{ value, at }`. Delivery, wire and
  versions: sections 11, 22 and 27.
- **Reserved names:** `then`, `release`, `state`, `retry` and `granted` are refused as member and tick names at
  declaration (a reference has them; `then` would make an awaited reference thenable).
- **Compatibility (strict, like documents; R6):** a hold carries only the consumer's contract `version` and
  fingerprint, never a description. The provider binds when both equal its current ones, or (slice 7b) when the
  version is one it accepts and the fingerprint equals the one computed from its own history (section 27). Every
  contract change, additive ones included, bumps `version`. Anything else leaves the request unbound `version`:
  `failed { waiting }` with `contract_mismatch` (slice 7a: not the consumer's fault; a publication that fits wakes it,
  §3). The fingerprint covers params, members and ticks (normal form `{ kind: "remote", params, members, ticks }`,
  `ticks` a list sorted by name of `{ name, gives }` with `gives` sorted; D149), not the host address nor the ticks'
  labels: a changed tick (added, removed, renamed, split, another `gives`) needs a new version, as a member change
  does. A consumer whose contract does not
  fit waits on its own request; the provider object and its other bindings are not affected.
- **One kind per name:** a member name has one kind (state, keyed, method, event, `queries` or ordered) for the whole
  history, and a name is a member or a tick, never both, across the whole history. Enforced at the type level in
  `remote(...)` and at declaration at runtime. A remote factory returns every member; the reference has the plain ones
  always and the given ones while granted (§7). A call to a given method not granted fails `forbidden` (the member
  exists), another unknown one `invalid/member`.
- **Params** (owner, 2026-10-21/22): a flat record of required fields, each `str()`, `int()`, `bool()` or `oneOf(...)`
  of string literals, constraints allowed (`str({ pattern })`, `int({ min: 0 })`); no defaults, optional, nested or
  unknown fields. Checked for every caller with one compiled closed-object pi-schema check (a missing or extra field
  fails `invalid/params`). The identity key is the field values in declared order, each escaped, joined with `|`.
  Params are never copied or frozen: the object keeps the caller's object, immutable by convention. A branded field
  (`str<WorkspaceId>()`, any string or number subtype, §27 "Schema helpers") is a `str()` in every respect but its
  type: `ParamsOf` gives the brand, so a swapped id is a type error, and the fingerprint is the plain field's.
- **Arguments (R7, Q12, Q15):** always validated with the provider's schema, whoever the caller is (trusted code is
  not type-checked code: plugins are bundled without type checks), never with a schema a peer sent; object schemas are
  closed (`obj()` sets `additionalProperties: false`), so an unknown field fails `invalid/args` instead of being
  stripped; nothing is copied or mutated; arguments have no defaults (optional fields are `opt()`, handlers write
  `args.limit ?? 50`). Same-host arguments are not checked for plain data (no prototype or getter checks): callers pass
  plain data by convention. Provider schemas compile lazily at first use, cached in `WeakMap`s keyed by the schema
  owner; accepted versions' validators also on first use. Bytes are leaves (`instanceof Uint8Array`, optional length
  bound), never walked. Results and state are not validated.
- **Providers** (`bindProvider(Type, accepts)`, L1): runs `checkAccepts` once per load and reload and keeps the
  validated mappings; per call `checkArgs(provider, method, raw, boundVersion, context)` returns a tagged value,
  `{ kind: "method"; args; result? }` (current-shape arguments and, for an old-version caller, the result mapping back)
  or `{ kind: "call"; args; call }` (the provider's own replacement of a removed method, invoked by Chord, slice 7b, as
  `call(args, ctx, current)` with the object's current members, §27). The binding records whether a mapping replaces a
  method, so only then does an attempt keep its factory's members for it. The
  binding is held only by the served type's registration and by calls in flight (GC-tested; no global strong cache).
- **Errors** (L1, slice 3a): `ChordError` with a code and, for some codes, a reason, a closed union that is part of the
  link protocol (adding one bumps the protocol version; a receiver rejects unknown reasons; a test pins the list):
  `invalid` (`args`, `params`, `member`, `host_address`, `reentrant`, `read_after_bulk`, `cycle`), `contract_mismatch`
  (`updating`), `forbidden` (`revoked`), `gone`, `not_ready`, `released` (`ended`, `closed`, `settled`, `version`, `discarded`; none for a holder's own release), `too_large` (`part`), `unavailable` (`locked`,
  `park_timeout`, `busy`, `storage_failed`, `undeclared`: a registry no plugin serves here, slice 8), `aborted`. A failed check names pi-schema's JSON Pointer path ("unknown field", "missing", else
  pi-schema's message; `~` and `/` in keys escaped as `~0`, `~1`). Plugins throw `PluginError(code, message,
  details?)` for codes of their own; anything else crosses a link as the plugin code `internal` with its message, never
  a stack or a cause; plugin errors never use Chord's codes. An error rebuilt from the wire is not copied and only its
  envelope is checked; a malformed envelope is a protocol error. Chord's root exports `invalid` and `forbidden`, which an
  app's API re-exports, so a plugin throws a decided `ChordError` (decision "Tutorial gaps" (4)).
  **A kept error keeps no code** (decisions "A kept error and an object's creator keep no code", "Kept failures are
  inert copies"). An error kept long would keep the code that raised it: V8 keeps the function and receiver of every
  frame of a stack until it is read as text (a retired plugin generation, every facet a host's `load` loaded), and an
  error of a plugin's own class keeps that class (its methods, what they close over), as a cause that is a closure does.
  So Chord hands errors on and keeps them in two ways (`data/kept.ts`). **Originals go only to whoever is handed the
  error at that moment; everything stored, queued or read later is the kept copy.**
  - **Handed on at the moment** (a call's rejection, a context's abort reason, the report to `onError`, the read whose
    compute threw): the original error, its stack and its causes' (`cause`, an `AggregateError`'s `errors`) made text
    first (`handedOut`). What an app keeps of it (a log of `onError`'s reports, a call's failure in page state) is its
    own choice.
  - **Stored, queued or read later** (every watch's failure call, queued or not, and a watch's opening failure; a later
    read; an object's, a reference's, a hold's, a route's or a source's failed, refused or ended state and last failure;
    an attempt's abandonment and parked cause, its jobs' seal; a readiness refusal; a registry's composition or mapping
    failure; a pending attachment's failure; a job run's outcome; the reports `load` and `reload` return): an inert copy
    (`keptError`), made once where it is stored: an error of the platform's class (ChordError, PluginError, or the
    built-in class it derives from), its name, message and stack as text, a ChordError's or PluginError's code, reason
    and details, its other own enumerable data fields as JSON data (its name, message and stack are read once, guarded;
    every other field, its cause and an aggregate's entries are read as own data fields, never running an accessor; what
    is not JSON is left out), its causes copied alike, read only by the walk. Cause chains are walked without recursion,
    a loop or a shared cause once; neither copying nor formatting ever throws (an error it cannot read becomes one that
    says so). An error Chord made without a stack or a cause is inert as it is. A thrown value that is no error is kept
    as itself when primitive, else as its JSON data, with no prototype where it had none (so a message read from the
    copy names it as one read from the original would: "[an unprintable object]").
  An attempt's first dependency check keeps its cause only while its park lasts. What a parked or broken attempt shows
  of a dependency's failure is such a copy, never the dependency's error: its cause is compared by value, so it keeps
  the first of failures alike, which would be the first retired provider's. Errors that describe a state ("waiting for
  X", "X is loading") and errors rebuilt from the wire are made without a stack.
- **Methods return data,** never objects; an object is handed out as its address and the receiver does `ctx.get`.
- **No callbacks as arguments,** on either kind: behaviour goes through registries, multi-step work through jobs,
  input through flows, runtime services through core objects. Real schemas instead of `Type.Unsafe`.

---

## 6. Objects

### Lifecycle

```
(get) → [admitting] → activating (parked on its dependencies → own steps) → live → ending → ended
              │              └→ failed (backoff) → activating …
              └→ failed (denied): parked until its admission allows
                     live → failed (a runtime failure of the owner, slice 6a: broken, by reload or retry only)
                     live → admitting (its admission changed: sealed at once, slice 14)
```

- **One object per identity.** The first `get` runs the factory; later gets share the object.
- **Lifetime follows from kind and params (Q-A, owner, 2026-10-21):** there is no `lifetime` option and no lazy flag.
  A `local` type with empty params lives as long as the host: started eagerly at host start, never ended by reference
  count (it may hold persisted data, P3, and contribute to registries, R21). Every other `local` type and every
  `remote` type lives while referenced (`linger` keeps it briefly after the last reference). No remote object has host
  lifetime: its identity includes the principal, and long-lived parts belong in a local shared store. Below,
  "host-lifetime object" means a `local` object with empty params. Running and finishing job runs keep their
  object alive as a count, not as references, while an attempt is live or activating ("Slice 6a small items" (12)); when
  the count reaches zero with no holders, the object ends (§15).
- **Activation** (one fresh attempt each time, bounded by `readyTimeout`, its wait for the previous instance's
  teardown included): an attempt of an admitted type first runs its `admit` ("Admission" below); the factory runs; singleton documents take `initial()` and, on the object's first activation,
  persisted documents load and its tables' definitions are checked and migrated (slice 6a; the deadline paused during
  eager migration work); its requests are made (`self.get`, `self.registry`, keyed pins), and the attempt is
  **parked** until every one is live and hydrated (below; the deadline paused); then its own steps run under the
  deadline: natives open one after another, followed sources attach, the returned members are checked (section 5),
  derives compute; routines start (slice 5). The object goes live when all of that succeeded. What runs at activation
  is what its plain members read (ERNDL-1242): in a version with followed members the object follows its plain state
  members and every reader (and own `self.query`) no followed member alone reads (one a method reads through a
  derive's `value` included), for the attempt's life; the readers only followed members read open when something
  follows them, after activation, and do not park it. Whichever attempt the object runs (the live one, a restart's
  activating successor) also follows each followed member its holders demand (section 11, "Object-level demand"), so a
  successor opens what its holders read and they move to a value in one frame; a reader whose last follower left while
  the attempt waits on it is not waited for. A version without followed members pays none of this: no follows, no
  reader armed, no walk (D134). Calls wait behind its
  **gate** until then.
- **The seal fence** (owner, 2026-10-26): every attempt has a seal token (a job run invocation its own, for its state
  changes and outcome). After the seal, new work through the attempt's handles is refused at use (`self.tx`, `ctx.get`,
  a job or routine start); commits are checked when they enter the store's commit step (sealed: rejected `released`,
  nothing written) and at adopt (sealed during the SQL: durable, adopted into the object's documents, its staged job
  changes adopted into the object too: decision "Second spec review: the majority" (3)); at the seal a transaction not yet in the step is aborted and the line released, a started step
  finishes before teardown completes; cleanup (references, presence, activity counts) still runs. A change of an
  admission to another value seals too, but passes by the calls that committed ("Admission", "A call that committed
  answers").
- **Ending** (slice 1, 2): new calls are rejected; every caller of a running call gets `released` at once; the
  handler keeps running in the background under an aborted context and its `self.tx` throws `released` (a running
  method can change nothing after the end). Each call runs under a context aborted by its caller and by the object's
  end (linked until the call settles: to the attempt's one controller, or on an admitted attempt through an abort of
  its own that the attempt aborts, so a change of its admission can pass by a call that committed; a caller's
  cancellation aborts only its own call); a call whose caller context is already aborted is rejected before its
  handler runs. Then the **drain** waits for the
  handlers' own promises, bounded by `closeTimeout` (`drain_timeout` reported), natives close in reverse order,
  documents are dropped, derives detached, and references released last (closes may use them). Routines stop and jobs
  follow their rules (slice 5).
- **A live object can fail** (owner, 2026-10-26): a runtime failure of the owner (a `migrate` failing on access, a
  stored version newer than the code) seals the live attempt and makes the object `failed` (`broken`): calls reject
  with the cause, state members keep their last values, natives close, documents stay on the object; recovery by
  reload or `ref.retry()`; live dependents stay live. Its references keep following every member (its own and
  re-exposed ones) until the commits admitted before the seal adopted and published once, then take their last values
  (audit A10, 2026-10-30: one rule, as restarts), and a retry's factory waits for that.
- **Parked on its dependencies** (dependency model §3, slice 7a; supersedes R18's dependency deadline and backoff): a
  dependency is what an attempt declares and needs before it goes live: `self.get` (local or remote), `self.registry`,
  keyed pins (`at(key)` on another object's keyed member); `self.follow` is the attempt's own step, not a dependency.
  While any dependency is not live (and hydrated), the attempt is parked and its object shows:

  | Its dependencies | The object shows |
  | --- | --- |
  | any `loading`, none failed | `loading` |
  | any `failed` | `failed { waiting }`, `retryAt` undefined, error `unavailable` "waiting for X: <root cause>" (X the first failed one in declaration order, the root cause found through its message's "waiting for …: "; always these two, so a ring of waiting attempts settles after one round; within 500 characters, X's label clipped first, fix round 1) |
  | one failed with `invalid/cycle` (a dependent off the ring) or `forbidden` (an `authorize` that refused it: authority, M§3.6) | `broken` with that error: nothing heals it but `ref.retry()` or a reload |
  | one `ended` (revoked, its host closed) | `broken` with that error: the request cannot come back |
  | one denied by an admission (slice 14; checked before the `forbidden` row) | `failed { denied }` with that error: it stays parked and goes on when the dependency is admitted; no `parked_long` |

  **Nothing times out while parked:** no dependency deadline, no backoff (only `parked_long`'s diagnostic report, below); the attempt's `readyTimeout` deadline is paused
  (as eager migrations pause it) and resumes with the budget left; the identity backoff stays for the object's own
  `transient` failures only. **Wakes:** the parked attempt checks again at every change of a dependency (live,
  loading, failed, a new cause compared by value, ended, and its first outcome, below), coalesced per object after the
  batch that caused them (a change while it checks or loads pinned keys is remembered); it never re-runs its factory.
  A parked attempt keeps its documents, declarations, requests and seal token, and holds no natives. **The dependency
  check is the boundary:** once all are live (and the pinned keys loaded), the own steps run; a dependency that leaves
  `live` afterwards changes nothing (R18 after live: the object goes live; its calls through that reference meet its
  state). **Retry passes on:** `ref.retry()` (or a `retry` message) on an object parked `failed { waiting }` passes on
  to its failed dependencies (audit A5, 2026-10-30): on one host one retry's walk keeps a visited set, so a diamond
  retries a shared dependency once; across links the `retry` message carries a hop budget (`hops`, 16 from the first
  host, one less per host, dropped at 0), so a waiting ring across hosts passes it round until the budget runs out
  (starting no attempt) and a diamond across hosts may retry a shared dependency twice (harmless). A `broken` or
  `transient` one starts an attempt, a parked one passes it on, a request waiting unbound in an index is left as it is
  (an event wakes it), a refused hold over a link re-runs its start. A `retryOn` wake while parked does nothing. When
  a parked object's last reference goes, it ends at once (it is not live: no `linger`) and releases its requests.
  `broken` is only for an object's own code, cycles and authority; no failure keeps references (the R18 retry trigger
  is gone: parking replaces it).
- **Dependency cycles are rejected (Q5):** every object instance has a uuidv7 instance id, minted at its first
  attempt; an object that restarts gets a new one, so an old chain never matches (slice 4b, the first user; D4,
  owner, 2026-10-24). On one host, at
  `self.get(B)` during A's activation Chord follows the waiting edges of activating objects from B; reaching A is a
  cycle. Across hosts, a hold made during an activation carries the activation chain of instance ids in its header
  (bounded; ignored from untrusted links): the provider rejects the hold when the instance being activated is in the
  chain (slice 4b; on one host slice 1; at most 32 entries; locally created objects inherit the activating chain). A
  cycle fails the activation `broken invalid/cycle` with the cycle as cause ("A → B → A"), and every other activating
  object on it the same way; no references are kept. A dependency failing with `invalid/cycle` makes its dependent
  **broken** with the same error (owner, 2026-10-24: it would wait on a ring that never heals); dependents that are not
  on the cycle break too, and a reload or `ref.retry()` recovers them. The walk on one host follows the waiting edges
  of activating and parked attempts (exact). Checked again after a reload. Cost: O(chain) per declared reference,
  only during activation.
  **The gap: rings across hosts started at the same moment** (owner, 2026-10-29: no probe): a chain is fixed when its
  object is created, so a cycle entering an object already activating is not detected. Example: A on the server and B
  on a worker start at the same moment, A declares B and B declares A; the holds carry `[A]` and `[B]`, neither finds
  the other, and without a dependency deadline both stay parked. It is made visible: an attempt parked longer than its
  `readyTimeout`, whatever its blocker (audit A11, 2026-10-30), is reported once per parking episode as
  `parked_long { object, waitingFor, state, since }` (`waitingFor` the blocker's label, `state` `loading` or `failed`); nothing fails or retries. A cycle is a plugin bug; **the guide's four
  rules** for plugin authors and agents (host README): (1) a factory declares only what the object needs, never a type
  that needs it back; (2) back-references and occasional lookups go into methods and routines (`ctx.get`); (3) data
  flows up through state and registries, not mutual `self.get`; (4) host-lifetime objects on the server never declare
  worker types in their factory.
- **Failed:** a broken part fails the whole object: a throwing factory, document hydration or `migrate`, a failed
  open, a derive that throws on its first computation during activation. After the object is live, a throwing derive
  fails only its own member (`broken`, W1). The cause is tagged and decided by Chord from where it failed:

  ```ts
  cause: { kind: "transient"; error: ChordError }   // the object's own effect failed (an open, a follow): backoff
       | { kind: "broken"; error: ChordError }      // its own code (factory, derive, hydration, migrate), a cycle, authority
       | { kind: "waiting"; error: ChordError }     // not its fault (slice 7a): no provider, no fitting version, a
                                                    //   dependency failed; retryAt undefined, woken by an event
       | { kind: "denied"; error: ChordError }      // its admission, a dependency's or a route's refused the caller
                                                    //   (slice 14): no backoff, woken by the decision
  ```

  Only an `open` may choose `broken` itself (`throw broken(error)`, e.g. invalid configuration). **Transient** causes
  get a **backoff per identity** (1 s doubling to 60 s; a map holding no object, so a failed object is collected after
  its last reference while its window runs; concurrent gets share one attempt; success resets). **Broken** ones are
  retried only by a trigger. Triggers (for both): `ref.retry()`, a plugin reload (slice 7b, §21) and wake signals the factory
  declares with `self.retryOn(...readables)` (slice 8; anywhere in the factory: the factory specifies, Chord installs
  the watches before natives open, so a failed open still has them). Every trigger works like `ref.retry()`: the
  backoff window is skipped, an attempt starts now, holders are told `loading`. `retryOn` sources must live independently of the
  attempt (registry values); a reference's member is a type error. A facet cannot fail
  after `load`: its setup only declares (a throwing setup leaves its plugin out of `load`, reported in `load`'s
  `failed`; decision "Per plugin at startup and reload"; owner, 2026-10-26, 2026-10-30). A failure an object shows is
  kept as an inert copy (section 5, "A kept error keeps no code").
- **What an object keeps of its creator** (decision "A kept error and an object's creator keep no code"): an object
  is made under its first getter's context (a method's `ctx.get`, a factory's `self.get` during its attempt's
  activation, a root, a hold), without that context's cancellation (one getter's cancel does not end a shared object).
  It keeps the rest of it only while its first activation runs: that activation is its creator's work (old work during
  a reload, §21; its opener's gate waits; the route whose admission asked for it). Once that activation ended (live,
  failed, abandoned) or the object ended, it keeps only the creator's telemetry (the parent of the spans its later work
  makes, and the metrics that work counts), and every context made from it (its attempts', their openers', routines',
  follows', documents') sees the cut: a long-lived object made under a short call keeps neither that call, nor the
  attempt or object that made it, nor their code. **A limit:** a first activation that stays parked keeps its
  creator's chain until it goes on or ends: parked on its dependencies it shows `loading` or `failed { waiting }` and
  is reported `parked_long`; parked on its first admission's denial it shows `failed { denied }` (no `parked_long`, as
  for any denial) until it is allowed.

### Admission (slice 14; `slice-14.md` §2; `host/admission.ts`)

A factory is synchronous: it cannot read data about its caller before it builds the caller's object. A remote
type's **admission** does.

```ts
export const Transcript = remote("transcript", { version: 1, params: { session: str() },
  hostAddress: ({ session }) => Session({ id: session }),
  admission: obj({ mode: oneOf("read", "write") }),          // the data's schema: not in the wire fingerprint
  state: { title: str() }, methods: { say: method(str(), str()) }, ticks: { speak: { gives: ["say"] } } });
host.serve(Transcript, (params, principal, { mode, granted }, self) => ({ title, say }),
  { admit: ({ session }, principal, self) =>
      self.derive([self.get(SessionAnswer, { session, person: principal.id }).mode], ([mode]) =>
        mode === "none" ? deny("no access") : allow({ mode, granted: mode === "write" ? ["speak"] : [] })) });
```

- **Remote types only.** A contract that declares an `admission` or ticks is served with `admit`
  (the types require it); `admit` for any other, or on a `local` type, is a declaration error. `admit`'s `self` (`AdmitSelf`) has `get` (and `at(key)` on what it gets), `registry`, `derive` and
  `liveQuery`, nothing else: an admission decides and owns nothing. The value is plain JSON, small and rarely
  changing (a mode, a role): an object, `allow({ granted: [...], ...data })`. **`deny(reason, message?)`**
  (slice 15 §2): `reason` is English, for logs, the message of the `forbidden` error; `message` is a message as data
  (`MessageData`, `{ namespace, key, params }`, §23), what the person sees, rendered by their client in their language.
  It travels as the error's `details.message`: in the denied object's `failed { denied }`, in a call's `forbidden` on
  it and in the `forbidden/revoked` of the calls the denial cut. A denial whose message changed is a new decision (a
  new failure for the holders, nothing rebuilt); a message that is no `MessageSchema` breaks the attempt.
- **Granted** (slice 15 §1.2, D149): `granted` names ticks. A name that is no tick of the contract (a member's name
  included: members are granted through the ticks that give them) breaks the attempt, naming the contract and the
  name (`its admission granted "add": no tick of its contract`). Chord compares decisions by the closure of the listed
  ticks (D153 Q8): the same ticks in another order, repeated, or with ticks a listed one gives are the same decision,
  no rebuild (`["manage"]` is `["manage", "export"]` when `manage` gives `export`); the closure is read as bits of the
  version's tick indexes (each tick's closure precomputed as two 30-bit words, a contract of up to 60 ticks), its
  sorted names above. The factory gets `granted` as a set of the closure's ticks and the members they give, one set per
  version and closure while a decision holds it (weakly), so `granted.has("export")` and `granted.has("add")` read
  alike; Chord builds and exposes only the granted given members.
- **Admit.** An attempt of an admitted type runs `admit` before its factory, one microtask after its start, and
  parks on its requests with the existing parking. The admission phase does not wait for the previous attempt's
  teardown; only the factory does.
- **Decide.** With every request live and hydrated the decision is read: `deny` parks the attempt and the object
  shows `failed { kind: "denied", error: forbidden(reason, { message }) }`; `allow(value)` runs the factory with `value` (`granted` a set). A
  value that is neither breaks the attempt.
- **Watch.** From its allow on the attempt follows the decision and its sources through the host's publication: a
  change takes effect in the flush of the batch that changed it, also while the attempt opens its natives and on
  an old attempt that drains for a reload.

  | What happens | The attempt | Calls running on it | Holders |
  | --- | --- | --- | --- |
  | an equal value (canonical JSON) | nothing | | |
  | a source is loading: its provider restarts, a link is down | **keeps its last decision** | go on | unchanged |
  | another allowed value | sealed, a new attempt admits | rejected `unavailable`; one that committed answers with its result | `loading`, then `bound` |
  | `deny` | sealed, the new attempt parks denied | rejected `forbidden/revoked`; one that committed answers with its result | `failed { denied }`, in that flush |
  | a source failed or ended; reading the decision throws | sealed, the new attempt parks on the source | as for another value | `failed { waiting }` |

  No drain on a seal: callers of the calls that did not commit are rejected at once and the sealed attempt publishes
  nothing more (a commit admitted before the cut stays durable). Its teardown runs in the background, as any
  ending's; the next factory waits for it. A call that crossed a seal on the wire waits at the gate and runs on the
  next attempt under its value.
  **Two limits, accepted:** a source whose successor fails or parks after a reload seals every object that reads
  it; a source whose new contract the readers' version does not fit (`contract_mismatch`) is failed, not loading,
  so in a rollout, server first, every admitted object on a worker is sealed until that worker's step. **Admission
  sources `accept` their previous version.**
- **A call that committed answers** (ERNDL-1721). Problem: a caller whose own write takes a tick it was admitted with
  (the last thing of a kind it may make, a lower role of its own) was rejected `unavailable` for a write that went
  through, and a retry made a second thing.
  - **Committed:** a call is committed once a commit under it passed the seal fence: it entered the store's step, or
    it adopted in memory (a transaction that changed nothing commits nothing). A commit that entered the step counts
    even when its step check then refuses it: the call answers with that refusal, as it would without the seal. A
    commit of a call it made on this host counts as its own: the call chain carries it up (`CallNode.commit`, through
    `DocumentsOwner.committed`); one made for it on another host does not (the chain stops at the link).
  - **Spared:** no change of its admission cuts a committed call, a denial included (decisions.md, "A call that
    committed answers through a denial"): its caller gets what its handler returns, and the new admission holds from
    the next call on; a call that did not commit is rejected, `forbidden/revoked` for a denial, `unavailable`
    otherwise. Its ctx stays unaborted, so the calls it waits on answer; its own object's transactions after the seal
    are refused `released`, as on any sealed attempt; the teardown's drain waits for it (so the next attempt's factory
    waits for it too, up to `closeTimeout`), and its caller can still cancel it past that drain. Over a link the
    same: another value shows `loading`, which keeps the hold's calls in flight, each answered by the instance it runs
    on; a failure, a denial included, unbinds the hold, and the provider leaves a committed call to its instance
    (`unboundByFailure`: a served call is a node of the call chain, so a commit under it marks it).
  - **Until its answer settles, two transitions end it**, as they end the current attempt's calls; the exception is
    that readmission's alone, and the object keeps the sealed attempt until then. The object's end (`released` on its
    host; over a link a removal of its type answers the call `unavailable` "… is not served here", §21), at once. A
    reload's commit (`released`): new code replaces the call's, and the call ends once its sealed attempt's drain is
    over, at once when it is (always for a restart: a live object's attempt ran its factory only after that drain), so
    one that finishes within the drain still answers. Retiring the call adds no wait to the reload commit. A retry's
    report still waits for its dependency check, which can follow the old drain. The drain waits for no successor
    (§21). A call spared on code the reload replaced already, by a readmission that app code inside the reload's fate
    makes (a routine's stop, an opener's abort), is retired as it is spared. A call a readmission spares on a restart's
    draining old attempt drains with it and ends at its seal. A denial (whichever path shows it) and a failure of the
    successor (its factory, a live failure) end nothing of it: the call answers.
  - **A limit:** a spared call that waits on its own object (calls it, `ctx.get`s it and waits for it live, or waits
    on an object that needs it) waits for the successor, which waits for this drain: it stalls until `closeTimeout`
    and then fails `released`. After a write that may change its own access, a handler answers without waiting on its
    own object.
  - **Cost:** §30 ("an admitted object", "a commit past the seal fence").
- **A rebuild keeps the admission's requests** until a later attempt's admission bound its own: a source held only
  by admissions never ends across a rebuild.
- **What a denial keeps** (ERNDL-1536; decisions.md, "A reference that goes away keeps its last state"; it
  replaced "a denial keeps no value"). Access withdrawn is a failure like any other for the denied object's
  references: their sync reads keep the last state (member values, `ref.granted` and its given members, the last
  grant), a watch gets one `failed` call and stays open, a derive over a member computes on its last value, and calls
  reject (`forbidden`, `forbidden/revoked` for those in flight, except one that committed: it answers with its result,
  "A call that committed answers"). Over a link the consumer keeps its replicas, unbound.
  The next allow binds again: fresh values (a watch's next value whole) and the new grant. Nothing new arrives while
  denied (the provider released the hold); what arrived is out anyway. A UI hides what `ref.state` says is denied.
- **A failed admitted object follows its admission** (code review 1): an object whose factory broke, or that failed
  live, still shows a denial at once, `failed { denied }` in place of its failure, its references keeping their last
  values and its holders out of presence; its failed factory is not run for that. Another allowed value retries it, as a
  wake signal does; a source that fails meanwhile changes nothing.
- **Dependents** of a denied object show `denied` and heal with it (the parked table above). `ref.retry()` on a
  denied object only passes on to the admission's failed dependencies.
- **No jobs in an admitted object** (`self.job` there is a declaration error, in staging too). Work for a person
  lives in a `local` store, carries the person in its arguments, and asks the person's access again on every run.
- **Linger:** a lingering object without holders whose decision changes ends. Presence: §19. Staging: §21.

### Step checks (ERNDL-1354)

Problem: a permission and the write it permits must be one decision. Checked before the transaction, a revocation can
land between the check and the write; so plugins kept a queue of their own around every such write (p4's `commitIf`).
A transaction declares the check instead, and Chord runs it in the commit step:

```ts
self.tx(async (tx) => {
  tx.check((read) => mayLink(read(access.facts), caller, workspace, thing) || refuse(messages.mayNotLink));
  tx.put(t.links, { workspace, thing, of: kind });
}, ctx);
```

- **Where it runs:** in the commit's first phase (`"check"`, before its retirements, creations and writes), against the
  caches as adopted plus the overlay of its group's earlier steps (section 10, "Cached tables"); so a revocation
  committed before the check's step is seen, also one in the same group. A check is a synchronous pure function of what
  it reads: a group that rolls back runs it again when its commits run alone.
- **What it reads:** only through `read`: `read(cache)` for one of the object's own caches, `read(ref.facts)` or
  `read(ref.facts.links)` for another owner's (a `cached` member, section 5, typed by its facts), each a view through
  the step. `read` and
  its views are valid only while the check runs (`invalid/args` after). An own cache read directly shows the adopted
  state, without the group's earlier steps: inside a check, read through `read`. A `cached` member whose owner has no
  live instance refuses the commit `unavailable`.
- **Synchronous:** the check runs to its end in the step. A function returning a promise is a type error (`tx.check`'s
  callback returns `CheckResult`, which no promise is), and from untyped code its promise refuses the commit
  `invalid/args` (its own outcome ignored, no unhandled rejection).
- **A refusal** is any throw: the commit rejects with that error unchanged, nothing of it is written or adopted, and
  the object stays live (no `broken`, unlike a step the store refused). Chord has no `refuse` helper: the plugin throws
  its own error (p4's carries a message as data).
- **A check without writes** still commits (a seq, the metadata, an outbox commit with no writes), as any commit with a
  staged write: Chord has no read-only commit step, and a plain read outside a transaction answers what such a check
  would without a decision to make one with.

### The factory principle

```ts
host.serve(NoteStore, ({ session }, self) => {
  const notes = self.document(NoteDoc);                                    // section 9
  const index = self.document(Index);
  const count = self.derive([index], ([i]) => i.ids.length);           // section 12
  const watcher = self.open(async (context) => watch(dir, { signal: context.abortSignal }), (w) => w.close());   // section 13
  self.onLive(async (ctx) => { for (;;) { await sleep(HOUR, ctx); await cleanup(ctx); } });   // section 14
  const imports = self.job(ImportJob, { run, finish });                 // section 15
  self.contribute(Http, { routes: { … } });                             // section 17
  const info = self.get(SessionInfo, {});                               // start data, section 18
  const catalog = self.get(Catalog, {});                                // section 7
  return { index, count, add: …, startImport: … };
});
```

- Synchronous and declarative: no awaits, no side effects; async work happens in activation (opens), in calls, in
  routines and jobs. What must be read about the caller before it runs is the admission's (above); `self.job` is
  not declared in an admitted type's factory.
- **`self.events<T>()`** (decision "Events: fire-and-forget members") declares an event source of the attempt, in any
  factory (local or remote, any params: events are never persisted); in staging it returns an inert handle. It belongs
  to the attempt: an `emit` after the attempt's seal throws `released` (the seal fence). A restarting object's old
  attempt emits until its seal (section 21).
- Handles stay valid for their attempt's life (owner, 2026-10-26: documents and the line belong to the object; each
  attempt's handles carry its seal token and definition version); nothing is "read at use" or re-fetched.
- On a reload the factory runs again: in staging against a recording `self` (declarations only), then for real; every
  live object restarts (same documents; its running calls and the calls they cause finish on the old attempt, the new
  factory runs once that drained), objects of a removed type end and their holders wait (section 21).

### Pattern: shared store, per-principal views

```
NoteStore {S1}          local shared store: the stored notes, once
   ▲ self.get                 ▲
Notes {S1} as owner      Notes {S1} as read-only guest
 granted "authored", "add"   granted nothing: its plain members only
```

Heavy or shared parts (a Durable watch, a prompt watcher, a sandbox, a store) live once in a `local` shared store;
per-principal `remote` views get it and expose what their principal may see. Authority is the view's; the store is
trusted and acts for the host. Views read one value from the store (a redaction is computed once per store, not per guest; section 12). Any plugin uses this pattern with the same primitives; base code is not special.

**Worker-wide native owners:** the facet cannot `self.get` a type it serves, so an owner of a per-session native (an
inbox watcher, a sandbox) is a `local` object with empty params (host lifetime) that reads its session from the core's start
data (`self.get(SessionInfo, {})`, read in its opener). Paths are derived by the plugin from generic start data (the
data directory), never provided per plugin.
Such an object cannot `self.get` a session-scoped object in its factory (the session is known only after activation):
it gets one with `ctx.get` in a routine or method (R22). A `get` with params computed after activation is added only
if a real case needs it.

**Natives that follow a relocation:** the native is a stable manager (`self.open` once); a routine on the session
location switches its internal resource (the watched directory) and bumps a generation, so late events from the old
location are dropped.

---

## 7. References

| Where | API | Released |
| --- | --- | --- |
| a factory | `self.get(Type, params)` | when the object ends |
| a call | `await ctx.get(Type, params, { readyTimeout? })` | when the handler settles |
| outside | `await host.get(Type, params, context, { readyTimeout? })` / `host.hold(Type, params, context, { readyTimeout? })` | `release()` |

- **`host.get`** (and `ctx.get`, `host.registry`) resolves with a reference once its object is live and **hydrated**
  (every state member of its binding has a value). It waits while the reference is `loading`, `failed { transient }`
  or `failed { waiting }`, up to its `readyTimeout` (default 60 s, the caller's choice), then rejects with the last
  cause; only `failed { broken }` and `failed { denied }` (slice 14) reject at once (owner, 2026-10-29, decision
  "Getters wait through `waiting`"). A
  getter that gives up releases its reference. **`host.hold`** returns a reference at once that follows its object
  until released (loading, live, failed and retried as its object is, loading again while its link is down) and never
  rejects; only invalid params throw (checked at once: design audit 7, 2026-10-27), and a use before `load` (`not_ready`,
  §3). A type not served where it goes is `failed { waiting }` (§3; slice 7a), reported `unbound_long` after 5 s. Its `granted` is empty until its first binding (slice 3b, slice 15). A UI holds and shows
  `ref.state`; code that needs the object now gets it, with the patience it passes. There is no `state: false` option
  (C8) and no `optional` flag.
- **Given members on a reference** (slice 15 §1.4): a remote reference has its plain members always and `granted`, the
  set of names its binding was given (its ticks and the members they give). A given member is the member (the same
  object each time) while the binding granted it, else `undefined`; until the reference was first live or denied every
  given member is there, so a factory wires a `self.get` dependency that has not bound yet (its reads and calls fail
  `forbidden` once it binds without the grant). `granted` is the reference's own: the grant of the last binding it saw
  live, at the reference's version (review round 2); kept while it loads, waits, fails or is denied and once it ended
  (its last state, below), empty before the first. **An older consumer's grant** (decision "Ticks across versions";
  ERNDL-1358) is its version's names, by one rule: **a tick of its version counts as granted only when every member it
  gives there is; a member removed since counts as granted when a tick that gave it is granted.** In full: a tick of its
  version when every tick it became (`tickMapping`, §27) is granted (a rename reads back under its old name, a split
  only when all its targets are granted, a removed tick never) and every member it gives at that version (through the
  ticks it gives too) is granted, so a member moved to another tick takes the tick away from a holder without that tick
  (v1's `work` gave `exec`, v2's `run` gives it: a v1 holder granted `work` alone has neither); its version's given
  members by name under the current grant; and a given member removed since through the ticks of its version so granted
  that gave it (it is in no current grant; the provider's replacement or mapping serves it, §27). `grantedAt` in
  `contracts/contract.ts`, one set per version and grant, kept weakly; the same on this host and over a link, where the
  provider sends it (`bound.granted`) and decodes the hold's calls by it, and the call's own grant check reads it.
  Member availability for an older consumer is this set, by name. In the types given members are optional
  (`if (ref.add) await ref.add(args, ctx)`). A UI reads a held reference through its binding (`useLive`,
  `TuiScope.live`, §23), which follows the reference's state and its `granted`.
- **References are the only indirection** (owner, 2026-10-29; supersedes 6a's member source per object and 7b's
  hand-over): a consumer's watches and derives over `ref.member` attach through the reference's member, which passes
  the subscription straight through to the object's own document or derive (no extra hop, no copy: the commit's value
  and ops by reference). When what the reference points at changes (a new object instance after a factory re-run:
  reload, retry, restart; a new object after its type was removed and served again; another grant), the reference
  moves its subscriptions to the new one and sends one frame, a diff from the last value (consumers' derives recompute,
  a failed one heals; a member the new binding lacks fails: `forbidden` when not granted, else `invalid/member`). While it points at nothing, its members
  keep their last values (a pointer, no copy): while loading (a restart's successor not live yet, a retry) its watches
  get no call (`ref.state` says `loading`); while failed (a live failure, its version refused, its type
  removed, a failed dependency) they get one `failed` call with the cause's error and stay open (decision "Failures are
  watch calls"); a reference that never had a value reads `not_ready` while loading and its failure's error while failed, and its
  watches wait for its first values. A member the new binding lacks is not a failed reference: it fails (`forbidden` for a
  given one; reads throw it, watches get one `failed` call) until a later binding brings it back. Keyed watches and pins
  re-pin on each new instance the same way (a key keeps its last value until the new instance has loaded it); a
  dependent's factory pin is still loaded before the dependent goes live. Once hydrated, a reference has last values
  for every state member of its binding, read or not (a followed member while followed; one its hold declared, for its
  life): when it detaches it takes them at its version from the outgoing instance (through that instance's mapping for
  an older version), keeping no node of it. After a `failed` call, the next good value arrives as `[["r", value]]` even
  when unchanged; a watch opened while failed starts at the last value and gets the failure once. No source, mapping,
  document handle or pin of an instance outlives it through a reference: a detached reference keeps only plain last
  values and its failure; an ended one drops its bindings and keeps such plain values (below, "A reference that goes
  away"); stopping a keyed watch drops its pin. A host-keyed member of a
  reference (§5) takes addresses of its kind, checked and turned into canonical keys before its reads and pins. Derives over a failed reference member compute on its last value (a contribution built on it stays); only the
  member's own watches get the `failed` call, and `ref.state` shows the failure (owner, 2026-10-29). A re-exposed member is
  the re-exposing object's reference member, followed the same way. Over a link the same rule: the replica keeps its
  last values readable while its hold is failed. Nothing outlives its object instance and nothing is handed between
  objects. A reference joining a shared remote object (below) does not acquire another reference's last value: "seen"
  means a value this reference received while live. Joining an object that is not live (loading, failed), it has
  seen no member; joining a live one, it has not seen the members failed or missing from the binding. Until a
  value arrives for such a member after the join (read or not, while its watches exist or not), the member shows no
  last value (reads throw its error and a watch on it waits for that value, as on a fresh failed snapshot, section 11
  "A source with nothing to start a watch at"; holding and vanishing keep none);
  from then on its own last-value rules apply, across later failures, rebinds and a private retry.
- **References across a reload** (slice 7b §6): a reference is never ended by a code change. Its object restarted: it
  follows the old instance while that serves its version, then the new instance (above; a hold over a link gets a fresh `bound`, §22). Its version no longer accepted, or a member of it refused (`contract_mismatch`): it leaves the object and waits
  unbound (`failed { waiting }`) with its last values; the object and its other holders stay. Its type removed: it
  waits unbound `not_served` with its last values; a publication that serves the name again binds it to the next
  object (a new object: its in-memory documents start over from `initial()`, persisted ones load again). On a removal
  the references take their last values at the seal: a commit admitted at that moment is stored and loaded by the next
  object, but not in the last values they show while they wait (accepted: deferring it would need new state on the
  waiting path, owner, 2026-10-29) (one frame, watches and derives heal, keyed pins re-pin, parked calls flush or reject, presence lists it
  again). A reference of an older version a provider accepts reads its state members through the object instance's
  shared mapping for its version (and keyed members per key), and its calls are mapped forwards and their results
  back, or run the provider's replacement of a removed method (`checkArgs`) with the members of the instance it runs
  on (§27: a replacement started before a restart finishes on the old instance's, as a handler does). A reference
  knows its version from the
  contract token it was made with; one made by outside code keeps the token its caller passed (Chord reloads no caller
  code).
- **Members:** each state member of a reference is a watchable of the provider's member (a replica over a link);
  watches taken through a reference belong to it and end when it is released. Methods are functions (`ref.add(args,
  ctx)`, `ref.bump(ctx)`). Event members are `EventMember<T>`s (decision "Events: fire-and-forget members"):
  `ref.paddle.on(listener, ctx)` installs a subscription at once, bound or not, and resolves (it rejects `released` for
  a released reference and the context's abort reason for an aborted one); it lives until `stop()`, the context's abort
  or the reference's release. It receives events while the reference is bound to an instance that has the member
  (granted it) and shows it live: none while `loading` or failed, none while bound to an instance without it (no failure call:
  an event has no value to fail), and again when a later binding has it. When the reference moves to a new instance
  (above) its subscriptions move with it, from that binding's counter value (section 11): nothing missed is replayed.
  Events need no hydration (an event-only contract binds live). An event member is not a `Watchable`: no derive or
  `on` source, no state member.
- **Followed members on a reference** (ERNDL-1242): a reference's member of a followed member has a value only while
  something follows it through that reference (a watch, a derive someone follows, a hold re-exposing it); otherwise its
  reads throw `not_ready` (its start is `none`) and it keeps no last value, also of a failure (a detach, a denial and an
  end take last values of the members followed then; one with no value yet keeps nothing). It does not count for
  hydration, unless the hold declared it (`follow`, below): `host.get` resolves without it. `watch` on it follows it and
  resolves once its value arrived (`openWhenValued`: one run of the reads behind it on this host, one round trip over a
  link), never letting go of it in between; a failure before that value is waited through (the member retries or heals
  while followed), and the watch rejects only when the reference ends or its context aborts (ERNDL-1797, section 11 "A
  source with nothing to start a watch at"). Getting or losing its value by its
  followers alone marks the derives over it (in a batch of their own). On this host the reference's follow is the
  provider member's follow (a derive's sources, a reader resumed), and its object counts it (section 11, "Object-level
  demand"). Over a link the consumer's `RemoteObject` counts, per followed member, the references following it; the set
  (indexes into the version's sorted state members) is named by each `hold` (`follows`, with the set's number) and,
  after a change, by a `follow` message a microtask later when it differs from the set last sent (an unfollow and a
  follow in one turn send nothing); each set sent has the next number (the fence, section 22). A reference of a version
  that has the member plain while its object's version has it followed (§27) is the version's promise: its object
  follows the member for the reference's life, and the reference is hydrated (`live`, `get`) once the member has its
  first outcome. Section 22 has the wire.
- **A hold's follow set** (ERNDL-1476): `host.hold(Type, params, context, { follow })` and `host.get` (`HoldOptions<C>`)
  name the followed members (`listOf`, `whileFollowed`) the holder reads, `FollowedName<C>`, or `"all"`. Problem:
  `watch` on a reference that is not live yet waits for its first values before it follows, so a page holding a notebook
  and watching its list sent `hold`, waited for `bound`, then sent `follow` and waited again; and a lease taken right
  after the hold still sent its `follow` as a frame of its own, which an ordered link may deliver after the provider
  answered the hold, so the reference went live without the list. The declared members are followed through the
  reference for its life from before it is placed, as a lease (below) would follow them: the `hold` names them
  (`hold.follows`) and its object counts them as any followed member (section 11). **When the holder binds the object's
  live instance at the object's own version and fingerprint** (the common case: no restart draining, no older version
  read through a mapping), its first answer waits for them: the reference is hydrated (`ref.state` live, getters, its
  dependents) only once each declared member has its first outcome (a value or a failure; a member its grant lacks
  counts), so its first live state carries them, and over a link the provider's `bound` waits the same way and carries
  them. **Otherwise** (a restart's old instance draining, a rollback, an older version read through a mapping) it binds
  as without a follow set: the members follow on the instance it binds and come by their own start. On the object's own
  host the reference is then live at once, its declared members reading `not_ready` until their start. Over a link they
  come a round trip later (a fresh start after the `bound`), and there a reference with a follow set is still never live
  without its declared members: a consumer's reference whose `bound` lacked a declared member it was granted (and one
  joining a bound shared hold, which sends its set as a `follow`) shows `loading` until that member's replica has its
  first outcome, the other references staying live. ERNDL-1490 takes up holders bound outside the common case. The wait
  observes the members as a dependent and ends at their first outcome, or when their instance detaches (the one point
  every path retiring an instance goes through: a restart, a failed successor, a live failure, a denial or readmission,
  the object's end; the holders asked again of what was shown when it was sealed or cut): nothing subscribes or computes
  for it; once hydrated, a state read checks no member again until another instance or binding (a restart, a rebind;
  another holder's first outcome on the same one changes nothing). A declared member's source keeps its last value when
  the reference detaches. A name that is no followed member of the contract throws `invalid/member` at once, holding
  nothing. Nothing derives a set: the holder declares what it reads.
- **Follows added later** (ERNDL-1476): `followMembers(ref, members | "all")` takes a lease following more followed
  members of a held reference by name until the returned call (once) or the reference's release, at once, also before
  its binding (its names then join the hold's). A member added so to a live reference arrives by its own fresh start;
  the reference stays live meanwhile. The lease reaches its sources weakly: kept after the release, it keeps nothing
  alive, and its call then changes nothing. The names are untyped (`C` cannot be inferred from `Reference<C>`):
  `FollowedName<C>` types them where the contract is known, and a name that is no followed member throws
  `invalid/member`; an ended reference throws its end (it follows nothing any more). A page's held objects take one for
  the names a later holder adds to a reference held with a smaller set.
- **Which members are followed** (ERNDL-1744): `followedNames(contract)` answers the followed state members of a
  contract's current version (`listOf`, `whileFollowed`), as `memberNames` answers its members: for code that names
  the members it reads and follows the followed ones among them (a page's hold, whose `read` names plain members too).
- **Remote references of one host share a hold** (decision "References share one wire hold", owner, 2026-11-09 and
  2026-11-12): an eligible reference to a remote object this host holds for the same type, version, fingerprint,
  params, address (the one its placement computed) and caller (its principal's JSON as the wire carries it, and its
  incarnation) joins that hold's remote object, with no message: live at once if it is live (values from its
  replicas), else loading or failed as it is. Each keeps its own release, state, watches, subscriptions, parked calls
  and calls; the hold ends with the last reference (no linger, D8: a reference after it holds anew, also in the same
  turn). Releasing one of several cancels its own calls: its queued ones leave unsent, its sent ones are aborted
  (newest first, so a relay drops a later call still waiting upstream before an earlier abort frees a slot for it); the
  provider sees `aborted`, the caller `released`. `self.get` references (their holds carry the dependent's chain, Q5)
  and relayed holds (R1) stay separate; a reference on a suspended route address holds on its own; one finding the
  key's object failed `waiting` over a link (refused there: a new hold is a new request, and a relay's failed route
  resolves again for it) holds anew; a broken remote object leaves the index for good (also after it recovers); a
  private retry after `too_large/part` (below) is never indexed. Within one commit, the watch callbacks of several
  references sharing a replica run in subscription order, not hold order. No hold survives its last reference. **The
  shared object keeps the data its key names, never a consumer's contract** (decision "A shared remote object keeps no
  consumer's contract"): its type's name and the contract's current version as data (members, grants, fingerprint);
  its references may hold different copies of one contract (each plugin generation bundles its own, whose `hostAddress`
  is that generation's code), and a copy kept by the shared object would keep its generation alive after a reload for
  as long as the hold lives. A private retry places with the retrying reference's own contract (below).
- **`ref.state`** is a `NativeWatchable` (slice 3b) of a tagged value; watches get each new state:

  ```ts
  | { kind: "loading" } | { kind: "live" }
  | { kind: "failed"; cause: FailureCause; retryAt: number | undefined }   // retryAt: a transient cause's backoff;
                                                                         //   undefined for broken and waiting
  | { kind: "ended"; error: ChordError }                                   // released by its holder, or its object ended
  ```

| Situation | Calls | Values |
| --- | --- | --- |
| link drop | park until reconnect | readable (`loading`) |
| object loading or restarting | park until live | readable (`loading`) |
| unbound (not served, another version) or parked on a failed dependency | reject at once with the cause | `failed { waiting }` (slice 7a) |
| object `failed` | reject at once with the cause | `failed` with cause and `retryAt` |
| denied (slice 14) | reject at once with `forbidden` (`forbidden/revoked` for those in flight, except one that committed, §6) | the last state: values and the last grant (one `failed` call to watches), until the next allow binds again |
| ended (released, its object ended, revoked, `gone`, its host closed) | reject at once with the end's error | the last state, for good (below) |

- **A reference that goes away keeps its last state** (ERNDL-1536; decisions.md, "A reference that goes away keeps its
  last state"). Problem: a thing deleted, unlinked or no longer shared, a release, a host closing, each made every sync
  read of a reference throw, so one gone thing failed a whole render or an agent's turn. The rule, for a denial and
  every end alike: **sync reads keep the last state, async work rejects, events stop, `ref.state` says why**, and the
  holder's code decides when to let go. `ref.member.value`, `ref.granted`, a given-member getter (by the last grant) and
  `at(key).value` answer what a read gave when the reference was denied or ended: each state member of its binding, read
  before or not, as its binding had it then (a pointer, no copy; a derive already computed is not computed again). A
  member that never had a value (the reference was never live; a followed member nothing followed then) throws the end's
  error, a member failed on its own then (not granted, its derive threw) its own error, also when the last grant it saw
  live lacks it (a handle taken before the grant, and a derive over it, read alike; no value of an earlier grant is
  handed out; a reference never live has no grant to lack it). On an ended reference `watch`, `on`, `followMembers`,
  calls, keyed `get`/`watch` and a member's source (what a derive, routine or re-exposure follows) acquire, not read:
  they reject, or throw, with the end's error (on a denied one a watch opens at the last value and gets the denial once,
  calls reject `forbidden`). An ended reference keeps those values and its grant and nothing else of its target (no
  source, instance, replica, contract or batch): its binding takes them once at the end, before it lets go, and its
  sources keep those same values for the derives still reading them, never read again (a release takes them before its
  object can end with it; an object over a link ends its references before it drops its replicas, which they read
  through what it shows, as references on its host read its sealed instance; held keys end with them before their
  `at(key)` pins go). Memory: one map entry per member (and per pinned key) for as long as the reference object is kept.
  A derive of a live object over a dependency that ended computes on the dependency's last value, as over a link, and
  the object stays live (R18 after live); a watch through such a re-exposure ends with the dependency (as before), a new
  one opens at the last value and never moves. An admission over a reference that ends fails closed: the end marks what
  reads it, and the dependency check finds it ended.

- A failed reference stays alive: while held, Chord retries a `transient` failure per the backoff and wakes a
  `waiting` one at the event it waits for; `ref.retry()` tries at once (a Retry button; over a link the `retry
  { hold, hops }` message, which also re-runs a refused hold's start: the host address, binding; design audit 2026-10-27;
  on a parked object it passes on to the failed dependencies, §6); success goes `loading`, then `live`. A retry of a
  shared hold the provider refused restarts it for every reference sharing it; after `too_large/part` the retrying
  reference alone moves to a new private remote object, placed anew by its own contract (its own `hostAddress`: its
  path and the address its hold names from that one placement; one that throws fails only it, broken; a reference
  released while its placement runs holds nothing), keeping its own watches, subscriptions, calls and last values (the
  others stay failed until they retry). A provider
  tells a pending hold's consumer each failure (`failed`, with the rest of its backoff window for a transient one),
  each new cause of an object parked on a failed dependency, and the next attempt (`loading`).
- **Parked calls** (slice 3b): calls made while the reference is loading are queued in order, each waiting at most the
  reference's `readyTimeout` from the moment it was made (never renewed), then fail `unavailable/park_timeout`; they
  are sent in order when it goes live (a new call never overtakes them) and rejected with the cause when it fails.
  Otherwise a call ends only through its caller's signal; there is no per-call deadline.
- Calls already sent when a link drops fail `unavailable` and are not resent; calls running on an instance that ends
  fail and are not resent. **Releasing a reference rejects the calls made through it** (`released`), locally and over
  links (slice 3a); releasing one of several references sharing a hold aborts its sent calls (`abort`, the provider
  sees `aborted`) and drops its queued ones, the last release sends `release` as before. A consumer receiving `gone(h)`
  rejects its own pending calls on `h` (Q1).
- References survive link drops: one owner of a host's remote references holds them again on every new link of their
  path; a re-hold may bind another grant (slice 3b).
- **Consumers** handle a failed call as they handle a disconnect (error shown, user retries); Chat's own submission
  `requestId` stays an app concern.

- **Optional dependencies** are registries owned by the dependent, not optional references: ports contributes its
  forwards to `radius.forwards`; without ports the table is empty and radius works.

- **Authority** is decided before the factory by the type's admission where it depends on data (§6, slice 14), in
  the factory where the principal alone decides, in a method where it depends on the call's arguments, and by a
  route's `authorize` and admission before a host is reached (§3). An object for an address that carries authority
  (`LoginFlow { id }`) may exist; what a caller can see and do is decided by its view.

---

## 8. `ctx`

Every handler gets a `ctx` (a `Context`): `telemetry` (the current span, section 29), `abortSignal` (the caller
cancelled or the object ended; there is no per-call deadline), `principal` (the caller as its link stamped it; on a
local object's handler the host's principal, none on a client), `incarnation` (the calling host's, section 4),
`admittedOrigin` (the web origin an entry point admitted the call's link from, section 4; otherwise none), and
`get(Type, params, { readyTimeout? })` (references as the caller sees them, released when the handler settles; a
`get` after that throws `released`), and `trace(name, attributes, fn)`: `fn` in a child span of `ctx.telemetry` with a
child `ctx` (the same principal, incarnation, admitted origin, signal and `get`, its references the handler's), so calls inside are
parented under it; a throw marks the span failed (`trace_failed`) and is rethrown; without an adapter that records,
`fn` gets `ctx` itself (slice 9; round-3 cut C11 kept, as this section already stated it); in a job's `run` also `jobId`
and `state` (slice 5). Pass `ctx` to everything you wait
on. Code outside objects gets a `ctx` from `host.root` (slice 8). Durable's `Context` is the same module
(`../context`); bridging is explicit. No code versions, no request ids. A method's `ctx` is also a node of its **call
chain** (the attempt the method runs on, then the chain of the call that made it): during a reload it tells old work
from new (section 21), so a root opened inside a method takes the method's `ctx` (`withoutAbortSignal(ctx)`), never a
fresh context. An object a `ctx.get` creates keeps that chain only for its first activation, then only the `ctx`'s
telemetry (section 6, "What an object keeps of its creator"): its own later work (routines, follows, its natives'
calls) is its own, not the caller's.

**Await what you start in a root or a handler** (decision "Mistakes that wait are reported at once" (e), owner,
2026-11-03; footgun 10 of the p2 port). What is started with a context ends with it: a root's scope seals when `fn`
settles, a handler's context aborts when its caller cancels or its object ends, an attempt's at its seal. A document
change or transaction (`handle.change`, `retire`, `self.tx`, `job.start`) that did not commit because its context
ended first (it waited on its object's line, or `fn` returned before it committed) rejects with that context's abort
reason, and is also reported through `onError` as `transaction_cancelled { object, error }` (`error` the abort
reason, naming the scope that ended): an empty `catch` cannot hide a change that never happened. Not reported: one its
own object's end cancelled (ERNDL-1190; decision (e) as changed by the owner, 2026-11-27). The check compares
origins, not reasons: Chord's linked signals (a call's context, linked to its caller's and to its attempt's) remember
which source aborted them first (`context/abort-origin.ts`), the attempt's seal token remembers the signals it aborted
to end its own work (any end of the attempt, a reload stopping its routines, the job runs its seal cut off), and the
failure must be the cancellation (refused or cut at the seal, or the abort's reason itself; an exception of the
transaction's own still reports). The object, ending, aborts its attempt's contexts before it ends its references, so
a call's context finds the attempt's end first. That loss is the object's end, as a crash, and its successor starts
from what was committed; a root that settled, a caller's cancel and a caller object's end (on the callee) still report.
`host.root(async (ctx) => { void handle.change(fn, ctx).catch(() => {}); }, context)` loses the change and reports it;
`await handle.change(fn, ctx)` inside `fn` commits it. Only the cancelled path pays (the check runs where the
transaction failed); Chord's own transactions run under contexts that never abort.

**Contexts are required** (owner, 2026-10-22): every function that takes a context requires it, as the parameter after
the required ones (context last); optional only on error-reporting paths. A getter that cannot take one (a lazy derive
read) uses its owner's.

**Call-scoped natives** (a native that lives exactly as long as one call: a temporary SSH session for a directory
listing, a file handle for a download) are opened and closed inside the method with `try/finally`; there is no
`ctx.open`:

```ts
list: async ({ path }, ctx) => {
  const session = await ssh.open(config, ctx.abortSignal);
  try { return await session.readDir(path, ctx.abortSignal); }
  finally { session.close(); }
},
```

---

## 9. Documents

### Definition and handles

```ts
const Settings = defineDocument("settings", {
  schema: SettingsSchema,
  version: 1,
  initial: () => ({ theme: "dark" }),
  persist: true,                                   // default: in memory
  checkpointWhen: () => true,                      // required for persisted documents; small: a base per write
});
const Draft = defineDocument("draft", {
  schema: DraftSchema,
  version: 2,
  migrate: (old, from) => ({ body: old.text }),    // pure
  initial: () => ({ body: "" }),
  keyed: true,                                     // many per object
  persist: true,
  checkpointWhen: (value, ops, info) => info.deltasSinceBase > 50,
});

host.serve(DraftStore, (_, self) => {               // local, empty params: may persist (P3)
  const settings = self.document(Settings);          // THE settings document
  const drafts = self.document(Draft);               // all Draft documents of this object
  return {
    settings,                                      // a singleton handle is an exposable Watchable
    get: ({ conversation }, ctx) => drafts.get(conversation, ctx),
    save: ({ conversation, body }, ctx) =>
      self.tx(async (tx) => {
        const d = await tx.draft(drafts, conversation);
        d.body = body;
        return d.body.length;
      }, ctx),
    drop: ({ conversation }, ctx) => self.tx(async (tx) => tx.retire(drafts, conversation), ctx),
  };
});
```

- **Ownership:** a document belongs to exactly one object identity, and so does its line (owner, 2026-10-26: across the
  object's attempts, retries, failures and native restarts; an attempt keeps only its natives, routines, derives and
  seal token) (persisted ones across restarts; in-memory ones for
  the object's life, across reloads and native restarts). Facets have no documents (owner, 2026-10-26: C16).
  Others see it only through exposed members. References to other objects are stored as data (addresses).
- **Singleton** (no `keyed`): loaded at activation, kept in memory while the object lives; `handle.value` is
  synchronous; the handle is an exposable `Watchable`.
- **Keyed:** addressed by a short key local to the object, loaded on demand; `await handle.get(key, ctx)` reads (creates
  nothing); `for await (const key of handle.keys(ctx))` pages keys (both take a context, owner, 2026-10-26) (indexed per owner and definition, also in memory). No
  live key list: keyed documents are read by key. A collection shown live is a table with a named query, read as
  a list (section 11; slice 14); a small one may still be a singleton (an object holding a list or map). Methods
  returning pages stay for jobs and scripts; a screen does not chain them.
- **Host-keyed documents** (decision "Documents and table rows can belong to a host", 2026-11-09; spec
  `host-keyed/spec.md`): `keyed: Session` keys documents by addresses of a host kind: `KeyedHandle<T, Address<K>>`,
  `tx.draft(meta, Session({ id }))`; `keys()` yields addresses. Only addresses of the kind are taken (a string, the
  empty one included, is `invalid/args`). **The canonical key** is an address's key under the `str()` text rules (a
  lone surrogate replaced, NUL refused); for an address a plugin hands in (a key, a cell, a member key) it is computed
  from the params, never taken from its `.key`, while the host data calls take `address.key`. It is the document's
  key, the record's `host`, a `host(...)` cell and a host data selection alike. **The discriminator:** a persisted host-keyed document's record has `host = key`, every other record
  `host` NULL; a find or load whose record does not fit the definition's keys fails the object `broken` (no implicit
  conversion; converting is an explicit store migration). Pins (`at(address)`), watches and retirements work by the
  canonical key as for string keys; migration on access is unchanged. **Store maintenance** (a host data import or
  delete, §10) is the one change of an object's documents outside its transactions: it holds the object's line,
  reads what the object holds of the address inside its commit step and adopts it in one batch (§10).
- **Values are immutable by convention** (Chord Delta's rule, as in Durable): `handle.value` and published values
  are shared, never mutated by their readers, and never copied or frozen; a draft belongs only to its transaction.

### Writes and transactions

- **Only `tx.draft`** (as Durable's `tx.doc`): `await tx.draft(handle, key?)` inside `self.tx(fn, ctx)`
  returns a draft of the current document, or a draft over `initial()` if it is absent. Reading is drafting (Delta's
  overlay: no copy). An unchanged draft (empty ops) commits nothing, so an absent document is never stored by being
  read. `tx.retire(handle, key?)` removes a document. `keyed` makes the key mandatory at the type level. There is no
  `tx.get` for documents (tables have one, section 10).
- Drafts record ops (assignment, `push`, `Object.assign`); the same document returns the same draft within one
  transaction. **Drafts are revoked when the transaction settles (R12, as in Durable):** a transaction writes and
  returns at most plain values (an id, a count), never anything taken from a draft. To return data, read after the
  commit from the document (`handle.value`, `handle.get`), which then holds the committed revision; a later commit
  may slip in between, and the reader gets that newer value.
- **No existence check inside a transaction (R13, as in Durable):** `tx.retire` of an absent document is a no-op (it
  never creates); `tx.draft(handle, key)` creates a missing document when the draft changes;
  whether a keyed document exists is read outside the transaction (`handle.get(key, ctx)` gives `undefined` for an absent
  one). **A singleton always has a value (Q11):** `handle.value` is the written value or `initial()`, never
  `undefined`, so an exposed singleton is typed `T`; singleton existence has no API (unlike Durable's `snapshot()`).

  Patterns:

  ```ts
  // Return data: write in the transaction, read after the commit.
  await self.tx(async (tx) => { (await tx.draft(notes)).items.push(note); }, ctx);
  return notes.value.items;                       // the committed revision (or a newer one)

  // Remove if present: retire is a no-op for an absent document.
  await self.tx((tx) => tx.retire(drafts, conversation), ctx);

  // Create if missing: the draft creates it (only if it changes).
  await self.tx(async (tx) => {
    (await tx.draft(drafts, conversation)).text = text;
  }, ctx);

  // Branch on existence (keyed documents): read first, outside the transaction.
  if ((await drafts.get(conversation, ctx)) === undefined) { … }
  ```
- Document roots are `JsonObject` (as in Durable; lists live in a field); documents hold JSON only (bytes are a value
  and wire type). A singleton that does not exist yet reads `initial()` through its handle; retiring resets it to
  `initial()`. Handles may be used only in transactions of their own object.
- **Commit sequence** (Durable's): wait for the object's line (per object, never across objects; reads outside a
  transaction do not take it exclusively); run the callback; an error or an abort before the storage write discards
  everything; prepare every draft (Delta copies and checks only the placed values); write persisted documents in one
  storage batch through the store's commit step, `await store.commit(writes, adopt, ctx)` without the caller's abort
  signal (deltas, or a base when `checkpointWhen` says so; the line held until the step returned, as Durable's
  `#runCommit`, owner, 2026-10-26); adopt by pointer swap and mark dependents in the step, persisted and in-memory
  documents and staged changes in one `host.batch.commit` (errors as Durable's Storage, owner, 2026-10-27: a step that
  fails before `COMMIT` rolls back and rejects that commit only, nothing adopted, the store goes on; plugin mistakes are
  refused when a write is staged; a seal-fenced commit is rejected `released` before `BEGIN`); then the owner's synchronous flush recomputes dirty derives, sends one message
  per link and queues watch callbacks (W1); drafts then throw if touched. In-memory-only commits take no store seq and never
  enter the commit queue (W12). No
  revalidation of the whole document, no copy, no freeze.
- **Nothing leaves a transaction before it commits (S2):** ids and data reach other owners only after the commit;
  reference what is committed (a reference to a later commit dangles on every replica that stops in between).
- **Durable's rule:** inside the callback only `await tx.*`: no other objects, models, processes or network, no second
  `self.tx`, no reads past `tx` (otherwise a hang, not an error). Fetch first; decide and write inside.
- **An emit is no transaction work** (decision "Events: fire-and-forget members"): `source.emit` neither waits for the
  object's line nor joins a commit; an emit inside a `self.tx` callback is outside the rule above (and delivered even if
  the transaction fails), unchecked. The pattern: `await self.tx(...); source.emit(...)`.
- A transaction covers only its own object's documents and tables: one line, no transactions across owners (facet
  documents were removed, owner, 2026-10-26; shared plugin state is a `local` store object's, reached by methods).
- **Shorthands:** `handle.change(fn, ctx)` (keyed: `handle.change(key, fn, ctx)`) (one document, loaded before the synchronous `fn`),
  `handle.retire(ctx)` (keyed: `handle.retire(key, ctx)`); several steps atomically: `self.tx`.

### Versions

- A shape or meaning change raises `version` with a pure `migrate(old, from)`. A document migrates on access by the
  new definition (in memory too); the migrated base is persisted with the next commit.
- **Schema fingerprints instead of value validation:** `defineDocument` computes the fingerprint of its structural schema
  once (descriptions and titles ignored) and keeps it on the token; every document record stores the fingerprint it was
  written with (at creation, and with the new base after a `migrate`). On access Chord compares the token's fingerprint
  with the record's: the same version with a different fingerprint fails the object `broken` ("schema changed without
  a version bump"). Always on, O(1). Every structural schema change needs a version bump (an additive change gets a
  trivial `migrate`). Values are not walked against the schema in production, with two exceptions (R8):
  - the result of `migrate` is validated against the new schema once, when it is produced (per document per version
    change, off the commit path); a failure refuses the access, keeps the old data and fails the object (slice 6);
  - `initial()` is checked once per definition, at its first value (D3, owner, 2026-10-24: `initial()` takes no input,
    so a wrong shape is wrong at its first call; checking every call would cost one validation per created document
    and catch nothing more). A failing singleton `initial()` fails its object's activation (`broken`); a failing
    keyed one fails only the transaction that drafts the absent document, naming the definition (slice 1).
- **The same fingerprint for an app's own shapes:** `schemaFingerprint(schema, name)` is that fingerprint of any
  schema (its normal form: annotations left out, keys sorted; an Error naming `name` for a schema outside the
  vocabulary). An app that stores values of a shape it declares outside documents (p4's per-kind row summaries) keeps
  the shape's version and fingerprint and compares them at the next declaration, as documents do: the same shape
  built anew by reloaded code has the same fingerprint, a changed one at the same version another.
- Old code whose definition is older than the document throws on access. Without `migrate` the access is refused and
  the data kept. A changed meaning without a bump cannot be detected.
- Singleton documents migrate during activation and after reload (hydration counts as access). A hydration or
  migration failure keeps stored data and fails the whole owning object, not only the exposed member. Keyed
  documents migrate on their next access; a migration failure there also fails their owner. A migrated base is written
  back by the next commit that changes the document (owner, 2026-10-27); until then a load migrates again (once per
  object, since documents stay on the object).

### Lifetime, persistence

- **No tags (owner, 2026-10-21):** deleting a session deletes its store and directory. Instance data on the server
  that refers to a session and must travel with it (export, import, delete) is host-keyed (decision "Documents and
  table rows can belong to a host", 2026-11-09): documents keyed by `Session` or rows with a `host(Session)` column;
  the store finds them by address (§10). Data that only refers to a session is cleaned up by its owner
  (`deleteWhere`, reconciling from the catalog).
- **In-memory documents are instance state (P2, owner, 2026-10-21):** attached to the live object, with no storage, no
  address, no seq and never in the outbox; their commit is prepare and adopt (inside the store's commit step when the
  transaction also writes persisted data).
- **Lifetime:** in-memory documents end with their object (last reference released, linger expired, a params change on
  reload) and survive reloads and native restarts of a live object; long-lived objects creating many keyed in-memory documents retire
  them themselves. Persisted documents stay until retired.
- **Persisted data only in `local` objects with empty params (P3, owner, 2026-10-21):** persisted documents and tables
  live in `local` objects with empty params (one per host and type); their address is (object type, name, key), never a
  host instance such as the session id (W7; no host kind either since slice 6b R2: a store belongs to one host),
  so a params change never orphans data. Per-entity data is keyed documents or table rows there, with an app-chosen
  key; objects with params keep only in-memory state and read persisted data by key. Renaming a persisted store's type or
  definition, or changing how keys are formed, is an explicit one-off migration in the store.
  Why not elsewhere: a `remote` object's identity contains the principal key (provenance, grant revision), so its
  persisted documents would scatter across access paths and be orphaned after a reconnect; a shared storage key
  (`storeKey`) would put two objects with two lines on one document, so it does not exist; params would orphan data
  on a params change. Enforced at the type level (`self.document(…, persist)` and `self.table` only in factories of
  `local` types with empty params) and as a declaration error at runtime ("persist needs a stable identity: put the
  documents into a local shared store").
- **Durable plugin state:** whatever must survive a host teardown (crash, restart, a DO eviction) is a persisted
  document; everything else is rebuilt on activation (in-memory documents, natives, derives, routines, presence,
  references re-held by clients; job runs end `lost` unless their records persist).

### Rules across owners

- **No plugin reads or writes another plugin's documents** (Chord or Durable). Data crosses plugins only through
  state and methods. Data core enforces lives in a format core owns and is handed to core through its API when the data is
  created (`createConversation` with `init`), never written into core's documents directly.
- **Column sets (slice 14):** a plugin's contract may declare a column set of one of its tables (section 10);
  another plugin's condition or join may read those columns, in queries only. Nobody writes through one.
- **Invariants across owners** are enforced by the owner of the dependent data, which reconciles from the other
  owner's state with an idempotent routine. No cross-owner transactions, no "notify the other owner" calls that can
  be lost:

  ```ts
  // ports' ForwardStore: "a forward of an archived session is closed"
  const catalog = self.get(Catalog, {});
  self.on(catalog.sessions, async ({ value: sessions }, ctx) => {
    for (const f of forwards.value.list) if (sessions[f.session]?.archived) await close(f.id, ctx);   // idempotent
  });
  ```

  After a crash the routine runs again with the current value; sessions does not know ports exists.

---

## 10. Store and storage

> **Superseded (owner, 2026-10-21):** persisted data lives in one transactional store per session, designed in
> `packages/chord/docs/store/book.md` and decided in the log ("The store", S1-S17, W1-W14, P2-P4, "Flat columns",
> "Query runner", "Index definitions are recorded", "Blobs and derived data"). In short: backends SQLite (Node, Durable
> Objects, sqlite-wasm in the browser; tests on SQLite `:memory:`, no hand-written memory backend, owner, 2026-10-27); real tables owned by objects with empty params (P3), flat
> columns (scalars, every `str()` as plain UTF-8 `TEXT` in code point order with lone surrogates replaced and NUL refused (owner, 2026-10-26, superseding W8), `json(...)` with its own version and on-access migration), a small
> query language, writes `put`/`update`/`delete`/`updateWhere`/`deleteWhere`; one documents engine for Durable
> (`StoreStorage`) and Chord; one commit queue per store that writes, adopts and marks (S1, W1), with `Storage.commit(
> writes, adopt, context)` in Durable; an outbox of ordered operations in the same transaction (no compaction at first);
> eager migrations by scan with row `v` for eager steps only. In-memory documents are instance state with no storage
> (P2). The text below describes the per-object lines, Delta trackers and commit sequence, which stay; its storage
> interface is replaced by the store.

- **What stays from Durable's store design** (`durable/src/session/transaction.ts`, `session.ts`): one Delta tracker
  per document held by its object, prepare and adopt by pointer swap, ops per commit, lines per object, migrate on
  access, `checkpointWhen` (required for persisted documents, R14), retire, and the documents engine's invariants (create before change, no
  change after retire, one live incarnation per address, `deltasSinceBase`).
- **Where persisted documents live:** rows of the store's documents engine (S13) with address `(namespace: "chord",
  owner: "<object type>", kind: <definition>, key)` (key `""` for a singleton), never a host instance (W7); ids from the store's
  counter (S10). Chord ships no storage of its own: no `DocumentStorage` interface, no Chord SQLite or memory document
  storage and no Chord storage conformance suite (the store's conformance suite covers the engine); the frozen `next/`
  storages are not ported. The store is passed to the session's host by base code (owner, 2026-10-26):

  ```ts
  const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(join(dir, "session.sqlite"))), ctx);
  const worker = createHost<P>({ address: Session({ id }), principal, store, onError });   // tests: SQLite :memory:
  …
  await worker.close(ctx);
  await store.close(ctx);                  // the app owns the store; in 6b the Durable Session shares it
  ```

  `openStore` runs the store's own migrations, checks the file is UTF-8 and reads `lastSeq`, the definitions and the
  id counters once; `sqliteBackend(db)` takes any `SqliteDatabase` (Node, Durable Objects, sqlite-wasm later); the
  backend interface is internal; `importStore(backend, archive, ctx)` takes the same backends. No `openNodeStore`.
- **Loading at activation (owner, 2026-10-26):** persisted singletons load right after the factory, sequentially,
  all singletons of the object with plain reads (owner, 2026-10-27: the object holds its line, so no read transaction
  is needed), once per object, before its references are bound: find, load (base plus
  deltas), fingerprint check, `migrate` with its result validated once (R8). A storage error is `storage_failed`; a
  fingerprint mismatch, a throwing `migrate` or an invalid migration result fails the object `broken`.
- **Statements per commit (owner, 2026-10-26):** the store keeps `lastSeq` (the seq of its last commit) in memory (read at open,
  persisted with each commit, S9) and folds the documents engine's checks into the writes (unique keys, a partial
  unique index on the live address, conditional `UPDATE … WHERE id = ? AND version = ?`): a delta commit is about three
  statements (revision, the record's counted conditional `UPDATE`, `lastSeq`), plus one `INSERT` with an outbox. Durable's ids in the store (slice 6b D3): one id allocator per store
  for every id (Durable's `mintId` and Chord's document ids; it starts at 2, saturates at `Number.MAX_SAFE_INTEGER`, each
  commit persists it, outbox commits and archives carry it as `nextId`); `StoreStorage`'s `record_ids` table only checks
  an id's record type. Every table and document namespace in the store is claimed once (slice 6b "owner names and
  claims"): a table by its SQL name `"<owner>:<table>"`, documents by `(owner, namespace)`; an object claims under its
  type, `StoreStorage.open(store, owner, ctx)` under `owner` (two harnesses on one store under two names are fine).
- **Tables in a transaction (owner, 2026-10-26):** the table handle first, keys as objects with exactly the key
  columns, each typed as its column (`KeyOf`: a brand kept, a `host(...)` column's an address), so a swapped or plain
  value where a branded key column belongs is a type error in `tx.get`, `update`, `delete`, `table.get` and a cache's
  lookups (ERNDL-1537); reads async, writes synchronous and buffered like a draft's ops (checked and staged, no I/O; written in the
  commit step or dropped on failure); no write shorthands on the handle:

  ```ts
  self.tx(async (tx) => {
    const old = await tx.get(edits, { id });                       // overlays own put/update/delete (W10 after bulk)
    const { items, next } = await tx.page(edits, q, 50, { after }); // committed rows, stable for the transaction
    tx.put(edits, row);
    tx.update(edits, { id }, { at: now });
    tx.delete(edits, { id });
    tx.updateWhere(edits, (e) => prefix(e.path, from), (e) => ({ path: replacePrefix(e.path, from, to) }));
    tx.deleteWhere(edits, (e) => lt(e.at, cutoff));
  }, ctx);
  await edits.get({ id }, ctx);                                    // outside: committed state, ctx last
  ```
- **Reads in the commit step (owner, 2026-11-03; slice 14; section 11):** the store keeps which reads read which
  table (`store.reads`: the owner's `self.query` windows, named queries read with `self.liveQuery`, counts),
  whoever owns them. A transaction that wrote tables stages one more step write after its own. Inside the commit
  step it takes the reads over those tables from the index as it is then (a read opened while the commit waited in
  the queue is refreshed by it), runs the skip test for each, and runs the others again on the step's backend
  transaction (one `SELECT` each, `chord.query.runs`); it writes nothing and records nothing in the outbox; the rows
  are adopted with the documents in the commit's batch. A refused step adopts nothing.
- **The commit index (slice 15 §3):** a commit skip-tests only the reads its writes can concern, a pure speedup. Per
  table the store files a read whose condition fixes columns of its own table with `eq` or `inArray` (top-level
  `and` terms) under those values (its bucket; an `inArray` once per value, at most 32 combinations, a column past
  that left out) and under the keys of the rows of its last result. A keyed write's candidates are the reads holding
  its key (the row was in their result), the reads whose bucket the row after the write matches (it may be now; the
  row is read back by key in the step only when a bucket fixes a column outside the key) and the unindexed reads (no
  equality, a count, its table used twice, no result yet); a bulk write's are every read of its table. A read's
  probe limit counts its candidate rows. One write to one session's row with 10,000 open reads of other sessions
  tests one read (`benchmarks.md`, "Slice 15").
- **The skip test (slice 14 §3.3):** a skip proves the result unchanged by the row before the write (the keys and
  matched values the read kept of its last run, the row past its bound included) and by the row after it (the
  **probe**: the read's own statement, its condition and range, limited to the rows the written row pairs with,
  asking for one row; `chord.query.probes`, at most eight per read and step: past that the read runs). An `update`
  that assigns none of the columns a read depends on skips without a probe. Where the value before is unknown and matters (a matched column outside the set's key), the read
  runs. There is no second evaluator: the database decides with the real condition. The store's backend interface
  gains nothing SQL-specific. `deleteWhere`, an `updateWhere` of a column a read depends on, and a host data import
  or delete run every read of the table.
- **A bound limit is `LIMIT +?` (D83, ERNDL-1297):** a statement whose limit is a parameter (a read's range, a page,
  the engine's and the outbox's pages) writes it as `BOUND_LIMIT` (`@earendil-works/chord/sqlite`). SQLite's planner
  reads a bare `LIMIT ?`'s value, so each bind expires the prepared statement and every run compiles it again (5 to
  18 µs a run, about 15 for a first page with an `exists`); the unary plus keeps one prepared statement per text, whatever
  the limit, and the planner plans without the limit's value. Every such statement Chord's and Durable's suites and
  benches run has the same plan as with its limit as a literal (`benchmarks.md`, "A bound limit, compiled once"). A
  limit that is a constant of its statement (a probe's `LIMIT 1`, a window's keyed lookup's `PAIRED_ROWS`) is a
  literal in its text.
- **A read naming a list pages by the list (ERNDL-1403):** a statement binds an `inArray`'s values as one JSON array,
  and SQLite parses it and builds and sorts its `IN` list at every run, so each page of a paged read binds the whole
  list again: n keys over p pages cost n × p (1,000 keys of 3 rows in pages of 100: 30 pages, 30,000 values; 4,000
  keys: 480,000). `rows()` (a table handle's and `tx.rows`) therefore reads pages of `max(100, listed)` rows, `listed`
  being the values its condition binds in its lists (every `inArray`, inside `exists` too): the list is bound at most
  ⌈rows / n⌉ times, at least once, so at most n + rows values over the whole read. That bounds the values bound, not a
  statement's time: the price is the prefetch, a page reading up to `max(100, n) + 1` rows (up to `max(100, n)`
  decoded) before its first row is yielded, and where the listed column has no index SQLite may scan far for them
  (128 listed keys whose matches lie past many unrelated rows: a first page of 129 visits 16,512 rows where one of 100
  visited 101; the read's total work is no worse). A caller wanting smaller pages reads `page(q, limit)`, which reads
  the limit it chose and binds the list per call (as a named query's `page`): a long list paged with a small limit
  pays n per page. A caller hands the whole list to one read (chunks of it would give up the query's order).
  How each page's bound is written so SQLite seeks to it is the next bullet.
- **A bound SQLite seeks to (ERNDL-1406):** a range's bounds (a page's cursor, a window's end) are row values over the
  order's leading columns, `(c1, c2) > (?, ?)`. SQLite seeks a row value only where it is an index range after the
  index's equalities, so three cases tested the bound row by row and re-read, on every page, every row of the key
  before the cursor (one key of 3,000 rows in pages of 100: 46,529 rows visited; a window's run through its 50th row
  read all 3,000). The statements are written so it seeks: within the condition's range, one visit a row and one or
  two more a page. A bound from another `where` (rule 17 of slice 6a) that lies before the condition's own range is
  SQLite's range too: the rows between it and that range are tested once, then the range is read.
  1. **A column the condition fixes leaves the bound.** Where the condition fixes an order column to one value (a
     top-level `eq`, or an `inArray` of one value) and the bound holds that value there, the column is left out of the
     row value: over every row of the result it is equal, so the rest compares the same (`workspace = ? AND thing >
     ?`). A bound from another `where` holding another value there keeps it, as before. A bound left with no column
     matches no row (`after`) or every row (`through`). Only the first 30 positions are looked at: past them a bound
     keeps every column, exact for an order of any width.
  2. **The bounds come before the condition.** SQLite takes the first usable range term of an index column as its
     range, so the cursor wins over the condition's own range on that column (the World's restore: `archivedAt = ?`,
     a `prefix` on `pathText`, ordered by `pathText`).
  3. **A page continuing within a listed key reads in arms.** Where the first order column not fixed to one value is
     fixed by a list (a top-level `inArray`), a `select` whose bounds continue within it is one statement of arms
     under the order and the limit, `WITH l0(value) AS MATERIALIZED (SELECT value FROM json_each(?)), … SELECT * FROM
     (… UNION ALL …) ORDER BY … LIMIT +?`: the cursor's key past the cursor (`c = ? AND (rest) > (…)`, only when the
     list names the key), the listed keys strictly between the bounds (`c IN (SELECT value FROM l0 WHERE value > ?)`),
     and the end's key up to the end; each arm keeps to the other bound and carries the condition without its list
     term. Every list of the condition is bound and parsed once a statement, in a materialized CTE the arms read, one
     per list term in render order whatever arrays the terms hold (ERNDL-1403's count holds: n + rows values at most).
     Plans of one named query share their statement texts only where they render alike: the condition's text, the
     bounds' layout (a count has none), the listed lead, and the arms' rest and lists. SQLite reads the arms as the
     limit takes rows (a list of 1,000 keys of 3 rows beside one key of 3,000, 6,000 rows: 183,059 visits before,
     6,087 after).
  Probes and a window's keyed lookups take 1 and 2 (they search by the written row's columns: no arms); counts have
  no bound. A list's text values compare as stored text does, in reads and in a write's condition (`updateWhere`,
  `deleteWhere`) alike: a lone surrogate is U+FFFD in its JSON (`json_each` reads an escape's code unit as it stands),
  as in a bound `eq` value and in the store, so such a value matches rows stored with U+FFFD (before, it matched
  nothing). A plugin's index still decides the rest: an order no index delivers sorts on every page.
- **The outbox (owner, 2026-10-26):** optional, `openStore(backend, ctx, { outbox: true })` (an omitted option keeps the
  persisted setting; switching needs an explicit `true` or `false`), persisted in the store's
  metadata (turning it on starts sync from an archive at the current `lastSeq`); a table in the store's backend,
  written in the commit step's transaction (atomic for one `INSERT`); exposed as `store.outbox.read(afterSeq, limit,
  ctx)` -> `{ seq, writes }[]` and `store.outbox.trim(throughSeq, ctx)`, no pluggable encoding; versioned by the store's
  schema migrations (its layout) and a `format` per outbox commit (the write vocabulary, the archive's `format`; older
  formats stepped forward on read, newer ones refused).
- **Writes, commits, batches, archives (owner, 2026-10-26):** a *write* (`StoreWrite`, tagged by `kind`) is one change
  of the store (`put`, `update`, `updateWhere`, `table`, `index`, `document.create`, …); a *commit* the writes of one
  seq in the outbox; a *batch* the commits `from..to` that sync uploads and a replica applies; an *archive* a manifest,
  the writes from 0 to `lastSeq` and an `end`. `lastSeq` is the seq of the store's last commit.
- **Export and import (owner, 2026-10-26):** `store.export(ctx)` yields the archive's parts, the state after its
  `lastSeq` as writes (manifest, `table`, `index`, `put`, `document.create`, `end`), holding the commit queue
  until the iteration ends or `ctx` aborts; `importStore(backend, parts, ctx)` applies them into an empty backend in
  one transaction with the replica's applier. Lossless (owner, 2026-10-26): every `put` write carries its versions (`$v`,
  each `json(...)` column's) in the outbox and in archives, a `table` write its state, a `latest` document its current
  value; the applier never infers a version. The encoding is pluggable; plain JSONL ships first. Sync is not export:
  it ships outbox batches as commits happen.
- **Group commit (S18, owner, 2026-11-04):** the commits queued behind a running commit step form one group, written in
  one backend transaction at the queue's next turn: each keeps its own step, seq and outbox commit, and memory follows
  commit by commit after `COMMIT`, in queue order. A refusal in a group rolls it back whole and its commits run again
  one by one, so only the refusing commit is refused (`store/book.md`).
- **`store.onCommitted(listener, onError)`** (built with p2's backup coordinator, 2026-11-11; no decision): calls
  `listener` with the new `lastSeq` once commits are durable and adopted (a commit, a group, a series, an applied
  batch), in a microtask of its own, never inside a commit, once for however many commits it covers; a listener that
  throws is removed and its error handed to `onError`, never to the commit. Returns its removal.
- **Session sync** (`@earendil-works/chord/sync`, experimental): uploads of a store's outbox batches to a remote, pulls
  applied with `applyBatch` (one transaction per chunk), restores from an archive. A batch is applied with the host
  stopped (decision "Sync applies batches with the host stopped", 2026-11-02): `applyBatch` refuses (`invalid/args`)
  while an owner holds a claim on the store.
- **`json(schema, { version, migrate? })` columns (owner, 2026-10-26):** schema and version required, `migrate`
  optional and pure, on access (W11), its result checked once (R8); without it (or failing) the read is refused and
  the owner fails `broken`; each column's version and schema fingerprint are recorded in the table definition and
  compared at activation (same version, other fingerprint: `broken`, D9); a read never writes back.
- **Table versions: `evolveTable` (2026-10-27, the second spec review's majority):** a table's history is a base
  (`defineTable`) and one `evolveTable(prev, (t) => t.rename(…).add(…).rows(…).drop(…).index(…))` per version, each
  materialized and fingerprinted at declaration, as contracts' `evolve`; the store replays the recorded version's
  successors in order (DDL and `migrating`, the data step, `ready`); key columns are immutable in `set`.
- **Eager migrations and addresses (owner, 2026-10-26):** the activation attempt's `readyTimeout` deadline does not
  run while an eager migration step runs (getters still time out by their own). Store names carry no host kind (slice
  6b R2, owner, 2026-10-27): tables are `"<object type>:<table>"`, document owners `"<object type>"`.
- **Eager `rows` migrations** commit in chunks of 100 rows (owner, 2026-10-26; a fixed constant: about 1 ms of commit
  step per chunk, the total time is the same for larger chunks, and every other owner's commit waits for the step).
  Between chunks the migration yields one macrotask without `setTimeout`'s 1 ms clamp: `setImmediate` where the
  runtime has it, otherwise a `MessageChannel` message (2026-10-27, slice 6a build reviews).
- **Eviction as in Durable,** for keyed persisted documents only (persisted singletons and `at(key)` documents stay
  in memory while their object lives: `handle.value` is a synchronous read; owner, 2026-10-26): one not read, written or watched for the retention
  period (default 10 minutes) leaves memory and reloads on the next access. **Store errors (owner, 2026-10-27; supersedes in part "Store errors: Durable's rule"):** the store has Durable's
  `Storage` semantics, its owners react as Durable's Session does. A step that fails before `COMMIT` rolls back: that
  commit rejects, nothing is adopted, the store goes on. The store stops (`storage_failed`: later calls reject
  `unavailable/storage_failed`, the host closes, `onError` receives `{ kind: "storage_failed" }`, the app decides,
  section 3) only when the outcome is unknown (`COMMIT` or `ROLLBACK` failed) or `adopt` threw, and on a backend
  error of a read whose `ctx` was not aborted. A Chord object whose commit the step refused (memory and disk disagree:
  the counted conditional `UPDATE`, the live-address index) fails live (`object_failed`, `broken`); an `int` result out
  of range (`CHECK`) fails only that transaction (`invalid/args`). Durable's Session fails on any commit error
  (`GuardedStorage`), as today.

### Data belonging to a host (decision "Documents and table rows can belong to a host", 2026-11-09)

Spec `host-keyed/spec.md` §2 to §5.

- **Schema 3:** `chord_documents.host` (the canonical address key of a host-keyed document's host, NULL otherwise) with
  a partial index. Archives stay `format: 1`; a record carries `host`, a column `host`, a host data archive's manifest
  `host`.
- **`host(Kind)` columns:** a non-`opt` `str` column holding canonical address keys (`{ type: "str", host: "<kind>" }`
  in the catalog and the fingerprint), at most one per table, read as addresses. The definition adds the index `host`
  over it unless the key starts with it; `evolveTable` cannot add a host column (no default). Queries compare it with
  `eq`, `ne`, `inArray` only, and match it in `exists` and `join` as any column of a set's key or declared index.
- **Column sets (slice 14):** `defineColumns(name, { columns, key, indexes? })` in a contract file names the scalar
  columns of a table others may use, its key, and the indexes others may match by. The table spreads
  `...Set.columns` into its columns and declares `exposes: Set` (`evolveTable(previous, edit, { exposes })` for a
  later version); `defineTable` checks both at declaration. No versions: the columns a read uses are checked by name
  and type when it opens, and again when the binding changes: a joined set's key must still be the key the read
  matches whole, and the columns an `exists` compares must still have their types. The store's binding of the name to a table follows the
  committed code: made when the owner's attempt has prepared the table, moved or dropped by its successor, dropped
  when the object ends; two tables exposing one name fail the second owner's activation, naming both. A read over a
  set nobody serves fails `unavailable` and runs when one appears; a run a commit's step made before a binding
  changed is dropped when that commit adopts (it is of a statement the read no longer has). While a bound table is created or migrated, other
  owners' reads over it are held (not run, their rows kept); when it is ready they compile again and run once.
- **`exists` and `join` (slice 14):** `exists(Set, { setColumn: column, … }, (t) => condition)` is true for a row
  when the set's table has a row equal in the matched columns that satisfies the condition; `existsNode(Set, match,
  node)` takes the condition as data. `query(Table).join(Set, (row) => ({ keyColumn: row.column, … }))` pairs each
  row with the one row of that key, as an inner join driven from the query's own table; the partner's columns may
  be compared, ordered by and handed to the mapping. **Two tables are matched only by equality to the set's key or
  to one of its declared indexes** (a leading prefix for `exists`, the whole key for `join`). A `NULL` in a matched
  column matches nothing. `updateWhere`, `deleteWhere` and a `when` take neither.
- **Conditions as data (slice 14):** `compile(Set, condition)` gives a condition as plain data; a builder takes one
  with `query(Table).whereNode(Set, node)`, for the query's own set or a joined one, which checks the whole node
  before anything is rendered (one known kind per node, operand types, every column, a depth bound). Conditions are
  built by server code, never taken from a client. There is no substring filter: filtering as you type goes
  through a search plugin's method.
- **Filtered archives:** `exportHostData(store, address)` writes the address's records and rows in the archive
  format (the tables with a host column of its kind, only its rows; its records), holding the commit queue.
- **Import** (the host's `importHostData(parts, ctx, { address?, existing? })`, one commit): the archive is
  checked as untrusted (a manifest `host`, every row and record of it, Chord records only; its table metadata is not
  compared: a fingerprint is no security boundary);
  existing data of the target is refused or, with `existing: "replace"`, retired and deleted in the same commit; a
  table not recorded here is created from the archive; every row must hold the target in the recorded table's own host
  column; an older or `migrating` archive table's rows migrate in
  memory through the owner's `evolveTable` history (edits, `rows` and `update` steps, `$v` and `json(...)` cell
  versions exact; the owner activated for it); a newer one is refused. Records get fresh ids and the commit's seq,
  their values as bases at their versions (they migrate on access); rows never replace another address's row. A copy
  under another address of the kind rewrites host cells and keys only. The commit's writes are ordinary outbox
  writes (`document.create`, `put`, `document.retire`, `deleteWhere`).
- **Delete** (`deleteHostData(address, ctx, { plugin? })`): one commit retiring the address's records and deleting
  its rows; with `plugin` (slice 14 §6) only what that plugin's objects own, the documents and tables of the types
  it serves on the host now (a session moving to another app drops the old app's data of it; data under a type
  the plugin served before and serves no more stays); a plugin not loaded there is `invalid/args`.
- **Live claims:** import and delete are the host's only (the store-level functions are internal). A host data gate
  serializes them and keeps activations' load phases out while one is exclusive; the operation holds the lines of
  every live owner (of host-keyed documents of the kind, of tables with a host column of it, of the archive's and
  stored records), reads what they hold of the address inside its commit step (documents through the step, live
  queries re-run: chosen in the step, after its writes, so a read opened while the commit waited in the queue runs
  too) and adopts it all in one `host.batch.commit` after `COMMIT`, as an ordinary commit (W1). The commit
  is admitted only while the caller's context is live; an object that cannot read an imported
  document fails alone.

### Cached tables (ERNDL-1354, ERNDL-1380, ERNDL-1389, ERNDL-1390, ERNDL-1395)

Problem: a rule over several small tables (who sees what: workspaces, links, members, ticks) must answer live, for
every screen and admission, from memory. Hand-building that cache means a loader with its own queue, a re-read of a
workspace after every commit from sets of touched keys every write fills by hand, and an eviction policy; one write
that forgets its touched set reaches nobody. So Chord keeps a table's rows in memory, current after every commit, and
nobody reports what a write changed.

```ts
const links = self.cache(t.links, {                        // in the table owner's factory
  indexes: {
    here: byEq("workspace"),                                // the links in one workspace
    byThing: byEq("thing"),                                 // where one thing is linked
    under: byPrefix("path"),                                // every link under a path, its own included
  },
  ordered: { inOrder: { by: byEq("workspace"), order: ["sort"] } },
});
links.get({ workspace: "family", thing: "groceries" });     // the row, or undefined; synchronous
links.index("here").get("family");                          // every link in Family: a ReadonlyMap by row key, complete
links.ordered("inOrder").rows("family");                    // in the order (the live array: read it now)
for (const link of links.rows()) count(link);               // every link, each once, in no stated order
self.tx(async (tx) => tx.put(t.links, { workspace: "shop", thing: "groceries", path: "pi/shop/", sort: 1 }), ctx);
// after the commit: links.index("here").get("shop") holds the new row; nothing else was told by hand

// members by path and party: a prefix within equal values of `eq` (table index `under_for: ["partyKey", "pathText"]`)
const members = self.cache(t.members, { indexes: { underFor: byPrefix("pathText", { eq: ["partyKey"] }) } });
members.index("underFor").get("pi/family/", "person/ann");  // Ann's rows under Family: a prefix, then the eq values
```

- **The spec** (`store/cache.ts`, checked once in the factory, and by a reload's staging): `columns` lists the cached
  columns (default: every scalar column; a `json(...)` column only when listed: a cache holds metadata, not content; a
  `host(...)` column never: its rows would hold an address object each; the key always). An index is a declaration over
  the row's own cached columns, never a function (the forms: `contracts/cache-forms.ts`): `byEq(...columns, { where?
  })` (rows sharing these values) or `byPrefix(column, { eq?, where? })` (a row under every prefix of a `str` column
  that ends at `/`, its own value included: `pi/a/s/` is in `pi/`, `pi/a/` and `pi/a/s/`; with `eq`, within equal
  values of those columns, read as the prefix then their values); `where` keeps only rows whose own columns hold the
  given values (in their stored form: text as SQLite keeps it). Index columns are non-`opt` `str`, `int` or `bool` ones.
  So an index never depends on another table, and it can be read from disk by one SQL index read. An ordered index is `{
  by: byEq(...), order: [...columns], direction? }`: per `byEq` entry its rows as one flat array in the order, then the
  key (total), one direction. There is no ordered `byPrefix`: SQLite cannot serve a prefix range in another column's
  order (its plan sorts in a temporary B-tree); a walk under a prefix is a merge of ordered `byEq` entries. `intern`
  lists more cached `str` columns whose values are interned (below, "Memory"): small enums and people's ids that
  thousands of rows repeat.
- **Rows kept (`where`, ERNDL-1390):** a table that flags rows instead of moving them (an archive's `archivedAt`, 0
  while live) would keep every flagged row in memory for good. `where` keeps only the rows whose stored values hold the
  given values:
  ```ts
  const Links = defineTable("links", {
    version: 1,
    columns: { workspace: str(), thing: str(), path: str(), archivedAt: int() },
    key: ["workspace", "thing"],
    indexes: { live: ["archivedAt"] },                          // what the load reads by: the where's columns, the key
  });
  const links = self.cache(self.table(Links), {
    where: { archivedAt: 0 },                                   // only live rows; the flag itself is not cached
    columns: ["workspace", "thing", "path"],
    indexes: { here: byEq("workspace") },
  });
  tx.updateWhere(table, (l) => eq(l.workspace, "family"), { archivedAt: now });   // Family's links leave the cache
  ```
  Its columns are non-`opt` `str`, `int` or `bool` columns of the table (never a `host(...)` one: an address), cached
  or not: an uncached one is selected in the load and the read-back for the check only, never decoded or held; a
  cached `str` one is interned (one string for every row; a record shares it only where its own field keeps that
  value). Its values are taken in their stored form (text as SQLite keeps it), and it is checked on the stored row,
  before decode and before `map`, so `map` never sees a row outside it. Every index and ordered index files only the
  rows it keeps (their own `where` narrows further). The load reads the kept rows in key order through the table index
  whose leading columns are the `where`'s (any order) followed by the key's other columns (a key column the `where`
  fixes orders nothing), as an ordered index's rule (plan-tested: a search, no temporary B-tree; each page seeks past
  the last by those columns); **the owner declares that index** (`live: ["archivedAt"]`: every index ends with the
  key; a `where` on a leading part of the key loads by the primary key), and a `where` without one is refused, naming
  the columns it needs. In the commit step a row the read-back finds outside the condition is absent for the cache: one
  held before leaves it as a deletion (`{ before: row, after: undefined }`, its interned values released), one
  entering it is an insert, one outside both times is no change; the change feeds and `subscribeCommit` say so, and a
  step check's `read` finds a row an earlier step of the group took out absent. A write assigning only a `where`
  column is a cached table's write (its keys are read back). A bulk write that assigns no `where` column (a
  `deleteWhere`, an `updateWhere` of other columns, a host data delete) selects only the rows the cache keeps: a row
  outside it stays outside, and deleting one changes no cache; the condition is added as `+"c" = ?`, so the selection
  searches by the write's own condition, never by the `where`'s index. One assigning a `where` column selects every row
  its condition matches (rows enter). A `cached` member's facts declare the `where` (below). Memory: nothing is kept
  for a row outside it.
- **Records (`map`, ERNDL-1380):** a table row is shaped for SQL (a long path per row, millisecond timestamps past the
  small-integer range, a JSON summary of which the owner reads one field). With `map`, the cache holds the owner's
  compact record of each row instead:
  ```ts
  const ws = self.cache(t.workspaces, {
    columns: ["workspace", "parent", "pathText", "kind", "attention", "touchedAt", "summary"], // read back, typed
    map: (row) => ({
      workspace: row.workspace, parent: row.parent, pathText: row.pathText, kind: row.kind, attention: row.attention,
      touched: Math.floor(row.touchedAt / 1000),   // seconds: a small integer, held in the slot
      turns: row.summary.turns,                     // the one field of the summary the owner reads
    }),
    intern: ["kind", "attention"],
    indexes: { children: byEq("parent"), underOf: byPrefix("pathText", { eq: ["kind"] }) },
  });
  ws.get({ workspace: id });                        // the record, typed by map's result; the feed carries records
  ```
  `map` gets each row read back (`columns`, every scalar column by default, typed and read-only: `columns` and `map` are
  separate type parameters, so the row's type comes from the listed columns) and returns a fresh plain object whose
  top-level fields are writable; it is pure and synchronous, called once per loaded and read-back row; the record is the
  cache's value (immutable by convention once held: the cache first swaps its interned fields' strings for the owner's
  shared ones, in place). A record keeps the key, every column an index or ordered index reads (its columns, prefix,
  `eq`, `where`, order) and every `intern` column under the column's name with the row's value: the indexes mirror table
  indexes and their SQL reads are the oracle, so they must file what SQL finds; and an `intern` column renamed or
  converted would leave its value unshared with nothing said. The types say which fields an index may name (a table
  index column the record has); the values are checked per record against the values SQLite returned (decoded for the
  comparison, never the row `map` was handed: a mapper that changed its argument is caught too), a few comparisons, and
  a record that breaks the rule throws naming the field (at the load the activation fails `broken`, in a read-back the
  commit is refused, as for a cell the code cannot read). So does a record whose fields cannot be written (a frozen
  one), the interning it began undone. Every other field is the owner's to rename, convert or drop. A record holds plain
  data: no other record (a record is a new object at every change of its row, so a reference would go stale, and keeping
  it current would rerun the owner's code for its dependents in the commit path); an id, interned, costs the same
  pointer and a keyed `get` follows it. It may share immutable constants (one empty summary for all). A change its
  record leaves equal as JSON (`sameJson`: its own fields, a field holding `undefined` other than a missing one) is no
  change. A `schema` beside `map` is what a `cached` member's facts are checked against; the types hold the record to
  exactly the schema's fields, of its types, at every depth (`FitsExactly`: the record is inferred from `map`; each
  member of a union record fits some member of the schema, nested objects and array elements likewise; a field the
  record may hold that the schema lacks is refused, and so is a field the schema requires that the record may lack; an
  optional schema field the record never holds is fine, and a field the record only ever holds as `undefined` holds
  nothing), and Chord does not check each record against it. It is a static check of `map`'s inferred type: a mapper
  typed `any`, or a value changed through a mutable alias of a narrower type, is outside it, and there is no runtime
  validation.
- **Each index mirrors a table index** (`mirroredIndex`, refused without one): the primary key or a declared index whose
  leading columns are the `byEq` columns (any order), or a `byPrefix`'s `eq` columns (any order) and then its column;
  for an ordered index, the `by` columns, then the order and the key in sequence. Each index has its SQL read
  (`statement(values)`): `WHERE a = ? AND b = ?` and the `where` terms, its own and the cache's, each written `+"c" = ?`
  (a `where` column never leads a mirror, and a table index of one, as the cache's `where` loads by, would otherwise win
  the planner over the mirrored index); a `/`-ending prefix as `>= p AND < next(p)` (`next` increments the last code
  point: `str` is code-point order, never `'\uffff'`), any other prefix by equality (no row has it as a `/`-ending
  prefix); an ordered one with `ORDER BY` its order (none when the `by` columns fix the entry to one row). Chord's plan
  tests check `EXPLAIN` uses the mirrored index with no temporary B-tree; the exactness tests use these reads as the
  oracle.
- **Reads** are synchronous, anywhere on the host, as of the last adopted commit: `get(key)`, `index(name).get(...
  values)` (a `ReadonlyMap` by row key: every row of the entry, never a part), `ordered(name).rows(...values)` (in the
  order), `size`, and `rows()` (below). The two entry reads (`index(name).get`, `ordered(name).rows`) give the live
  structure, not a copy: the entry's map or array, changed in place at each commit's adoption (never within a
  synchronous read); an entry of one row is a small one-row map, one that grows to two rows or shrinks to one is a new
  map, an emptied entry is dropped and a later one is a new map or array, and no entry gives the shared empty one. So
  read it now and don't keep it across turns: call `index(...).get`, `ordered(...).rows` or `rows()` again. A cache
  never shows half a commit; a refused or rolled-back step changes nothing. Its attempt's end takes it out of the
  store's caches and its reads throw the object's error. A step check reads a cache through `read` (`CachedRead`: the
  reads, no feed).
- **Every row: `rows()`** (ERNDL-1395): every row a cache holds, each once, in no stated order, an `IterableIterator`
  of the rows themselves (no copy, and no index kept for it: a directory of every person needs no index over a column
  of few values). It is live as the entry reads are: an iterator kept past a commit's adoption walks the rows map as it
  changes. On the owner's handle it is the rows map's own iterator, O(rows), allocating per row only what a `Map`'s
  `values()` does (counted against one); a step check's view without its group's overlay gives the same. Through the
  overlay (it exists only while an earlier step of the check's group changed this very cache) it is a generator over
  every adopted key and every key the overlay holds, a key it deleted included: it yields the adopted rows the overlay
  did not change, then the overlay's present rows (a row an earlier step deleted or took out of the `where` skipped,
  one it put or updated given once, as after). That walk is O(adopted keys + overlay keys), not O(rows yielded), and
  allocates one iterator result per key walked and per row yielded (counted: about two per adopted row when the group
  changed a few rows, three when it updated every row, two when it deleted every row, as after a bulk archive step,
  yielding none).
- **The change feed:** `subscribe(listener)` on the owner's handle calls `listener(changes)` once per adopted commit
  that changed the cache, `changes` being that commit's `{ key, before, after }` per row (rows typed as the cache's,
  `undefined`: absent; an array the listener may keep), and returns its removal. It is called inside the commit's
  publication (its batch), after every cache the commit changed adopted it, before the commit's watch frames go out:
  a listener reads any cache and finds the whole commit. It may not change anything there: a `self.tx` inside it
  rejects `invalid/reentrant` (the batch refuses reentry), so a listener that must write does it after the batch
  (`queueMicrotask`). A listener that throws is removed and reported to the host's `onError` (`listener_error`), as a
  watch listener; the commit stands. The load tells nothing (it is no commit): a listener subscribed in the factory
  hears from the first commit after the load. The feed ends with the attempt: its listeners are dropped, and
  `subscribe` on an ended cache throws the object's error; a restart's successor subscribes its own in its factory.
  ```ts
  const links = self.cache(t.links, { indexes: { here: byEq("workspace") } });
  links.subscribe((changes) => {                            // once per commit that changed a link
    for (const { before, after } of changes) moved(before?.workspace, after?.workspace);
  });
  ```
- **The commit feed** (`store/cache-commit.ts`, ERNDL-1389): an owner whose memos read several of its tables must
  update them once per commit, after all of that commit's tables: a per-table listener runs while a later table of the
  same commit is still to be told, and buffering its calls until a microtask relies on the tables being told in one
  synchronous loop, a timing, not a boundary. So `self.subscribeCommit(listener)`, declared in the factory, calls
  `listener(commit)` once per adopted commit that changed any of the object's caches (a change its record leaves equal
  is no change), with `commit.changes(cache)` for each: that commit's changes to one of the object's caches, typed by
  the cache, an array the listener may keep (the shared empty one for a cache the commit left unchanged; a cache of
  another object is refused, `invalid/args`, naming it: the types cannot tell one attempt's cache from another's).
  It is called after every cache of the commit adopted it and their per-table listeners ran, inside the commit's
  publication (its batch: frames it causes go out with the commit), before the transaction resolves; one call per
  commit of a group, in queue order; a host data operation that changes several objects' caches calls each object's
  listeners once. A refused or rolled-back step calls nothing. As for the per-table feed, a `self.tx` inside it
  rejects `invalid/reentrant`, and one that throws is removed and reported (`listener_error`), the commit standing.
  Several listeners are told in declaration order, before or after the caches they read are declared; owners in the
  order of their first changed cache. They end with the attempt, also in a factory that declared no cache (a successor
  declares its own), and a reload's staging, which loads no cache, declares them inert. A commit no listening owner
  hears allocates nothing for the feed (the dispatch walks its changed caches once, and makes its owners' buckets only
  on meeting one that listens).
  ```ts
  const members = self.cache(t.members, {});
  const ticks = self.cache(t.ticks, { indexes: { of: byEq("workspace", "person") } });
  self.subscribeCommit((commit) => {                        // once per commit, after both caches adopted it
    world.apply(commit.changes(members), commit.changes(ticks));
  });
  ```
- **Activation:** after the tables are prepared, inside the host data gate, before the object goes live, the cache
  loads every row in key order, a page of 1,000 rows per statement (a bound on the load's transient memory: every row is
  read), all in one turn of the commit queue (`ChordStore.inLine`), so no commit lands between a read and its adoption.
  Ordered entries are built in bulk: rows appended unsorted, each entry sorted once at the end (key order is not the
  entries' order: splicing each in would shift O(n²) slots). Then it takes its place in `store.caches`
  (`store/caches.ts`), in the same synchronous section as its last check of its attempt's end: an attempt that ended
  before the turn reads nothing, one that ended during a page's read files nothing more, and neither is registered.
  A load that fails (a row the code cannot read) fails the activation `broken`, as a live query's first run does. A
  restart's successor loads its own afresh.
- **The commit step** (`store/cache-step.ts`), for each table a commit writes that a cache keeps current; a
  transaction stages the read-back only when a cache keeps one of its written tables current (a table's cache is its
  owner's, loaded before the owner went live: it exists when the owner writes). The bulk key selection decides at the
  step:
  1. **The changed keys.** A keyed write names its key (an `update` that assigns no cached or `where` column names
     none). A bulk write (`updateWhere` assigning a cached or `where` column, `deleteWhere`) is preceded by `SELECT key
     FROM t WHERE <its condition>` in the step's transaction, at its search's cost, the same condition the write then
     uses, with the cache's `where` added (`+"c" = ?`) unless it assigns a `where` column; a host data delete selects
     the kept keys holding the address, an import names the keys it puts.
  2. **The writes** run as before.
  3. **The read-back**, staged after the commit's writes (`CacheRefresh`): every changed key's final row (whatever the
     cache's `where`) by one statement per table, the keys bound as one JSON array (`json_each(?)` joined on the key's
     columns, as `inArray` binds its values; SQLite searches the primary key once per key): one text whatever the count,
     so it is prepared once per table, and one bound value, so no adapter's limit on bound variables applies (a Durable
     Object's SQLite refused the 128 to 256 bound variables of an earlier form, 128 keys a statement). One statement and
     one await per key cost about 2 µs a row (ERNDL-1382's profile, `benchmarks.md`). The database evaluates every
     expression (`concat`, `replacePrefix`, `add`): there is no second evaluator. An absent row, or one the `where`
     leaves out, is a deletion; a row equal in every cached column to its row before (a record: equal as JSON) is no
     change. Its text values are interned at once; each change is registered with the refresh as it is made, so a
     read-back failing midway (a cell the code cannot read) releases what it took when the step does not stand.
  4. **The overlay** (`store/cache-overlay.ts`): the change `{ key, before, after }`, before taken from the group's
     earlier steps or the adopted rows, recorded per row key and per index entry under the group's backend
     transaction. A later step of the group and a step check read through it (an index entry as the adopted one with the
     group's rows laid over it, no copy; an ordered entry copied, the changed rows placed by binary search); a step of
     another transaction finds it stale (the group rolled back) and drops it.
  5. **Adoption**, after `COMMIT`, commit by commit in queue order, inside the commit's batch. Per change and index: a
     row whose routing is unchanged (`where`, the equality and prefix columns; for an ordered index also its place in
     the order) takes its old row's place, nothing moved; one that moves within its ordered entry shifts only the slots
     between its old and new places; any other is unfiled from the entries of before and filed in those of after.
     Before's interned values are released; the overlay goes with the first adoption (every step of the group ran, and
     each change carries its rows). Once every cache of the commit adopted, the change feed tells each cache's
     listeners (`subscribe`, above: the commit's changes to that cache, in the commit's publication; a listener reading
     another cache finds it adopted too), then each owner's commit listeners once (`subscribeCommit`, above). A
     refused step, alone or replayed alone after its group rolled back, adopts nothing and tells nobody.
  **Cost:** the changed rows, a bulk write's key search, one read-back statement per cached table it changed; a commit
  writing no cached table stages no cache refresh (`chord.cache.read_back` counts the keys read back; a bulk write still
  stages its key selection, which on an uncached table selects nothing).
- **Memory:** the key's, every index's equality and prefix text values, `intern`'s columns and a cached `str` column of
  the `where` are interned per owner (`store/interner.ts`, one for the caches of an attempt: an id held by rows of
  several of its tables is one string), counted, released with its last holder; a `byPrefix` entry holds its prefix
  while it exists; order columns are not interned unless listed (they form no key, so a shared string would save only
  their duplicated text); an `opt(...)` column is read by its row's own property (an absent `constructor` is no
  inherited member). An index entry of one row (most entries of an index by thing, by party or by row) is a `OneRow`,
  its key and row, a read-only map of that row (two fields where a `Map` holds a hash table; measured, 77 B a row with
  its slot in the index against 261 B as a `Map` each, `benchmarks.md` "Cached tables"); a `Map` only from the second
  row. It needs no allocation per read: the rules read entries on hot paths, and steady young-generation garbage costs
  pauses. An entry that keeps changing between one row and two makes a new map each time, a `Map` of two rows at most. A
  key of several columns, and an entry key of several columns, is a short text of the values' numbers (base 36, integers
  as digits, booleans `t` or `f`, joined by `.`), never the values joined; numbers only grow, so a key of a released
  value names no row again. An emptied entry and an emptied ordered array are released. A splice of an ordered array
  moves O(n) slots, by a plain loop (`copyWithin` runs on V8's generic path, slot by slot: the ordered index's share of
  the bench's reordering update fell from 9.2 to 2.1 µs a row with the loop, ERNDL-1382): each adoption counts the
  splices that happened and the bytes they moved (`chord.cache.splices`, `chord.cache.bytes_moved`, 8 per slot; a row
  `where` leaves out is no splice). An interned value is one `Interned` (its string, number and holder count) whoever
  holds it; keeping a value held once as its number alone was measured and not taken: it saves 48 B for such a value but
  makes a shared one two strings (a map gives no key back), and the values a cache interns are mostly shared (a
  workspace's id is its row's key and its children's parent).
- **What a cached row and an update cost, part by part** (`test/bench/cache.ts`'s `parts` and `costs`, measured on a
  links row of two key columns, three more columns and four indexes; `benchmarks.md`, "Cached tables", ERNDL-1382).
  The targets are these parts, each with what it holds; one target per row (300 B) or per update row (5 µs) said
  nothing about a row whose shape and indexes vary:
  - the key of two columns, one an id held by that row only: 264 B a row (the row object, the id's text, the key's
    short text and its slot in the rows map, the id's `Interned`);
  - each further column: its slot and its value (a text column's own string unless interned);
  - an index entry shared by many rows: 29 B a row (a slot in the entry's `Map`); a one-row entry: 77 B (a `OneRow`:
    no allocation per read); an ordered index: 11 B a row (an array slot);
  - a prefix index: per prefix the row is under, a slot in a shared entry (29 B), or a one-row entry (77 B) where the
    prefix is the row's alone; interning its column saves the row's own copy only where rows share the value (the
    bench's paths, shared by 1,000 rows: +10 B a row net);
  - keeping the cache current in an update: 5.9 µs a row with three indexes (derived: the key selection, the
    read-back, decoding, interning, recording the group's overlay, filing; the whole uncached commit, 1.45 µs a row,
    outside it). The overlay is recorded even when no later step of the group reads it; recording it only for one was
    considered and not taken (up to about 0.7 µs a row, an estimate), since it changes when the overlay is built;
  - the ordered index's share of an update: about 2.1 µs a row, 8.4 ns a slot moved, amortized over the bench's moves
    (the slots between a row's old and new places, and the index's routing and search for them).
  A change that raises a part is a regression the bench names. The load of 2 M rows: 6.9 s, 487 B a row (about 974
  MB), `benchmarks.md`.
- **Step checks** (section 6) read caches through the overlay; **`cached` members** (section 5) let other objects on
  the host read an owner's caches inside them.

---

## 11. Kinds of state

| Kind | For | API |
| --- | --- | --- |
| document | data the object owns | `self.document`, `self.tx` |
| derive | computed values | `self.derive(sources, fn)` |
| Durable's views | the conversation view, task graph and Durable documents | `self.follow(attach)` over Durable's observers, `self.follow(over, attach)` over each runtime a registry gives (§24); feed derives and state members |
| paged method | large or queryable collections | a method returning pages (chat history) |
| table | a plugin's own records with queries (owner, 2026-10-21) | `self.table`, the store's query DSL |
| live query (own) | the owner's own bounded window, live (owner, 2026-11-03) | `self.query(table, q, limit)` |
| named query | a store's records as others read them (slice 14) | `queries(Item, { name: argsSchema })`, `self.queries`; a facade re-exposes a reference's |
| live query (named) | the first `n` rows of a named query, live | `self.liveQuery(namedQuery, args, { first })` |
| count | the exact number of rows of a named query: every matching row read on each run | `self.count(namedQuery, args)` |
| list | a named query a screen loads more of, or reads whole; backs a `listOf` member, runs only while followed | `self.list(name, [[namedQuery, args]], { first })`; whole: `self.list(name, [[namedQuery, args]])` |
| ordered member | rows another runtime keeps in memory in a declared order (an access index), attached while a list reads them; over a changing input (a search), attached anew for each | `ordered(Row, { key, order })`, `self.ordered(attach)`, `self.ordered(over, attach)` |
| list over an ordered member | the member's rows a screen loads more of, or reads whole; no store read | `self.list(name, ref.rows, { first })`; whole: `self.list(name, ref.rows)` |
| cached table | a table's rows in memory, current after every adopted commit, in declared indexes, read synchronously (metadata, not content; section 10) | `self.cache(table, { columns?, indexes, ordered })` |
| `cached` member | an owner's caches, read by other objects on the host inside step checks (sections 5, 6) | `cached(cachedFacts({ ... }))`; `tx.check((read) => read(ref.facts))` |
| plugin database | derived data only: full-text search, caches (rebuilt, never synced) | a native opened by its owner |

App state lives in Chord documents; only transcript-bound data (entries, documents that fork and rewind with a
conversation) lives in Durable.

**Live queries** (decision "Live queries over an object's own tables", owner, 2026-11-03): `self.query(table, q,
limit)` in the factory of the table's owner returns a `Watchable` of `q`'s rows (at most `limit`, in its order): a
state member, a derive source, an `on` source. Chord runs it before the object goes live (with its documents and
tables, section 10, inside the host data gate; in a version with followed members at the reader step instead, only
when something follows it then, and outside that gate as a named reader's first read is: its read is in the store's
index as any read, so a host data operation after it runs it again; section 11, "Followed members and demand") and again in the commit step of every commit that can change it (the skip test, section 10);
the rows are adopted in the commit's batch and published as `diffRevisions` ops (W1), unchanged rows kept the same
objects so the diff compares them by identity. Rules: its own unnamed read (other objects read named queries); the
query is fixed for the attempt (params decide it); **a limit is required** (`invalid/args` at declaration; the store's query language keeps the limit
an argument of the runner, as `page` has it). A run that fails (a row the code cannot read) is a failed member, as a
throwing derive (one failure call, `query_failed` once per episode, `[["r", rows]]` at the next good run); the object
stays live. It is no native: a restart's successor runs its live queries again at its activation (section 21). A host
data import or delete (§10) is the one other writer of an object's tables: it runs every read over a table with a
host column of its kind again (joined and `exists` tables included) inside its commit step and adopts them in its
batch. Cost: a bound limits the rows a run returns; what it reads depends on the index its order and condition can
use, and every run blocks its host (the store's backend is synchronous). 100 rows: about 60 µs unwatched, 80 µs
watched (`benchmarks.md`). **There may be dragons** for a table written hundreds of times a second with many live
queries the skip test cannot skip. Maintaining a page from the written rows instead of running it again is left for
when a case needs it.

**Identical live reads share one source** (decision of the same name, 2026-11-26): readers of the same provider
instance's named query with the same arguments (canonical JSON, made once per read) and shape (a `{ first }` window,
or a count) share one open read (`store/shared-read.ts`), reference-counted by the readers: one entry in the store's
index and commit index, one skip test, one run, one decode and one value per write, which every reader takes (their
frames diff it once in the commit). A later reader takes the read's current value at once, with no run. Arguments
that change move a reader to the read of its new key; the provider's restart moves every reader to one read of its
successor; the last reader to leave closes the read. A shared read keeps nothing of the reader that made it (its
site, its context, its signal): each load has its own signal, and an overtaken or closed read's loads are aborted. So
that equal arguments are one key, **a query's arguments are JSON only** (a `bytes()` leaf in their schema is refused
at declaration, a value that is not strict JSON when the key is made) and **a builder reads them as canonical JSON does**: the order of an object's keys is no part of them
(an order that matters is an array), and `-0` is `0`. Lists do not share their windows yet (`slices.md`, "Carry-over").

**Named queries** (slice 14, `slice-14.md` §3): a `local` contract lists them, `members: { sessions:
queries(SessionRow, { visible: argsSchema, one: argsSchema }) }`, the argument schemas part of the fingerprint. The
table's owner returns what `self.queries(table, { map, reads?, partnerReads? }, { name: builder })` gives: one
builder per listed query, a pure function of its arguments returning a query of the table (joined or not); a query
the contract does not list is private to its owner and brings its schema (`name: [argsSchema, builder]`). `map`
gets only the columns `reads` (and `partnerReads`) list: a change of another column is no change of an item. Any
object on the store's host declares `self.liveQuery(ref.sessions.one, args, { first })` in its factory (its member
is `{ rows, more }`), `self.count(…)` (the exact number, expensive: every run reads every matching row, and every
write to its tables runs it again except an `update` that assigns none of its condition's columns), or calls
`ref.sessions.visible.page(args, n, ctx, { after })` anywhere (not live). A reference makes a named query's handle on
its first use and keeps it (slice 15 §5): a reference to a store of 23 named queries, none read, costs 1.3 KiB, not
6.4. `args` may be a watchable of the
arguments: the member shows the previous rows until the read for the new arguments has run, then switches in one
frame. The readers something follows at activation open there, after the member check and before its natives (a
waiting attempt holds none; arguments computed from a `self.follow` source or a native have no value there and fail
the attempt `broken`); in a version with followed members the others open when something follows them, after
activation, and arguments that read a followed member with no value yet wait for it (section 11, "Followed members
and demand"). One opened at activation whose first run fails (a column set nobody serves) parks its object
`failed { waiting }` until a later run succeeds; arguments the schema refuses and a builder that throws fail it
`broken`. A `queries` member exists in `local` contracts only. The wrong form of each call throws naming the other
(`self.query` given a named query, `self.liveQuery` given a table). The index rule: a named query names, in a
comment, the index its order and its condition's selective part run on; an `inArray` on one column with an order on
another walks the order's index (measured: 2.3 ms instead of 0.07 ms at 10,000 rows), so every named query gets a
plan test.

**A facade** (decision "A facade re-exposes a reference's named queries", ERNDL-1290): a `local` object offers a held
reference's named queries as its own `queries` member, so a narrow view over a store needs no table of its own (the
table keeps one owner):

```ts
const People = local("things.people", { version: 1, params: {}, members: {
  persons: queries(PersonName, { ofIds: obj({ persons: arr(str()) }) }),   // a subset of the store's member
} });
host.serve(People, (_params, self) => ({ persons: self.get(ThingsStore, {}).persons }));
self.liveQuery(self.get(People, {}).persons.ofIds, { persons: ids }, { first: 50 });   // a reader holds People only
```

- **What it lists:** its contract lists a subset of the source member's queries, each with the same argument schema,
  and the same item schema; the member check compares their normal forms once and fails the attempt `broken` for a
  missing name or another schema (results are not validated: another item schema would make the contract lie). Its
  reference has getters for the names it lists alone. A facade may re-expose another facade's member.
- **What its readers read:** the owner's declaration, resolved through every facade (`Attempt.queryMember`): the
  owner's argument check, builder, mapping, paging and plan. A facade's reader and the owner's direct reader of the
  same arguments and shape share one read; per change the work is the same, per reader nothing more is kept. Its
  readers depend on the facade alone (they park on it, the facade on the owner). Local types have no admission: what
  the facade exposes is what it lists.
- **What its readers are told** (D115): a reader follows its reference's named queries, which tell it one of three
  changes. `instance`: the reference's object has another live instance (every query reads another declaration).
  `moved { members }`: these `queries` members read another declaration (a source's successor is live). `gone {
  members }`: these members stopped serving (the facade on their path ended). A reader takes only a change of its
  member. The facade's attempt follows the reference of each member it re-exposes (`host/query-facade.ts`, not per
  reader) and passes its source's changes on to its holders as changes of that member alone, so a reader is told once
  per change, also with two members or two references over one store (an ended attempt follows nothing; a successor
  not yet live that passes a change on leaves its readers waiting for their path, below). Chains compose: a facade
  over a facade is a holder of the inner one.
- **When a facade ends** (its seal at a reload, after the drain's open part; its failure; its removal; the end of its
  object), its follows end and its holders are told `gone` for its re-exposed members. A reader that read through it
  retires its read, as a direct reader's read retires with its provider: a live query or count ends its subscription and
  keeps its last value (no failure call), a list lets go of its windows (their queries, rows and decoding: a run
  computed before adopts into nothing) and keeps its rows, its kept end and its requests, so a `more` asked in the gap
  is the successor's (as one asked while a provider restarts), unless nobody follows the list meanwhile: a pause ends
  the gap, its waiting and later `more` calls answer `null` and it opens a first page when followed again (D3). When the
  successor is live the readers are told (`instance` through their own reference, `moved` from a restarted inner facade)
  and read through the new path: a list from its kept end with the requests asked meanwhile. A removed facade's readers
  keep their rows. The owner tells no `gone`: its reads retire with its attempt, for direct and facade readers alike.
  **Restart cost:** a facade's restart costs its readers what a provider's restart costs a direct reader: each live
  query or count it alone held runs again on the successor (a read a direct reader keeps open is taken at once), each
  list reopens through its kept end; equal rows send no frame. The owner's restart under a live facade costs facade
  readers what it costs direct ones. A list through a facade keeps its end by the facade's path (the facade, its member,
  the name).
- **A gap in the path is no failure** (D125): a reader that reads again (a move, or its arguments changed) while
  resolving its path finds a reference or object on it not live yet (by its state: unbound, waiting with no failure,
  or activating with no old attempt serving; the resolution answers `loading`, `failed` or the declaration, before
  any builder runs, never judged by an error's code) keeps its last value and its requests and reads at the
  next move, which that object's going live tells (it is followed by the link before it: the reader's own reference
  or a facade's forwarder). So an outer facade live before its middle one, or arguments changed while a facade's
  successor opens, wait; a direct reader whose arguments change while its provider restarts waits the same way. A
  failed or ended provider on the path, a contract mismatch, arguments the schema refuses and a builder that throws
  (whatever its error, `not_ready` too) fail the reader; a failure ends the gap (a list's `more` is then the failed
  list's, as above: one without an end rejects at once).

**Lists** (slice 14, `slice-14.md` §4; decision "A list is its query's rows through one end", ERNDL-1177):
`self.list(name, [[namedQuery, args]], { first })` returns `{ value, more }`: `value` is a `Watchable` of `{ rows,
moreAfter }` (a state member), `more(ctx)` a method's body. A list is **the query's rows from the start of its order
through one end** (a position: the order columns' values), or all of them while it has none; `moreAfter` is "it has an
end" (true may be stale: the `more` that loads nothing turns it false; false never is). After every commit the value is
exactly those rows as the commit left them, one frame per commit that changed it. So a loaded row leaves only when it
left the query (deleted, no longer matching, its joined row gone), moved behind the end, or the arguments changed; never
because rows arrived, never by a count, never for one frame and back. A list backs only a followed member (a `listOf`
member, section 5); nobody following it, it has no window (list design D3): its reads leave the store's index, its rows,
requests and kept end go, and followed again it opens a first page; `more` on it then answers `null` and asks nothing. A
list
that shows everything takes every row that arrives, in front, between or behind; every row a commit brings into the
range is in that commit's frame (no cap: what a commit reads follows what it wrote).
- **The end** is set by the first run (with more than `first` rows: the `first`-th row's position; else none) and by
  `more` (the next `first` rows behind it, the end moved to the last of them, or gone when none follows); deleting or
  moving the row it was taken from changes nothing.
- **A list read whole** (ERNDL-1411): `self.list(name, source)` without options, over a named query or an ordered member
  (below), returns `WholeList<T>`, `{ value }`: a list that never has an end, so every row from its first value,
  `moreAfter` always false, and no `more` (nothing lies behind it; the type has none, so nothing can ask for a page).
  Written as a number (`{ first: Number.MAX_SAFE_INTEGER }`) the same list would carry a page size that means "no page",
  and a SQL window's page arithmetic would leave the safe integers. Options given must hold `first`, a positive integer:
  `{}` is refused naming both forms (`{ first: n } is a positive integer; omit the options for a whole list`), in a
  reload's staging too. Everything else is a list's: its value is a `listOf` member's, it backs only a followed member,
  runs only while followed, follows each commit by the rows it wrote, keeps its rows through a failure and heals, and
  moves across restarts. Its object keeps no end for it, both ways, from its declaration (whatever follows: no value
  yet, never followed, a failed first read): it always opens whole (an end kept by paged code before it, a reload from
  `{ first }` to whole, is forgotten, since opening through it would show the rows through that end only), and a paged
  successor (a reload to `{ first }`) opens a first page, not every row through "no end": a page size asked for is
  shown. **Its cost over a named query** is a paged list's after `more` loaded every row, a state any list may reach:
  its first run reads every matching row (`LIMIT -1`, as a run through an end does); a commit follows its written rows
  by key (one keyed statement per written row, never the list's length); a write that names no row, or more written rows
  in one step than the follow takes (`max(8, rows / 8)`, "One read, a window" below), runs it whole, as it runs any
  window through its end. Its memory is every row it holds (stored, keyed and decoded): about 0.5 KiB a row of two or
  three columns read (`benchmarks.md`, "Lists over an ordered source": 479.5 KiB a list at 1,000 rows, 106.8 KiB at 150
  rows), more for wider rows; its named query has a plan test as every named query does (section 10). Over an ordered
  member it holds references to the provider's rows (or, with `project`, its own projections). A live query keeps its
  required `first`: it runs again whole on every commit that can change it, and the bound is what keeps that cheap.
- **One read, a window** (`store/window.ts`): its first run reads `first + 1` rows. A commit that writes a table the
  query uses follows its written rows: per written row, the query's own statement restricted to the rows it pairs
  with (`ReadPlan.paired`: `t.key = ?`, or the joined columns, through the end, no order), applied to the rows the
  window has as splices; nothing for a delete or an update of no used column outside the window, nothing for a row of
  another bucket. A key written twice in a transaction is asked once: the database says what the writes left. Cost
  per written row: one keyed statement returning its paired rows, never the list's length. A write that names no row
  (`updateWhere`, `deleteWhere`, host data), a pairing that is not keyed or not stable, a written row that pairs with
  more than 8 rows (the statement reads at most 9, `PAIRED_ROWS`), or more written rows in one step than
  `max(8, rows / 8)` run the window through its end instead (all its rows, no limit). These two numbers are no caps
  (past them the window is read whole, as correct): they are where following stops paying. A keyed statement costs
  about what 3 to 5 rows of a run cost in the store (2.5 µs against 0.73 to 0.77 µs a row of six columns,
  `bound-limit.ts`, ERNDL-1297; 2.0 µs against about 0.4 µs a row of a narrower table, ERNDL-1177 round 7, less the
  statement's compile its runs then paid), and a run of a list also decodes and diffs every row it has; so a step
  follows up to an eighth of the window's rows, and a written row that pairs with many (a partner row many rows join)
  is no keyed change of a few rows.
- **Only the changed rows are touched (D61, ERNDL-1177)** (`store/window-rows.ts`):
  - **Rows and splices.** The window keeps its rows in the query's order, by key, and by the value each pairs with in
    another table. The rows a written row changes are found by key (the rows of its key, or that pair with it), their
    places by a binary search in the order, and the change is a list of splices (at a place: the rows taken out, the
    rows put in). A run (a first page, a restore, a fallback) reads whole, and the list decodes and diffs it whole; a
    `more`'s load appends its rows as one splice.
  - **What the splices change.** The adopted rows' maps (by key, at adoption); the keys the commit index files the
    window by (the keys put in are filed; the keys an adopted splice took out are unfiled unless a view still kept,
    the group's not adopted yet, has them; a group's own view of the keys it touched goes when the group is adopted or
    dropped); the list's decoded rows (only the rows put in are decoded; the rows taken out leave them); and the
    list's frame: within a splice, the rows of keys it takes out and puts back that keep their order relative to each
    other stay where they stand (the most such rows: a longest increasing run, O(k log k) for the splice's k rows), each
    sent as its own diff at `["rows", i]` (nothing when it decodes to the same row); the other rows taken out and put
    in (rows gone, new rows, a row that moved past the ones that stay) are splices, `["p", ["rows"], at, removed,
    rows]`. No whole-value diff.
  - **The one O(n) term (D70).** Per list and committed batch the run's row array and the value's rows array are each
    one flat copy of the new array (never per row: one copy whatever the splices). The value is a JSON array its
    readers keep (immutable by convention: a watch's `before`, a reader holding the old value); removing the copy would
    change the list's value type, an API change. Measured (`test/bench/list-heap.ts`, `benchmarks.md` "Lists through
    one end"): 3 to 4.5 µs per 1,000 loaded rows per list and commit (one list: 63 µs a message at 10,000 loaded rows,
    34 µs at 50; 35 lists of 10,000: 1.7 ms).
  - **Commit groups.** A later step of a group reads the window as the group's earlier steps left it: their changes
    laid over the rows before the group, kept with the group's backend transaction, so the adopted rows change only
    when a run is adopted (in commit order), a rolled-back group's changes are dropped with it, and a refused step's
    run is released at once.
  - **What a list keeps.** Its value, and while it has a window, the rows the value was made from: a list that failed
    or switched lets go of the window it was made from (its rows, their decoding, its provider's query) and keeps its
    last value alone.
- **`more`** asks the window for `first` rows behind its end and resolves once the list shows the rows it asked for (or
  switched to other arguments or ended).
  - **Whose request.** A request is asked of the window the list reads (or is about to) when `more` is called, not when
    an earlier call's load is done: two calls on A are A's, whatever the list reads by then. It belongs to the read it
    was asked of (`host/list-requests.ts`) and lives above the read's registration and the window (a binding that
    changes, a table that is held while a migration runs: the next window is opened with it): a new window of the same
    read (a binding that changed, a provider restarted with the same query and order) takes it over and its first run
    reads a first page and a page per such request, a window of another read drops it, and one asked while the provider
    restarts (no successor bound) is the successor's, whatever it reads. A request asked of a window that shows
    everything is taken when it shows its rows (nothing to load: no turn in the queue).
  - **Its place among the writes is its call.** A load in the store's commit queue, between commits
    (`ChordStore.inLine`), takes it, queued at the point it is asked. The load the window queued last takes it while
    nothing was queued after that load (a commit, a series, an export, a replay, an outbox switch, another load) and its
    turn has not come; else a load of its own is queued then. So two calls with nothing queued between them share one
    load and one frame; a request asked after a commit was queued is read after that commit; one asked while a load
    reads is read before any commit queued after it. A load runs after every commit queued before it was adopted, so it
    extends rows that are the database's and no commit comes between its read and its adoption (it waits as a commit
    does, also behind an export that holds the queue); it reads only the rows behind the end for the requests it takes,
    and one witness, appended to the rows the window has. A commit's step takes only the requests no queued load takes
    (asked while the window's first load read, or left by a load that ran while the list was failed): a request with a
    queued load is that load's, read at its place (the step follows the window, or runs it through the requests before
    that load's). A load and the commits queued after it keep their order: a turn in line starts a new commit group.
    One exception: a request carried into a new window (a binding change, a provider restarted with the same query and
    order) is read at that window's first run, wherever it falls (a commit's run of the new window before the request's
    load included): the switch reads the target again, from the end the list kept.
  - **First loads.** A window's first load (a first page, a restore through a kept end) extends nothing and runs outside
    the queue, as other reads do: until it has a result, every commit over the window's tables runs the window, and that
    run's adoption drops a load that read before it; a request asked while it read is loaded after it.
  - **When the list fails** while a call waits (a failed run or load, a row the mapping cannot read, a new target's
    failed first run, arguments the provider refuses), the call rejects with the failure and its request stays. The
    loads queued for the calls a failure rejected take nothing while the list stays failed, and still cover their
    requests; a commit's run that heals the list before their turn lets them read at their place (so a failure and its
    healing commit give the same list in one commit group or in two: a group's later step cannot know an earlier step's
    adoption will fail). A request asked while those loads are suspended gets a load of its own (it never joins a
    suspended one); once a heal resumes them, the load queued last takes the next request again (D77's rule). A request
    no queued load covers is the next commit's run's, or the load of a request asked after the failure, which takes it
    too (a `more` after a rejected one loads both pages). A call on a failed list that has an end asks too (rejecting
    only if the list is still failed when its page would be shown); one on a failed list without an end rejects at once
    and asks nothing.
  - **The checkpoint.** The end the object keeps and the requests served by it are one checkpoint, taken once the list
    shows the rows (a page whose rows cannot be mapped moves neither). A window's loads end with it, also when its
    provider retires (its query's close): a load that fails late is aborted, no failure of the store.
- **Arguments and restarts:** other arguments (canonical JSON) or another order open a first page; the holder sees the
  old value until it ran, then one frame. The object keeps each list's end by its name across its attempts
  (`ChordObject.listMemory`, with the table, order and arguments it is a position of): a restart of the list's object,
  of its provider, or a change of a column set's binding the query names opens the window through the kept end,
  exactly, and switches in one frame (a `more` called while such a switch is pending or the provider restarts waits
  and loads behind the rows the list shows next). The kept end names the named query by the path the list's reader got
  it through, three fields compared one by one: the provider object, the reference's `queries` member (none for an
  object's own query read there) and the query's name; through a facade, the facade and its member. Another query of
  the same table, order and arguments, another member exposing the same declaration (a facade's and the owner's
  included), opens a first page; declarations reordered keep it. A failed run fails the list until a run succeeds, and
  that run reads through where the last good run left the window (its end and the requests it took): no loaded row
  leaves for a failure; arguments the builder refuses fail it until arguments build again.
- One list object per screen (a remote object with the screen's own id in its params); a re-hold sends everything it
  has loaded. A keyed document's keys still have no live list. Lists over several named queries merged into one,
  and windows shared by readers of the same target (ERNDL-1176) are carry-over
  (`slices.md`).

**Lists over an ordered source** (ERNDL-1317; decisions.md "Lists over an ordered source"; `host/ordered-source.ts`,
`ordered-member.ts`, `ordered-window.ts`, `ordered-list.ts`, `sorted-splices.ts`; read whole: ERNDL-1411). Problem:
rows that live in memory (the things layer's access index: who sees what, computed there) cannot be a named query, and
paging them by SQL over the index's ids restarts every window at each change of the visible set (x-lists' bench: 150
loaded rows back to 50 after one Read granted; 30 SQL restarts for 30 screens), while a second implementation of lists
in the index would copy every rule below. So Chord lists read an ordered member (paged, or whole:
`self.list("things", rows)`):

```ts
export const ThingRows = ordered(ThingRow, { key: ["thing"], order: ["hidden", "name"] });
export const ThingsSource = local("things.things-source", { version: 1, params: { workspace: str(), caller: str() },
  members: { rows: ThingRows } });
host.serve(ThingsSource, (params, self) => ({
  rows: self.ordered((observer, ctx) => index.source(params, observer, ctx)),
}));
// the index: after a change, the new sorted array and the ops on the one before
observer.advance({ kind: "value", value: after, ops: sortedSplices(before, after, ThingRows), retired: false }, ctx);
host.serve(ThingsList, ({ workspace, view }, principal, _admitted, self) => {
  const list = self.list("things", self.get(ThingsSource, { workspace, caller: keyOf(principal) }).rows, { first: 50 });
  return { list: list.value, more: (ctx) => list.more(ctx) };
});
```

- **The source** (`self.ordered(attach)`): `attach` has `self.follow`'s shape, a `FollowAttach` resolving with the
  attachment `{ value, detach }` (`undefined`: absent), its value every row in the member's order (immutable by
  convention, or spliced in place: below), each change a `WatchCall` whose ops are Chord ops on that array (its
  `retired` flag is ignored: an ordered member is no document). **Demand** (as ERNDL-1242's readers): it attaches on the
  microtask after the first list's window opened (a list reads only while followed; outside the window's batch, since
  the runtime may call Chord), when a window still reads it then (a window opened and closed in one turn attaches
  nothing, and the source is idle again: a window opening later attaches it), and detaches a microtask after the last
  window closed, if none opened meanwhile; detached it keeps no rows. Every list over the member of one provider object
  (screens with equal params) shares one attachment; each list has its own window. A call inside a running batch (a
  provider adopting in the store's commit step) is applied there, a call outside one in one batch on the next microtask
  (as `self.follow`'s); applying it tells every window inside that batch's adopt phase, so each list's frame is in the
  commit. **One rule per source, decided at its declaration:** a plain source (`self.ordered(attach)`) is as above:
  immutable arrays, the calls made outside a batch applied together on the next microtask, no splicing in place. A
  source over the owner's values (`self.ordered(attach, { project })`, below) applies **every** call at once: inside the
  running batch, or outside one in a commit of its own (`batch.within`), never queued. So each call is read against the
  array and the projections as they are at that call: its owner may splice its array in place, hand a new one (a
  rebuild, whole, off the commit path) and splice that one in place right after, and a mark told in a later batch is
  never read into an earlier call. Telling from the cache feed, inside the commit's batch, its frames are that commit's;
  a call outside one is a frame of its own. Either way the owner never changes an array it passed as an op's values
  (windows keep them as given). Calls of an attachment let go of count nothing; of the calls before the attachment
  resolved only the last counts, and is let go of once the attachment resolved, failed or was let go of. **Failures:** a
  `failed` call fails the source (the windows' lists fail with their last rows, the waiting `more` calls reject),
  reported `follow_failed { object, error }` once per failure episode; its next value heals it, taken whole. **Reported
  once the failing call is applied:** an ordered source's `follow_failed`, and a list's `query_failed` over an ordered
  member, reach `onError` on a microtask, after the call that failed was applied to every window. A report's handler may
  correct the runtime at once (drop the record a projection could not read, supply a fallback value, fail it again): its
  calls are then ordinary calls, each applied in its own right against the array and the projections as its call finds
  them, never in the middle of the failing one, which would overwrite them; every failure episode among them is
  reported. The cost is one microtask per report, none per value. A `failed` call made before the attachment resolved is
  the same failure of an attachment that stays (its next value heals it). An attach that throws, rejects or answers
  `undefined`, and a runtime ending the observer `failed`, fail it the same way and attach again after follow-over's
  backoff (1 s doubling to 60 s, `nextDelay`) while a window is open; the member fails, the object stays live. `end({
  kind: "ended" })` is final for that attachment: its rows stay while lists read them, and once none does the source
  lets them go, and the next window attaches again. The attempt's end detaches it and retires its windows. An
  attachment's observer and its pending settlement reach the source only through the attachment's token, which the
  source cuts when it lets the attachment go: a runtime keeping an old observer, or an attach still pending, keeps no
  source (a superseded provider's source is collected while its attach pends), and a late attachment is detached once,
  its errors reported. A `detach` that throws is reported (`follow_failed`) on a microtask too, so after the failure
  that ended its attachment.
- **The ops the windows follow:** top-level splices `["p", [], at, removed, rows]` in ascending order (each at or after
  the rows the one before put in) are the cheap path, read once by the source as splices of the rows before
  (`ascendingSplices`: one pass over the ops, whatever the number of windows): splices that touch (one starting where
  the one before stopped in the rows before) are read as one, whose rows put in are the op's own array when one op
  brought them, else one slice of the new rows (they stand together there; made once the whole change read as splices,
  so a change that falls back to whole rows copies none), and a splice that changes nothing is dropped; so two splices a
  window sees have an unchanged row between them, and a run of single-row ops costs it one splice. Any other ops (`["r",
  value]`, a move, `s` of a whole row, in-row ops, splices out of order) make each window take its rows from the new
  value (the rows through its end: a binary search and one slice, then the list's frame a diff of its rows: O(window)).
  Nothing checks the provider's order: rows out of order are the provider's bug, as any value is its provider's.
  **`sortedSplices(before, after, ordered)`** gives a provider that recomputes its rows whole those ops by a merge walk,
  O(before + after): a row of a key at the same place equal to its row before (`sameJson`) is put back into `after` as
  `before`'s object (`after` is the caller's new array, handed over), so it sends nothing; a changed one is a splice of
  one row out and one in. A provider that knows what changed (the index's incremental sources) writes the splices
  itself.
- **Over the owner's values** (ERNDL-1381): `self.ordered(attach, { project })`. The array holds any values (the owner's
  cached records, a view's references to them), and `project(value)` makes the member's row of one (its declared schema:
  order fields and key). Readers see the member as ever (`self.list`, `more`, kept ends, `moreAfter`). The ops splice
  values; the windows project. The owner's rule: the array is in the order of its values' current projections (the
  member's declared order), and whatever changes a value's projection (a mark, a field) is told as a splice of that
  value (out, and back in at its place) in the same batch: Chord never projects again a value it was not told of. A move
  is told as ascending splices: a value moving up goes in at its new place first, then out behind it (`["p", [], to, 0,
  [value]]`, `["p", [], from + 1, 1, []]`), one moving down out first, then in; "out, then in" for a move up is no
  ascending splices, and every window reads the array whole (example 92: 8 projections for a move that costs 1). The
  observer's calls are typed by the values (`OrderedValueCall<V>`: splices and whole replacements of `V`s; JSON only
  after projection), checked: `V` comes from the attachment's declared type, and an attachment written inline annotates
  its return type or `project`'s parameter (the observer's `V` is not inferred from its use). There is no `compare` of
  two values: a window compares a value with its end, a position of the member's order fields (kept across restarts as
  data, with no value behind it), and a value-to-value comparison could not serve a kept end and would compare an old
  record with the marks as they are now. So a window projects a value when it enters the window (its first value, a
  change, a `more`), and besides only to compare one with its end: the first value past it, for a splice reaching past
  its last row, and the probes of a binary search through a kept end (a whole value: a first value, a value after a
  failure, a restart, ops that are no splices), O(log n). Counted as each is made (one that throws too):
  `chord.ordered.projected`. Nothing is cached per value: a window holds the projections of its own rows, each list its
  own (two screens of one view project its first rows twice); a projection made to compare goes once compared. A
  `project` that is no function, or throws, is the list's own row-making code failing, as a SQL list's mapping that
  throws on a loaded row: nothing of the window changes, its list fails with its last rows and reports it
  (`query_failed`, once per failure episode, on a microtask: above), a `more` whose page it fills rejects (its request
  kept), and the next value heals it, taken whole. A source's own failure stays the source's: reported once as
  `follow_failed`, its lists quiet.
- **Over a changing input** (ERNDL-1399): `self.ordered(over, attach)` and `self.ordered(over, attach, { project })`.
  Problem: a searched list (a people picker, a search for a thing to link) is one list object per open picker whose
  rows depend on what is typed; a list object per keystroke would reopen every hold, and a hand-made switch of
  attachments (buffering the new source's calls, dropping the old one's, a guard for overlapping searches, a page
  counter beside the window) is a follow over a changing source rebuilt by hand, whose window is never restarted (after
  72 rows loaded, a search's 51 rows were judged against the old end: `moreAfter` false, the rest unreachable). So the
  input is the source's: `over` is a writable of the attempt's, `attach(input, observer, ctx)` attaches for the value
  it holds, and a method sets it.
  ```ts
  host.serve(PickerRows, (params, self) => {
    const typed = self.writable("");
    return {
      rows: self.ordered(typed, (query, observer, ctx) => directory.attach(params, query, observer, ctx)),
      search: async (query) => { typed.set(query); return null; },
    };
  });
  // the list object is unchanged: self.list("rows", self.get(PickerRows, params).rows, { first: 50 })
  ```
  Each new value (by identity) is another input, other rows. The source is a dependent of the writable for its attempt's
  life: a batch that changes it marks the source, which reconciles a microtask later with its value (A, B, A in one
  batch changes nothing), and a call or settlement of the current attachment in that batch is read after the value (a
  moved input restarts the source first: that call counts nothing), as is an attachment that resolves before the
  reconciliation (or throws at its call), and a `more` (asked right after a search, in the same turn, it reads the new
  input). Restarting lets go of the attachment (its token cut: its calls and a late settlement reach nothing; detached
  on a microtask, before the next attach starts; one still attaching is detached when it resolves, never shown), drops
  the rows, the failure, the queued calls and the backoff, tells every window in one batch that it starts again
  (`sourceRestarted`), and attaches the new input on the next microtask while a window reads it (`chord.ordered.attaches
  { reason: "input" }`; idle, nothing attaches until a window opens). A window starting again is a window opening on a
  first page: no rows, no end, no failure; its list moves it to the new read (`OrderedRead.input`: a token per input of
  the source, made at its declaration and at each change, capturing nothing of the value), so the requests asked of the
  input before drop (their calls go on, as a SQL list's at other arguments) and a `more` asked meanwhile is a page of
  the new input's first value. The list shows its rows until then and switches in one frame, a replacement; a failure of
  the new input's attachment fails it with its last rows (as a failed first run with new arguments), its retry heals it
  at a first page. A kept end is a position of its input: the list's object's successor opens through it while the
  source's input is the same, else a first page. **The input is the provider attempt's** (a writable): the provider's
  restart makes another input, whatever its value, so its lists open a first page of the writable's initial value (a
  page that searched sends its search again when its hold becomes live); a source of no input keeps its lists' ends
  across the provider's restart. A paused list drops its requests and keeps nothing of what it read (no old input is
  pinned). `over` is a writable only, checked at declaration and in staging (plugin code is bundled without type
  checks): a registry value's new value is mostly a new runtime of the same rows, which should keep a list's end rather
  than start it again. Example 96.
- **The window** (one per list, `ordered-window.ts`): the source's rows from the start of the order through the end, a
  position (the end row's values of the effective order, `OrderedEnd`), or all rows while it has none. A whole list's
  window (`self.list(name, ref.rows)`, "Lists" above) is the latter from its first value: its first page is every row
  the source has, it never sets an end, and every splice reaches it, so rows join in front, between and behind; it is
  asked for no page. Otherwise the first value is a first page (`first` rows, the end at the last of them when more rows
  follow) or, opening through a kept end, the rows through it exactly (a binary search; the kept end is the window's end
  from the start, also while its first value has not come or failed); then the pages of the requests carried over, all
  at once (the count through them, one slice: one copy whatever the number of pages; each request served, also past the
  source's end). **A change:** the source's splices are walked as far as the new rows, sorted, can still reach the
  window: the walk stops at an unchanged row behind the window's rows that no splice took out (every later row sorts
  after it, past the end), or at a row put in past the end once no later splice can take a window row out (a removal
  that crosses the end lets a splice where it stopped still reach the window: `b, c` out of `a b | c d` and `aa` in
  where `c` was joins). Each splice is clipped to the window (the rows it takes out before the window's length; the rows
  it puts in at or before the end, a sorted run, so its front; a splice behind the window's rows puts them in at its
  length), and within a splice the rows of a key it takes out and puts back that keep their order send their own diff at
  `["rows", i]` (the SQL list's rule, `list-ops.ts`); the window's rows are one flat copy when a splice reached it (the
  one O(n) term, "Lists" above), none otherwise: a change outside the window walks no window row and costs at most two
  splice visits and at most one row comparison: none for a no-op, one for a single run or a change wholly behind the
  window (two for a run at its length and another behind it), copies nothing and sends nothing (at most `["s",
  ["moreAfter"], v]`). **`moreAfter` is exact:** rows follow the window's rows in the source now. **`more`** takes
  `first` rows behind the end from the source's current rows at its call, in a batch of its own (`batch.within`), the
  end moved to the last of them or gone when none follows (also with no row behind it: rows arriving later then join);
  there is no load, so its place among the commits is its call (as for a SQL list's `more`, "Lists" above) by
  construction, and two calls in one turn are two pages.
- **The list** (`ordered-list.ts`) is read as a reader reads (`query-reader.ts`'s `Reader`, generic over what it reads:
  `GivenQuery` for a named query, `GivenOrdered` for an ordered member, no arguments): wanted at activation when
  something follows it, armed, paused and resumed as a named query's list, closed at its attempt's end. Its reference's
  member (`ReferenceOrdered`) resolves through the binding to the serving instance's source (`resolveOrdered`, D125's
  states: the source, a gap while nothing serves yet, a failure), and another live instance of its object (a provider's
  restart) moves it: the list reads the successor's source. What a list reads (the provider object, the member, its
  order) is named when the member resolves, its reference bound. **The lifecycle** (a failure of what it reads, a
  retirement, a pause, its attempt's end, the wait of a `more`, the kept end) is every list's, `list-lifecycle.ts`'s
  `ListLifecycle`, shared with the SQL list (D241). When its source's attempt ends the list lets go of that window, and
  so of the source and its provider, keeping its value, its kept end and its requests: a `more` asked in the gap is the
  successor's; a pause ends the gap (its `more` answers `null`). **Requests** (`ListRequests`, its `ReadKey` an
  `OrderedRead`: provider, member, effective order, the source's input): a `more` asked while no window can read it
  (the window's source attaching or starting again for a new input, a provider restart's gap) is the next window's of
  the same read, a page per request when it has rows.
  **Failure** (its source's, or a `project` that threw for one of its rows): the list fails with its last rows; a `more`
  on it with an end rejects with the failure and its page is read at the value that heals it, one without an end (or
  without a window: its path failed) rejects at once and asks nothing, as the SQL list's; a paused list's `more` answers
  `null` (a list nobody follows has no window). **The kept end:** `ChordObject.listMemory` keeps `{ read, end }` by the
  list's name (a tagged `KeptEnd`); the list's object's successor, and the list reading a provider's successor, open
  through it exactly; another provider, member, order or input opens a first page; a paused list drops it (nothing
  follows it, so it keeps nothing of what it read). A provider's successor attaches when the lists move to it, once it
  is live (no object-level pre-attach): the lists show their rows meanwhile and switch in one frame.
- **Cost:** per change one pass over its ops at the source, and one slice of the new rows per run several ops brought
  (made once the change read as splices: a change that falls back to whole rows copies none; shared by every window);
  per list, the splices that reach its window and at most two more, one at its length and the first past it (a
  comparison per row put in, to the end, and one for the first row past it), and one flat copy of its rows when one did;
  for a change outside it, at most two splice visits and at most one row comparison: none for a no-op, one for a single
  run or a change wholly behind the window; per `more` one copy of the window's rows and a slice of the source's; per
  open list its window's rows (references to the source's rows, shared with the provider; over the owner's values, the
  projections of its rows, its own) and its end. A whole list's window holds every row of the source, and every change
  reaches it: one flat copy of its rows per change of the source's rows (the one O(n) term, "Lists" above, about 3 to
  4.5 µs per 1,000 rows). With `project`, a projection per value entering a window, per comparison with an end (the
  first past it at a splice reaching past the window's last row) and per probe of a search through a kept end. No store,
  no SQL, no index of keys. Measured: `benchmarks.md`, "Lists over an ordered source".

### Followed members and demand (ERNDL-1242; decisions 138, 141; ERNDL-1180's option C)

Problem: a list member and the reads behind it ran and crossed the link for every holder of a reference, also for one
that never looks at it. Example: an agent holds a notebook only to call `add`; with Anna's page open, 1,000 notes
written ran 2,000 list runs on the server, sent about 296 KB to the agent's host and grew its unread list to 1,049 rows.
The rule: a followed member (`listOf`, `whileFollowed`, section 5) runs only while something follows it.

- **Followers.** Every JSON source counts what follows it: its watches, its subscribers (a hold over a link, a
  reference's member passing a watch through), a hold's declared follow set and a reference's follow leases (`follow`,
  `followMembers`, section 7) and the sources that follow it on someone's behalf. A derive followed follows each JSON
  source it reads (it lets go of them, and of the last good value a watch opened while it is failed would start at, when
  nothing follows it); a reference's member follows the instance member it is bound to (a move moves the follow); a
  reader follows its arguments' source while it reads; an admission follows its decision for the decision's life (a
  decision over a followed member with no value yet loads, keeping the last decision). Only 0↔1 changes travel (an
  admission's decision is followed only when it got a reference to a contract with followed members: any other follows
  nothing). In a version with followed members the object follows its plain members and the readers (own queries
  included) no followed member alone reads for the attempt's life (section 6), so everything unmarked runs as before. A
  version without followed members follows nothing at all and arms no reader (decision "Followed members", paying no
  follows where nothing is followed): with decision 138's rule (below) nothing of it can reach a list or a followed
  member.
- **Availability is part of a source's state.** A source's start is a value, a failure (with its last good value) or
  `none`: no value because nothing follows it or it has not run yet (`valueless` asks for `none`, nothing is thrown to
  find out). Framed sources, derives and reference members keep what their watches have as none, a value or a failure
  they were told: a first failure (none → failed) reaches every subscriber waiting for a first outcome (a watch waiting
  to open wakes and goes on waiting: a failure with no last value is nothing to start at), a failure after a value is
  told once, a failure after a failure is not; the next value is `[["r", value]]`. A derive
  over a source with no value is `none` itself (nothing reported); a reference member whose followed member gets or
  loses its value by its followers alone marks the derives over it.
- **Readers pause.** A reader's source (a `self.liveQuery`, a `self.count`, a `self.list`, and in a version with
  followed members the owner's own `self.query`) is armed by its attempt after activation: a microtask after its
  followers changed (outside the batch or delivery that changed them), it reads when something follows it (one run,
  its first value `[["r", value]]` to its watches), else it pauses in a batch of its own: its shared read lets go of
  it (the last reader closes the read, which leaves the store's index and commit index), a list closes its windows,
  drops its requests (a waiting `more` answers `null`) and its object's kept end (a sealed attempt's list leaves the end
  to its successor), and the source goes back to `none`, its value or failure gone and the derives over it marked. A
  paused reader neither follows nor computes its arguments (their source no longer marks it) and forgets the
  arguments it read; it reads them anew when it resumes. A read forgets the arguments read last before it computes
  them, so arguments that failed and come back the same are a move like any other. An unfollow and a follow in one turn keep the read. A reader
  is `declared`, `opening` (its attempt waits on it), `reading`, `paused`, `waiting` (followed, it cannot read yet:
  arguments that read a followed member with no value yet, a path not bound yet, a target that failed; a move tries
  again) or `closed`; a pause from reading, waiting or opening always vacates its source. Whether it waits or fails
  is decided by where it stops (D125: only an unresolved path is a gap), never by an error's code: a live provider's
  builder that throws, or arguments the provider refuses, fail its member (or, opened at activation, break the
  attempt) whatever it throws; arguments that read a followed member with no value yet (a reference's member, which
  following them made load) are waited for, at activation and in an admission too (their first value moves the reader
  and wakes its attempt). Arguments that cannot be computed are decided by where the failure comes from, followed back
  through the derives that passed it on, never by its class: a dependency's failure (a reference's member, an earlier
  read, a registry value) is waited for, and the arguments move once it heals; the arguments' own derive throwing, or a
  followed source read before it attached (`invalid`, naming the rule: it would get no value while the attempt waits),
  is the reader's own code. The owner's own `self.query` of such
  a version loads at the reader step when something follows it then (a failure of that first load fails the
  activation `broken`, as before), else when followed.
- **Object-level demand.** An object counts, per followed member of its current version, the holders that demand it: a
  reference whose member source something follows, a hold whose consumer follows it (bound, or waiting to send its
  `bound`), every holder of an older version that has the member plain (§27: that version's promise, for the holder's
  life), and every reference whose hold declared the member (section 7, "A hold's follow set": it follows it for its
  life). Whichever attempt the object runs follows the member's source while its count is above 0: a restart's successor
  opens what its holders read before they move (a hold waiting for a window slot keeps a list's loaded end), and lets go
  when the last holder left, also while it activates: a read nothing follows any more is not waited for, an own query's
  first load included (a failure it still meets is reported), and a reader its holders let go of during the reader step
  lets go of its arguments too, so a reader that only those arguments read is let go of with it; a check is given up on
  at the drop itself (not when the drop reaches its wait), and then opens no further reader and installs no wake (calls
  behind the gate go on). A holder of such an older version, and in section 7's common case a holder whose hold declared
  members, is hydrated once those members have their first outcome: until then its reference shows `loading`
  (`ref.state`, getters, the dependencies of the objects that declared it) and a hold sends no `bound`; its event
  members tap the instance when it goes live, from the counter then (nothing emitted before is replayed). Waiting for
  that outcome observes the member (as a dependent) and follows nothing, so a getter cancelled meanwhile leaves the
  member with no follower.
- **A source with nothing to start a watch at** (ERNDL-1797; decisions.md "A watch waits through a first failure").
  Problem: a list whose first run failed made `watch` reject, and a UI binding took the rejection for "no more changes":
  it never showed the list's recovery or any change after it, and, when it was the list's only follower, the list
  paused and never retried. A rejection cannot tell a failure the source recovers from from an end, so the wait is
  `watch`'s. `watch` on a source whose start is `none` (a paused reader, a derive over one, a reference's or replica's
  followed member) or a failure with no last good value (a first run that failed, a member failed or not granted
  before the reference saw a value) follows it until a watch can start: a value, or a failure after one, then opens
  there (`openWhenValued`). A failure before that is waited through, as a reference's first values are
  (`firstValues`): the source recovers on its own while followed (a derive recomputes, a list's source attaches again
  after its backoff, a later binding brings the member back), and the waiting follow is what keeps it followed.
  - **What wakes it:** each frame of the source (a value, a failure), its end, and `Subscriber.recheck`. A failure
    after a failure sends no call, so when its subscribers were told a failure with no last value and the batch gave
    it one (a value and a failure in one batch, a derive read mid-batch, a re-bind to a member failed after a value),
    or a reference member's move made it ended (a re-bind onto an ended re-exposed reference), the source tells its
    subscribers to check again, and only the waiting one acts. The source's frame marker says which kind of failure
    its subscribers were told, so a repeated failure, with a last value or without, walks no subscriber. Nothing
    polls: each pass waits for one of these; one waiting subscriber per pending watch is removed when it resolves,
    rejects or aborts.
  - **What rejects it:** the context's abort, or the source's end, with the end's error (`Source.ended`, which each
    source that can end answers from its own state: its owner, reference or attempt gone). A reference's member
    rejects with its reference's end (`released` for a release while a watch waited), never the member's own failure
    a read keeps; one that forwards directly to an ended reference's member (a re-exposure, chains too) rejects with
    that reference's end at once, while one with a kept value still opens at it (section 7). A derive over an ended
    source is no end: it stays live on what it computes. A watch asked for inside a commit or a compute throws
    `invalid/reentrant` before it waits. A `self.follow` source watched before it attached throws its `not_ready` at
    once: a use before the attachment is an activation-order error, not a failure to wait through.
  - **What a UI shows meanwhile:** a UI binding (`useWatch`, `watchStore`, `TuiScope.watch`) keeps its watch while its
    component is mounted (D5) and shows the member once it heals. While it waits its snapshot is `undefined`: only a
    read of the member shows its failure (it throws it); `ref.state` is the object's state, `live` in these cases. A
    watch pushes no failure during the wait, since it starts at a value (`WatchHandle.value` is `T`). Reading `.value`
    follows nothing: it throws `not_ready` or the failure. A UI that distinguishes these two can ask to read again:
    `watchStore(member).subscribe(changed, onFirstFailure)` tells `onFirstFailure` once per subscription if the JSON
    source fails before its first value, even if already failed. The waiting subscriber schedules that notification
    outside the batch, only if still subscribed and still failed without a value at delivery. No extra follow, no
    change to `changed`, `useWatch` or the watch itself. A writable's or a registry value's
    store follows it without a watch (decision "Registries drop what a reload retired"): notified in a microtask
    after the batches that gave its followers a call (those before it runs fold into one notification: the store
    reads the latest), and once more when the source ends; attached also while the registry has no value (so a store
    subscribed after it lost its value sees the recovery), keeping no value: the snapshot reads the source
    (`undefined` once the value is lost), so a retired registry value is held by no store. Stopped, aborted or ended,
    the subscription keeps nothing, its returned stop included.
  - **Native sources reject:** a `NativeWatchable`'s `watch` (a writable, a registry value) with a failure and no last
    value (a registry whose first `compose` threw) rejects with the failure (the owner's decision). A native has no
    followed member behind it that a watch's follow would make run, and a registry's readers wait for a usable value
    through `host.registry` (as `useRegistry` does) before they watch.
  - **The direct keyed opens reject too:** `ref.member.watch(key, ctx)` and `ref.member.at(key).watch(ctx)` open the
    key's source at once (`openWatch`) and reject when it has nothing to start at, as document handles do. A key is
    loaded before it is watched, but an older reader's key is read through a version mapping, which can fail with no
    last value; the same key re-exposed as a member is a member and waits.
- **Activation computes the derives** whose sources have values; one over a followed member nobody follows yet
  (`none`) computes once that member has a value.

### Watchables (owner, 2026-10-21; log "Watchable and one watch API", W1-W4)

There is no `replicatedState` in v2. Everything observable is one of two kinds, sharing one lifecycle:

```ts
interface Watchable<T extends JsonValue> {   // JSON only (no bytes); documents, derives, reference members, constant(v), Durable's views
  readonly value: T;
  watch(ctx: Context): Promise<WatchHandle<T>>;          // listener (call, ctx), call: WatchCall<T> (below)
}
interface NativeWatchable<T> {               // self.writable(initial) with set(), composed registry values
  readonly value: T;
  watch(ctx: Context): Promise<NativeWatchHandle<T>>;    // listener (call, ctx), call: NativeWatchCall<T>; a change is a new value (!==)
}
type WatchCall<T> =                          // owner, 2026-10-27: a recoverable failure is a call, the watch stays open
  | { kind: "value"; value: T; ops: Op[]; retired: boolean }
  | { kind: "failed"; error: unknown };
type NativeWatchCall<T> = { kind: "value"; value: T } | { kind: "failed"; error: unknown };
// const w = await notes.watch(ctx); send(w.value);
// w.start(async (call, ctx) => { if (call.kind === "failed") return showError(call.error); render(call.value); });
// … await w.stop();
```

- **Failures are calls, watches end only for good (owner, 2026-10-27):** a source that fails and can recover (a
  derive whose compute throws, a replica member a hold lists as failed, a member a new binding lacks, a registry whose
  `compose` throws, slice 8) gives its watches one `{ kind: "failed", error }` call and keeps them open; its next good
  value arrives as `[["r", value]]` (folded with the failure for a busy listener). **A native source that loses its
  value** after its followers had one (a registry whose provider went, or whose last good composition was retired,
  §17) gives them one `failed` call, also after a failure that kept a last good value, never to a follower that never
  had one and not again while it has none; its next value is delivered whatever its identity. A native watch's
  `value` still keeps the last value it was given (its type is `T`): a follower that must keep nothing (a UI store)
  follows without a watch (below, "What a UI shows meanwhile"). A failed derive recomputes on every
  later change of its sources and on a re-bind (self-healing). Nor does a recoverable failure reject a JSON source's
  `watch`: one asked for before the source's first value waits for it (section 11, "A source with nothing to start a
  watch at", which also says why natives and the direct keyed opens reject). A watch ends only when nothing can come
  back: its owner ended (`ended`), `stop()` or a cancelled context, a throwing listener (`listener_error`),
  `storage_failed`. `self.on`
  handlers are not called for failures: a routine waits for the next good value (the failure is reported where it
  happens: the derive's owner reports `derive_failed { object, member?, error }` once per failure episode, the first
  failure after a value or after creation, not for a derive failing only because a source failed). `ref.state` stays
  a separate watchable of the object's reachability (`loading | live | failed | ended`), with the same words. A
  replica member that vanished with a binding is kept and comes back with a later binding; while failed it accepts
  only `[["r", value]]`.
- **Watch handles are Durable's, moved into Chord** (Durable imports them): `watch()` atomically takes the current
  value and buffers later commits; `start(listener)` installs the one listener; commits are delivered in order, async
  listeners awaited; a listener still busy with an earlier frame gets the commits made meanwhile as one call, from
  the **pending queue** (owner, 2026-10-23): ops stay raw and are folded through a leaf index (a map from path to
  the last pending append or primitive set; a new one on that path merges into it; any structural op clears the
  map; `r` drops everything before it); past 10,000 pending ops only "replace with the current value" is kept (no
  size, text or time caps; no folding of list appends or trims; ops come only from Chord's tracker and
  `diffRevisions`, so there are no defences against hand-written ops). `PendingOps` is Chord's shared Delta code. The
  same queue holds a link hold's ops while its window is full (section 3). Natives: every value in order, past 100 pending values one call with the newest (W4). Durable's
  event stream keeps its own queue (events are not state); `stop()` is idempotent, drops pending frames, never aborts or awaits a running call; `stop()` and
  `closed` return the end, tagged by `kind` (owner, 2026-10-27): `stopped`, `aborted` (its context aborted), `ended`,
  `listener_error { error }`, `failed { error }` (a final failure; a recoverable one is a call). Durable's synchronous
  observers take the same shapes: `advance(call, ctx)`, `end(end)`.
  **Retirement (owner, 2026-10-26, option A; replaces W2a's `[["r", null]]` frame and the end `retired`):** one
  mechanism for Chord and Durable documents, singletons and keyed alike. A watch follows its document's address; a
  retirement is one last call with a `retired` flag (a Chord document: `initial()` with `[["r", initial()]]`, which a
  wire replica applies; a Durable document: the last good value, no ops); the watch goes on, and a later
  write delivers the new incarnation as `[["r", value]]`. A watch ends `ended` with its owner (the object of a Chord
  document; for Durable the task of a task document, right after its retirement call, or the Session). Listeners take
  one object before the context (owner, 2026-10-26; tagged since 2026-10-27, above): `(call, ctx)`, a `WatchCall` or
  `NativeWatchCall`.
  A retirement call carries the address's value after the retirement: `initial()` for a Chord document, the last value
  (no ops) for a Durable one, which has none while absent. Watching an absent address gives `undefined`. On the wire a
  `state` entry lists retired members like failed ones. A per-key source in a factory, `handle.at(key)`, is a singleton per key: loaded at activation, `initial()` while absent, usable as a state member, derive source and `on` source (owner, 2026-10-26). A
  stopped watch releases every reference it held (W3).
- **Only a `Watchable<Json>` can be a contract state member**, by type and by a kind check when the object is served
  (Q14); a `NativeWatchable` never can, even holding JSON. Mutating a native value in place notifies nobody. (Event
  members go on the wire too: below.)
- **Publication (W1):** the commit step writes, adopts (pointer swaps, Durable's touched views dispatched by id) and
  marks (dirty derives; ops appended by reference to each touched hold's batch and each watch's queue). Right after
  the step, synchronously, the owner's flush recomputes the dirty derives someone holds or watches (dependency order),
  encodes one entry per touched hold into one `state` message per link and origin, and queues watch callbacks. A
  throwing derive fails only its member; reentrant `self.tx`/`watch`/`release`/`get`/`hold`/`load`/`close` throw
  `invalid/reentrant`; a delivery or flush that throws is reported (`delivery_failed`) and the others still run. The
  same boundary runs without a store seq for in-memory commits, `writable.set`, registry changes and inbound wire
  batches (a `bound` or `state` message is applied as one batch before listeners run). There is **one batch per host**,
  passed to its sources (no module-level singleton); a dirty derive nobody holds or watches recomputes lazily on its
  next read.
- **Consumers:** derives and the wire use the internal flush; app code uses watches; `self.on` is a watch owned by
  the object (first call with the current value, then every commit; Chord awaits a running call on reload); clients
  get ordered ops over the link, folded by the provider's pending queue when they fall behind (section 3); a re-hold
  gets a fresh snapshot.

### Events (decision "Events: fire-and-forget members", owner, 2026-11-11)

Folding and the window are right for state (a slow page gets the newest value, never a backlog) and wrong for motion:
a paddle position is a sample in time, worthless a moment later, and interpolation needs the samples around the time
it draws. Events are the third member kind for that (section 5): never folded, never kept. **One rule: events are
collected until the event flush, a microtask the first emit queues; the flush sends them after every `state` message
published before it runs.**

- **The list and the counter:** an emit increments the host's emit counter and appends `{ source, value, at, n }` (`n`
  the counter's new value, `at` the emitting host's `Date.now()`) to the host's event list; the first entry queues the
  flush. Commits keep flushing synchronously at their end (W1), so state published before the flush is sent first:
  `emit(A); commit; emit(B)` in one synchronous run is the commit's `state` message, then one `event` message with A
  and B. A commit whose publication waits for a later microtask (`emit(A); queueMicrotask(commit)`) may follow A.
- **Who gets an event:** each binding records the counter's value when it is made: a hold over a link when its `bound`
  is sent (one held back by the state window gets nothing before it), a same-host reference when it binds to the
  instance, a re-exposing reference likewise; a reference joining a shared remote object (§7) when it binds (it gets
  the events that arrive at its host after it bound, also one emitted before that was in transit; the provider's
  eligibility is per wire hold). Counter values are each host's own: an event arriving over a link takes
  the receiving host's next value as it arrives, and that host's bindings are judged by it. A binding gets only entries
  with a higher `n`, and only while it stays that binding: at the flush each entry goes to the bindings of its
  source's object instance that pass this test, and through re-exposure to the bindings of the re-exposing objects by
  the same test. A binding that ended before the flush (released, `loading`, failed, ended, or unbound and bound
  again, even to the same instance) gets nothing; one made after the emit never inherits it. A binding whose object no
  longer shows it live stops getting events at once, everywhere: a hold over a link untaps its event members then,
  while its state still follows the instance's admitted commits until they published (section 7); an old attempt still
  shown live during a reload's drain keeps delivering until its holds leave it.
- **Sends, then listeners:** per link and origin with entries, one `event` message (section 22), unless that origin's
  event window is full (section 3: dropped). Then the same-host listeners, outside the publication's reentrancy fence
  (as watch callbacks): in entry order, then subscription order. A listener may release, subscribe, start transactions
  and emit (into the next flush, a new list); one stopped, aborted or released before its call is skipped; one that
  throws is reported (`listener_error`) and its subscription ends, the others are called. A consumer applies a
  received `event` message the same way.
- **Re-exposure:** an object implementing its event member with a reference's (`paddle: store.paddle`) forwards each
  event unchanged, value and `at`; an object that transforms events emits from a source of its own, which stamps anew
  (a sample time the app needs belongs in the value). Per-principal filtering is a routine re-emitting (section 14).
- **No order with later state:** a `state` message held back by a full state window is overtaken by later events. A
  fact that must follow a state change on every holder goes into state.

---

## 12. Derives

`self.derive(sources, (values) => value)`: a synchronous pure function, recomputed when a source changes and
diffed into ops for the wire. Sources are `Watchable`s and `NativeWatchable`s (documents, other derives, reference
members, Durable's views, registry values); the result is always JSON (state is JSON only; bytes only in method arguments and results). A derive is marked dirty in the
commit step and recomputed in the owner's flush right after it, so its change travels in the same message as its
source (W1); a dirty derive nobody holds recomputes on its next read. One commit is one frame of a derive, its
value at the end of the commit diffed from the value before it, however often its sources changed in the commit and
whoever read it in between. A throwing derive fails only its member (`broken`). There is no `previous` (W14): `mapShared` keeps unchanged elements identical.

- **Built on what exists:** derives sit on Chord's internal publication primitive (not today's `cell.ts` or
  `replicatedState`); the diff is
  Delta's `diffRevisions` called directly (identity short-circuit: unchanged shared subtrees cost one `===`; bytes are
  atomic leaves compared by identity; equality never by stringify).
- **Container width (R24):** structural sharing is O(change) along a path, not across a container's width: changing
  one item of a flat array copies the array's slots, and `mapShared` visits every element (one identity comparison
  each). Large collections are keyed documents or bounded windows; a benchmark of long arrays (allocations, element
  visits per change) sets the documented limit.
- **The footgun:** a derive that builds new objects for unchanged data makes every commit cost O(size of the value),
  per view, because the diff must compare contents. Unchanged parts must be the same objects as last time.
- **`mapShared(f)`** (from `@earendil-works/chord` state; it moves into Delta when v2 goes upstream): an identity cache per source element: `f` runs only for new or
  changed source elements, unchanged ones return their previous result object. With it a list derive costs pointer
  comparisons, not content comparisons:

  ```ts
  const strip = mapShared((n: Note) => ({ text: n.text, at: n.at }));   // a mapper over the whole array
  self.derive([notes], ([n]) => ({ list: strip(n.list) }));
  // one appended note: one new object, 2,000 identical references, diffRevisions emits one insert
  ```

- **Cookbook** (documentation with examples per case): select a field, look up by key, small aggregates (just compute;
  the value is small); filter or map a list (`mapShared`); redaction (preferably separate documents per visibility,
  otherwise `mapShared`; computed once in the shared store, not per view); joins across two sources (`mapShared` plus
  the looked-up source's revision); a window over a large list (take a section of the source elements without
  rebuilding them, cache per-element measurements by identity, keep the window's start stable so changes arrive as
  appends). Large combined views from several sources re-path the sources' ops (as Durable's `ConversationView`);
  application code never interprets ops.

---

## 13. Natives

```ts
const watcher = self.open(async (context) => watchDir(path, { signal: context.abortSignal }), (w) => w.close());
self.onLive(async (ctx) => { for await (const f of watcher.value.files(ctx.abortSignal)) await importFile(f, ctx); });
```

- `self.open(open, close, { closeTimeout? })` (slice 2): `open(context)` gets a context aborted when the attempt is
  abandoned (a timeout, a cycle, its end); `close(value, reason, context)` gets one aborted at the close timeout, after
  which a possible leak is reported (`close_timeout`) and the rest continues. It returns a handle with `.value`, not a
  proxy: reading it before its open resolved throws `not_ready`, after its close started `released`. A value that
  arrives after its attempt was abandoned is closed at once.
  Natives open during activation (the object goes live after all opens) and close in reverse order when it ends.
  The opened value never changes during that attempt: no `self.resource`, versions, `replace`, `deps` or stale
  handles. To change a live native, the object restarts. A partly failed activation closes already-open natives
  with reason `end`; a later attempt opens them all anew. `retryOn` may appear anywhere in the synchronous factory.
  Type names: `Native<T>` (the handle), `NativeCloseReason`.
- **Order:** natives open one after another in declaration order (a later opener may use an earlier handle's
  `.value`) and close in reverse. A throwing `close` does not stop the others: on `host.close()` all errors are
  collected and it rejects with them; an object ending in the background reports them to `onError`.
- Behaviour around a native goes into routines; listeners on natives outside routines are forbidden.
- The facet may not open natives.
- What an old native does after its owner restarts is its owner's `close` (a model runtime keeps working until
  collected; a closed SSH connection fails its in-flight `exec`).
- An open that fails makes the object `failed` (`transient` with backoff, or `broken` if it says so).

- **`close` gets a reason:** `reason: { kind: "reload" } | { kind: "close" } |
  { kind: "end" }` (the plugin is reloaded and the object is native / the host shuts down / the last reference ended or
  the type was removed). Chord aborts only the object's own calls and jobs; other work using the native (Durable tool
  executions on a code mode sandbox) is the owner's: `close` may drain instead of tearing down, e.g. seal the sandbox
  (no new scripts) and end it when its running scripts finish or hit their deadline.
- **Restart stays sequential (R16):** close the old native, then open the new one. Two patterns for natives whose
  resource has work in flight:
  - **Drain in the background:** `close` detaches the old resource, returns at once, and disposes of it when its work
    has finished or after `closeTimeout` (30 s at most, Q7: a longer script is aborted); Chord then opens the new one
    immediately. Code mode's sandbox does
    this; its tool entry looks up the current sandbox at `execute()`.
  - **Replace through a registry:** the resource is a registry contribution; readers always find the current one, and a
    reader that must wait for one uses a cancellable "wait until present" with the park deadline.

---

## 14. Routines

Two kinds, declared in the factory (owner, 2026-10-24; C4 decided; slice 5):

```ts
self.on(catalog.sessions, async ({ value: sessions }, ctx) => {   // reacts to a value: first the current one, then every change
  for (const f of forwards.value.list) if (sessions[f.session]?.archived) await close(f.id, ctx);   // idempotent
});
self.onLive(async (ctx) => {                                    // called once when the object goes live
  for await (const file of watcher.value.files(ctx.abortSignal)) await importFile(file, ctx);
});
self.onLive(async (ctx) => {                                    // periodic: a loop with sleep
  for (;;) { await sleep(HOUR, ctx); await dropOld(ctx); }
});
self.onLive(async (ctx) => {                                    // set up, wait for the end, clean up
  const timer = setInterval(tick, 1000);
  try { await untilAborted(ctx); } finally { clearInterval(timer); }
});
```

- **Lifecycle (both kinds):** declared in objects, never in facets (owner, 2026-10-26: everything is done through
  objects); they start when the object goes live (in the same turn)
  and stop when it ends (their `ctx` is aborted, then
  the drain waits for running calls, bounded by `closeTimeout`). Each call gets its own `ctx` (the object's principal
  for a remote type, the host's for a local one; the host's incarnation; `ctx.get` released when the call settles).
- **On reload** the old routines' `ctx` is aborted at the restart; their calls drain with the old attempt, and the
  new routines start when the successor goes live, after the old attempt's seal: routines need no names. Example it
  prevents: an old handler midway through `restart(W1)` and a new one seeing W1 still pending and restarting it again.
  The bound is the reload drain bound (`reloadDrainTimeout`); a call still running then is reported `drain_timeout`
  and the whole old attempt is sealed (audit A12: one seal token per attempt).
- **`on(source, fn)`:** any watchable (a document, a derive, a reference member, a registry value, `ref.state`). The
  first call gets the current value (`[["r", value]]`, W2b), then one call per change; calls never overlap (S8);
  changes made during a call arrive folded in the next (newest value, folded ops); a running call is not aborted by a
  change (native sources too: a busy call is followed by one call with the newest value). A throwing call is
  reported and called again with the current value after a backoff (1 s doubling to 60 s;
  a change during the backoff calls at once; success resets it). The source ending (a released reference, its object's
  end) ends the routine without a report; a retired document does not end it (the call has `retired: true`).
- **A source with no value yet** (ERNDL-1851): a source failed before its first value, or with none until something
  follows it (a reference's `listOf` or `whileFollowed` member, a derive over one: section 11), is waited for, as
  `watch` waits (`openWhenValued`, section 11), and its first value is the first call (a failure before it calls
  nothing). The routine follows the source before anything watches it, until its watch follows it, for cost: a derive
  over several followed members, followed first, follows them one by one with nothing watching it and computes once;
  were a waiting watch its first follower, each member's arrival would recompute it, reading every member up to the
  next one without a value (n members: about n²/2 reads at start). It asks the source in the turn it started following
  it, so a value the follow gave at once (a member over a document of this host) is where its watch opens; otherwise
  it takes its watch in the turn the wait found a value (or a failure after one: the watch then opens at the failure
  and its first call waits for the next value), before anything else can change it. A source that ended (before the
  routine started, or while it waited) ends it at once and quietly: a watch would reject with the end, or open at the
  value an ended reference keeps (section 7), and a call with that value would act on a source that is gone. An `on`
  over a member of a reference released before the routine started is reported, though: the reference throws its end
  where the routine takes its source (section 7).
- **`onLive(fn)`:** called once when the object goes live. Returning ends it until the next reload or activation;
  throwing is reported and restarts it after the same backoff (reset after a run of at least a minute); an abort is
  no error.
- **Idempotent reconcilers:** a routine reconciles from the current value, writes no "in progress" flags and starts a
  job for long work. Chord keeps no state for routines across reloads or restarts; what must survive is a document of
  the object (e.g. a `lastCleanup` time, which also survives a crash).
- **Helpers:** `sleep(ms, ctx)` (rejects when `ctx` is aborted, leaves no timer or listener) and `untilAborted(ctx)`.
  Routines and handlers wait only through calls that take `ctx`; otherwise Chord cannot stop them, and the drain
  reports them stuck.
- **Re-emitting events** (decision "Events: fire-and-forget members"): an event member is no `on` source; a
  per-principal view filters a store's events with an `onLive` that subscribes and re-emits from a source of its own:
  `self.onLive(async (ctx) => { const s = await store.paddle.on((e) => mine.emit(redact(e.value)), ctx); try { await
  untilAborted(ctx); } finally { s.stop(); } })`.
- **Errors:** `onError` gets `routine_failed { object, routine, error }`, `routine` a `Position` (`{ kind: "on" |
  "onLive", position }`; natives use the same type); never uncaught.
- **Keep-alive:** routines do not count in `host.activity` (an `onLive` runs forever).
- No bare timers or callbacks that touch state outside routines, jobs or calls. Gone (C4): `every` (an `onLive` with
  `sleep`), `custom` and its `run(fn)` (an `onLive` with `try`/`finally`; callbacks that must run one at a time go
  through a small queue or the source's async iterator), names, a due time kept across reloads.

---

## 15. Jobs

Owned work a call starts that outlives the call (a shell command, a session clone, a peer send, a login's work), in
Durable's sandwich: **intent** (a transaction), **run** (any effect), **finish** (a transaction on the current code).
Decided with the owner on 2026-10-24 (decision log "Routines and jobs open points", "Jobs keep accepts", "Job crash
handling"; C3 settled this way); slice 5 builds jobs in memory, slice 6 persistence, slice 7 their reload rules.

```ts
const ShellState = defineDocument("chat.shell.state", {
  schema: obj({ output: str() }), version: 1, initial: () => ({ output: "" }),
});
const ShellJob = defineJob("chat.shell", {
  version: 1,
  args: obj({ command: str(), author: Author }),
  result: obj({ exit: int(), output: str() }),
  state: ShellState,                          // optional: one document per run
  concurrency: 1,                             // optional: at most one active run per object
});

host.serve(ChatStore, ({ conversation }, self) => {          // local: no principals; views filter (below)
  const entries = self.document(ChatEntries);
  const shell = self.job(ShellJob, {
    run: async ({ command }, ctx) => {
      const out = new OutputBuffer({ maxLines: 2000, retain: "tail" });
      const progress = throttle(100, () => ctx.state.change((d) => { d.output = out.snapshot().text; }, ctx));
      try {
        const r = await runProcess(command, ctx.abortSignal, (chunk) => { out.push(chunk); progress.schedule(); });
        return { exit: r.code, output: out.snapshot().text };
      } finally {
        await progress.flush();                       // the last output reaches outcome.state, also after an abort
      }
    },
    finish: async (outcome, tx) => {
      const list = (await tx.draft(entries)).list;
      list.push(outcome.kind === "done"
        ? shellEntry(outcome.args, outcome.result)
        : shellEntry(outcome.args, { interrupted: outcome.error.kind, output: outcome.state.output }));
    },                                                      // the run's state document is retired in this commit
  });
  return {
    shells: shell.running,
    runShell: async ({ command, author, requestId }, ctx) =>
      ({ id: (await shell.start({ command, author }, ctx, { key: requestId })).id }),
    abortShell: async ({ id }) => shell.abort(id),
  };
});
```

- **Definition:** `defineJob(name, { version, args, result, state?, concurrency?, accepts?, persist? })`. `args` and
  `result` are schemas; `state` is a document definition (a singleton, one document per run); `persist` arrives with
  slice 6. `self.job(Job, { run, finish? })` is declared in an object's factory (not in a facet) and returns the job
  handle: `start(args, ctx, { key? })` (a `Run { id, outcome(ctx) }` after the commit), `tx.start(job, args, { key? })`
  inside `self.tx` (a `Run` handle at once, whose `outcome` rejects if the transaction is discarded), `outcome(id, ctx)`
  (unsettled runs only), `abort(id, ctx)` (`"marked" | "terminal"`, as Durable's `abortTask`: stored, resolves once `run` settled; slice 6b) and `running`.
- **1. Intent:** one transaction on the owner's line. Arguments are checked against `args` (closed schema, like
  method arguments). Dedupe first: a run with the same `key` that is not settled is returned as it is (the run whose
  `finish` this transaction is never counts, so `finish` can start the same job again with the same key). Then the
  `concurrency` check: at the limit `start` rejects with `unavailable/busy` (a queue is the owner's, built from a
  document and a routine). Otherwise a run record `{ id: uuidv7, version, args, key }` and its state document
  (`initial()`) are written in the commit, with whatever else the transaction writes (`tx.start`: a request entry and
  the run, both or neither). `run` starts after the commit.
- **2. Run:** `run(args, ctx)` may do anything, outside transactions. `ctx` is a `Ctx` (the object's principal for a
  remote type, the host's for a local one) plus `jobId` and `state`: `ctx.state.value` (synchronous) and
  `ctx.state.change(fn, ctx)` (a transaction on the owner's line on the run's document, without the run's abort signal).
  State changes are accepted until `run` settles, also after an abort (so output written while stopping still reaches `outcome.state`), and are
  refused (`released`) afterwards, never recreating a retired document. Each change is a commit and, while someone
  watches, a message: authors throttle frequent changes themselves (Chord does not coalesce them); awaiting or
  catching each change is the author's (an unhandled rejection is the author's bug). External writes carry keys made
  from `ctx.jobId`. A `run` that throws after its signal fired ends `aborted`, otherwise `threw` (reported as
  `job_failed`).
- **3. Finish:** when `run` settles, Chord records the outcome on the run (`phase: "finishing"`), then calls the
  current code's `finish(outcome, tx)` in a transaction (Durable's rule: only `await tx.*`). In the same commit Chord
  deletes the run record and its key (Q9: dedupe covers unsettled runs only) and retires the run's state document. A
  `finish` that throws changes nothing: it is retried with backoff (1 s doubling to 60 s), each failure reported
  (`job_finish_failed`); after five consecutive failures the run is `blocked { finish_failed }`, its outcome, state
  and key kept, retried on the next reload. `finish` is optional (then the commit only cleans up).

  ```ts
  type Outcome<Args, Result, State> = { readonly id: string; readonly args: Args; readonly state: State } & (
    | { readonly kind: "done"; readonly result: Result }
    | { readonly kind: "failed"; readonly error: JobError }
  );
  type JobError =
    | { readonly kind: "threw"; readonly error: ChordError | PluginError }   // run threw (reported)
    | { readonly kind: "aborted"; readonly reason: "abort" | "reload" | "restart" }
    | { readonly kind: "restart_limit"; readonly restarts: number };       // persisted runs (slice 6b)
    // abort(id); a native restart on reload, in-memory runs (slice 7b); "restart": a persisted run abandoned after a crash (slice 6b),
    // or a run cut off by its attempt's seal while the object continues (slice 6a)
  ```
- **Abort is a request:** `abort(id)` fires `run`'s `ctx.abortSignal`; `run` decides what it returns (a result that
  already arrived stays a success); a run ignoring the signal keeps its slot. Abort of a finishing run does nothing;
  abort of a blocked run drops it (no `finish`, its record, key and state document go, reported; owner, 2026-10-24).
- **Waiting:** `run.outcome(ctx)` resolves with the outcome once `finish` committed; the caller's abort ends only its
  wait. Across a link nobody waits on a long call: UIs watch state.
- **`running`:** a JSON watchable, one entry per unsettled run, tagged by phase:
  `{ id, version, key?, args, state, phase: "running" | "finishing" } | { id, version, phase: "blocked", reason }`. A
  blocked run carries no `args` or `state` (it may be of another version than the code); views filter it as they
  filter anything. Per-principal views derive what each principal may see (§6, the shared store): a reader without
  output, a guest only their own runs.
- **Concurrency and keep-alive:** `concurrency` counts runs that are running or finishing; blocked runs do not count.
  **Runs belong to the object** (owner, 2026-10-26): records, keys, the active count, `running`, run state documents
  and pending actions are the object's, across attempts and native restarts; an attempt has the implementation and
  its running invocations; a run's state changes and outcome are fenced by the run's own invocation; `finish` runs
  on the current live attempt. **Jobs keep their object alive** (D4): running and finishing runs are a count on the object, not references (they
  never appear in `host.references`); an object whose last reference goes stays while the count is above zero, and
  ends (after its type's `linger`) when it reaches zero, dropping blocked runs with a report. `host.activity.jobs`
  counts them.
- **Object end:** revocation (R11), `host.close` and a reload that removes the type end the object at once: runs get
  the abort signal, the drain is bounded by `closeTimeout`; an in-memory run's outcome and state go with the object
  (no `finish`). Jobs in `local` stores are never revoked (no principal): a store that runs work for a principal keeps
  the grant as data and reconciles with a routine (§25).
- **Versions (`accepts`, slice 7b §8):** a job is versioned like everything else; `accepts` maps an older version's args
  forwards and its result forwards (`{ 1: { args: (old) => current, result: (old) => current } }`; a producer's
  direction, unlike a contract's). Its records keep every run's version: a new attempt's `self.job(Def, impl)` at
  another version takes the records over (the same version with another fingerprint, over args, result and state, is
  refused at declaration, as documents). A reload restarts the job's object: a running in-memory run ends `aborted
  { reload }` at the old attempt's seal (a persisted one is stopped and resumed per `resume`, R3); `finish` runs on the
  new code with the outcome's args and result mapped forwards (once per run, never per publication); a run not invoked
  yet runs on the new code with its args mapped, and its state document migrates through its own `migrate`. Without an adapter, for a run of a newer version than the code (a rollback), or for a job the new
  code no longer declares, the run is `blocked { version }` (kept, not invoked) until a reload brings matching code;
  blocked runs (`finish_failed` ones too) are retried on every reload of their object's plugin; a persisted run of
  another version or fingerprint stays blocked with its record as stored until the reload that brings its version
  resumes it. A native restart aborts running in-memory runs (`aborted { reason: "reload" }`) and `finish` runs on the
  new code; persisted runs are stopped and resumed per their `resume` (6b R3, owner, 2026-10-29). A `finish` in flight
  across a reload completes on the code it started with; the next one runs on the new code. A version change aborts
  nothing and discards nothing.
- **Persistence (slice 6):** `persist: { resume: "rerun" | "abandon" }` keeps the run record and its state document
  in the owner's store (owner: a `local` object with empty params, P3). How a run resumes after a crash is required, no
  default: rerun (the current
  `run`, args mapped forwards, state migrated; only work since the last state change repeats, so it must be
  idempotent) or abandon (`finish` gets `failed { aborted, reason: "restart" }`); wording aligned with Durable
  (replay-safe, abandon on restart). A recorded outcome resumes only `finish`, never `run`; an abort request is
  persisted. A restart limit as Durable's (owner, 2026-10-27, slice 6b D6): at activation a run recorded `running` was
  cut off by a crash: `restarts + 1`, stored, then it resumes (rerun or abandon); a clean close writes its stopped runs
  back so the next activation counts nothing; a `ctx.state.change` (progress) resets the count; at five in a row the
  run ends with `failed { kind: "restart_limit", restarts }`, `finish` runs, `job_interrupted` is reported (no
  parking, as Durable since #11139). A persisted state document may defer storing a change
  (`ctx.state.change(fn, ctx, { persistence: { kind: "deferred", withinMs? } })`, Durable's shape, default 1,000 ms;
  stored before the outcome is recorded; slice 6b D8).
- **Chaining:** `finish` may `tx.start` the next job, atomically with the outcome (separate steps, branches).
- **Not in an admitted object** (slice 14): `self.job` is refused there. Work for a person lives in a `local`
  store, carries the person in its arguments, and asks the person's access again on every run.
- **Not jobs:** request/response work (a method), standing behaviour (a routine), input into running work (a flow,
  §20: the owner's document plus methods), multi-step durable work with sleeps, waits or ownership trees on a host
  with a harness (a Durable task). Jobs as objects (#9) are rejected: a third lifetime, two objects per run for two
  principals, a `finish` across owners.

---

## 16. The facet

```ts
import { defineFacet } from "@app/core";             // base code's defineFacet, bound to the app's P

export default defineFacet((host, self) => {         // `self` (contributions) arrives with slice 8
  self.contribute(Http, { routes: { "GET /notes/export": exportNotes } });
  host.serve(Notes, (params, principal, self) => …);
  host.serve(NoteStore, (params, self) => …);
});
```

- **Facets are typed by the app's principal (owner, 2026-10-21):** base code exports `defineFacet` already bound to its
  `P` (`export const defineFacet = bindFacet<P>()`, next to the principal union), and every facet (server, worker,
  web, TUI) imports it from there; `host.load` accepts only facets typed for the host's `P`, so a factory's `principal`
  reads what it was granted. Nothing is checked at runtime: the principal a factory receives is the one the link stamped.
- A plugin's per-host setup, **declarations only** (owner, 2026-10-26): `host.serve`, `self.contribute` (slice 8),
  `host.references`, `host.principalKey(principal, context)` (the host's key function, §4, for data kept per principal
  as remote objects are: valid for the host's life, in factories too; ERNDL-1320); no natives, no documents (C16
  accepted), no routines, no jobs. Everything a plugin does at runtime is done through objects: shared or persisted
  state and standing behaviour live in a `local` store object with empty params (host lifetime, its own failure domain;
  its dependents park while it is failed and go on when it recovers), as p2 does (its 63 facets take only `host`). A
  facet cannot fail after `load`.
- `host.serve(Type, factory, { linger?, accepts?, admit? })` (`admit`: §6, "Admission"): `linger` (milliseconds, 0
  by default; slice 3b) keeps a live object with
  params alive that long after its last reference, so a new reference within that time reuses it with its documents
  and dependencies; it never applies to objects that are not live.
- `host.serve` and contributions are valid only while the setup runs. The facet never `self.get`s a type it serves
  itself.
- Between plugins only: object types and registries. No natives across plugins except through registry entries.

---

## 17. Registries

```ts
export const Http = defineRegistry<HttpContribution, Router>("chord.http", { version: 2 });   // shared: identity only
host.serve(Http, {                                             // the defining plugin's facet: the one provider (slice 8 D1)
  compose: (table, { report }) => buildRouter(table, report),  // pure; always delivers a value; reports conflicts
  accepts: { 1: { contribution: (old: HttpContributionV1) => upgrade(old), value: (router) => routerV1(router) } },
});
self.contribute(Http, { routes: { … }, wraps: [ … ] });
const router = self.registry(Http);           // a declared dependency; read router.value at use (await host.registry(Http, ctx) outside objects)
host.usableRegistry(Http)?.value;             // outside objects, synchronously: the value if usable now, else undefined
```

- Each contributor (a facet or an object) contributes **at most one value per registry**; the table is an immutable,
  ordered list of `(contributor, value)`. Contributor order is sorted by plugin name (never load order): deterministic
  on every host and across reloads, and deliberately meaningless; meaningful order comes from the owner's composition
  (e.g. HTTP phases). A reload replaces a contribution as a
  whole.
- **`compose` is a runtime composition, not a staging check:** contributions can be dynamic (known only once a native
  is open, or changing at runtime; contributions may be readables), so no conflict check can be complete in staging.
  `compose(table, { report })` is pure and runs whenever the table changes (after a commit, when a contributor goes
  live or ends, when a dynamic contribution changes). It always delivers a value with its fallback built in (e.g. the
  first by plugin name wins) and reports conflicts through `report` (owner notices and telemetry events); readers get
  a plain value and never handle conflicts. If `compose` throws, the failure is reported and its
  watches get a `failed` call, while `.value` keeps the last good composition (slice 8), **but only while every
  contribution it was built from is still in the table and its provider still serves** (dependency model decision 5,
  slice 7a; decision "Registries drop what a reload retired"): when one leaves (its contributor ended, failed or
  restarted), the last good value is dropped and `.value` throws until `compose` succeeds, so it never hands out a
  native whose contributor ended; only before any good composition, or after such a drop, do readers get the error.
  Work that started earlier keeps the value it read (a pinned Durable phase keeps its old table). Helpers:
  `keyedEntries(table, entriesOf, report)` (a map, the first by plugin name wins, a duplicate reported),
  `orderedEntries(table, itemsOf, orderOf?)`; both keep each item's plugin (named so beside the contracts' `keyed`,
  slice 8 build).
- **What a registry derived from an input goes in the batch where the input leaves** (decision "Registries drop what a
  reload retired"), never at a later read, so a reload's retired code is kept by nothing nobody reads again. Each table
  built records its inputs: the provider it was built for, its entries' contributions, and the inputs of the tables its
  registry-value entries were read from (flattened, so one test answers at every depth). What is derived from a table
  keeps that table: the composition, the failure composed from it, an older reader's mapping and mapping failure, and
  another registry's entry made of the value. A contribution leaving, or a provider replaced or removed, retires
  everything derived from a table that used it, here and along the registries its values were contributed to (each
  walked once, so a ring ends), also what was derived before the latest composition left the input out. **A newly
  installed provider retires its predecessor's computed values at any version** (composition, mappings, adaptations):
  the new code's first failing `compose` or mapping has no fallback to retired code (its readers wait or fail as before
  a first composition); a staging that failed keeps the old provider, which still serves. Nothing composes eagerly: a
  registry that dropped something is left dirty and composes at its next read or delivery, and a dynamic write (a
  writable set) retires nothing. A table that did not use the input keeps its value and last good composition (a
  contribution left out of it leaving changes nothing). A stored failure is kept as its stack text (no live frames) and
  goes with its inputs; its report stays once per episode, and waiters are told it once more after an input left though
  it reads the same, so no wait keeps an error of retired code.
- **Who contributes (R21):** only facets and host-lifetime objects (`local`, empty params); their factory's `self` has `contribute`, a
  referenced object's `self` does not (a type error). Reading a registry's composed value stays open to every object.
- **A contribution is in the table exactly while its contributor is live:** a facet's while its plugin is loaded; an
  object's from `live` until it ends, fails or restarts.
- **The owner decides** conflicts, order and selection (which contributions apply where).
- **One authoritative declaration (Q8):** only the facet of the plugin that defines a registry declares it to the host
  (`compose`, version, `accepts`); other plugins' tokens only identify it by name and types (contribute and read,
  never bring their own `compose`). A reload of the defining plugin replaces the declaration atomically (`serve`
  replaces; a removed defining plugin's provider goes, its readers wait `not_served`), what the old provider computed
  goes (above), and the table recomposes. Without a declaration (the defining plugin is not loaded) the registry has
  no composed value: readers wait `failed { waiting }` (`unavailable/undeclared`), like a request for a type nobody
  serves, reported `unbound_long` after 5 s (§3); contributions wait in the table, and the registry is reported
  `registry_undeclared { registry, plugins }` at the publication (decision "Mistakes that wait are reported at once"
  (b)).
- **Versions (Q8, the owner-adapter pattern):** a contribution carries the registry version its plugin was built
  against; older ones are adapted with the defining facet's pure `accepts` when the table is built. A contribution
  without a matching version or adapter (older without adapter, or newer) is left out of the table and reported (an
  owner notice naming plugin, registry and versions); its plugin keeps working. Contributions are in-process values
  (often functions) and are not schema-checked.
- **Use sites guard contributions:** a contribution is untrusted code (third-party plugins are a goal of p3). Every
  use site catches synchronous throws and rejections when it calls an entry, reports naming the contributor (the
  composed table keeps each entry's plugin name), and continues with the other entries. Durable already does this for
  extensions (`extension_error`; a throwing tool becomes an error result); `compose` reports through `report`.
- **Slice 8's rules** (decisions "Slice 8 D1" to "Slice 8 S3", `slice-8.md`; S2's `broken` and S3's backoff superseded
  by slice 7a): the token is shared, the provider serves it (`host.serve(R, { compose, accepts })`); `self.registry(R)`
  in a factory is a declared dependency: the attempt parks until the registry has a usable value at its version
  (composed; mapped by `accepts[old].value` for an older reader), otherwise it shows `failed { waiting }` naming the
  registry (`not_served`: `unavailable/undeclared`; `version`: a reader newer than the provider or without a mapping,
  `contract_mismatch`; `compose`: a first `compose` or the mapping threw; `loading` before the publication), woken at
  every change of whether the value is usable; `host.registry` waits the same way up to its `readyTimeout`, and
  `host.usableRegistry` answers synchronously by the same predicate (the value while usable, else `undefined`);
  contributions never fail a registry (a failed one is left out and reported); a throwing `compose` keeps the last
  good composition while its provider serves (above); `retryOn` retries on value calls only; `host.root(fn, context,
  { principal? })` seals its context at settle, abort and `host.close`.
- **Registries may carry natives.** An entry lives exactly as long as its contributor; consumers look up at each use
  or follow the composed value and keep nothing from an entry beyond a use.
- **Contributions that change (owner, 2026-10-19; W4):** registries are host-local, so contributions are usually
  in-process values (functions, runtimes, handles). A contribution is fixed for its contributor's life (dynamic parts
  behind handles read at use; a change means a restart or reload), a `Watchable`, or a `NativeWatchable`; Chord follows
  the latter two through the internal flush: on every change it replaces that entry (a new immutable table) and runs
  `compose` again, in the owner's flush, never inside another owner's commit step. The composed value is itself a
  `NativeWatchable`; use sites watch it or read its current value. For in-process values that change,
  `self.writable(initial)` is a `NativeWatchable` with `set` (identity compared, never ops, never a state member). An
  event member is no followed contribution (it is no watchable): contributed, it is a plain value like any other
  in-process value:

  ```ts
  const ext = self.writable(mcpExtension([]));                  // e.g. MCP: tools known only at runtime
  self.contribute(HarnessExtensions, ext);
  self.on(mcp.tools, ({ value: tools }) => ext.set(mcpExtension(tools)));
  ```

  Tools, sections, hooks, wraps and tasks reach the harness as one Durable `Extension` per plugin contributed to
  p3's core registry; `compose` builds Durable's registry snapshot (Durable applies selection and wraps, and pins a
  snapshot per task phase). Skills and other lists work the same way.
- **A contribution may be another registry's value** (it is followed: its change recomposes). The entry made of it keeps
  the table that value was derived from; when an input of that table leaves (above), the entry goes, and with it what
  this registry built from it, along such edges as far as they reach; each registry is walked once, so a ring ends. A
  ring of registries reading each other is caught when one composes (audit A2): a registry read while it composes throws
  `invalid/cycle`, the contribution that read it is left out and reported `contribution_failed`, the rest of the
  registry works.
- **Removing a contribution:** there is no remove call (`contribute` is declarative, in the factory). An entry leaves
  the table when its contributor ends, or after a reload whose new code no longer contributes. A live contributor that
  has nothing to offer for now sets its readable to the registry's empty value (an extension without tools, empty
  routes); the table keeps exactly one entry per live contributor.
- Registries add behaviour (tools, routes, renderers, commands, input gates); they never replace an owner's checks.
  No lifecycle in entries: anything needing cleanup is a native of the contributing object.

---

## 18. Start data and platform bindings

There are no host values. Start data (session id, init, data directory) is a `local` object with empty params (host lifetime)
and constant state (`constant(value)`: a readable that never changes, R23), served by the base code's core facet from the start message:

```ts
export const SessionInfo = local("app.session-info", { version: 1, params: {}, members: { init: InitSchema } });

// base code (apps/<app>/src): the core facet, passed to load() like any facet
export const coreWorkerFacet = (init: Init) => defineFacet((host) => {   // base code's own bound defineFacet
  host.serve(SessionInfo, () => ({ init: constant(init) }));             // local, empty params: host lifetime
});

// any plugin
host.serve(NoteInbox, (_, self) => {
  const info = self.get(SessionInfo, {});
  const watcher = self.open(async (context) =>
    watchDir(join(info.init.value.dataDir, info.init.value.id, "inbox"), { signal: context.abortSignal }), (w) => w.close());
  return {};
});                                                   // NoteInbox: local, empty params → host lifetime
```

Plugins read start data through a reference, after activation (in openers, derives, routines and methods); nothing
reads it synchronously in a factory. Platform bindings the host owns (a Durable Object's `state` and `env`) are core
objects whose `self.open` returns the binding and whose `close` does nothing. A long-lived native from the host is a
host-lifetime object in a core facet (the Durable harness, section 24).

**Core vs. plugin is decided by where the code lives:** base code (`src/`, imported statically by the start code under a
fixed name such as `@app/core`, not switchable, a change restarts the host) or a plugin folder (found by listing, loaded
through loader D, named by its folder's path in its root, switchable, a change reloads it). Core is what the app always
needs and everything builds on (harness, catalog, access, session location); optional features are plugins (code mode is
a plugin). Both use exactly the same primitives.

---

## 19. Presence

```ts
const viewers = self.derive([host.references(Notes)], ([refs]) => refs.length);
```

`host.references(Type)` (slice 4b) is a JSON `Watchable` of the references to objects of a type on this host:
`{ params, principal?, incarnation }[]` (named `origin` until 2026-10-27). It is one rule (owner, 2026-10-24): the incarnation of the host that made
the reference as its caller sees it, so two tabs are two origins, and a guest's `ctx.get` shows the guest's tab. An
entry is added when a reference binds and removed when it ends, in that batch; a departure discovered while a batch
is sending lands in the next batch (so one commit stays one message per link). A hold shared by references of one host
(§7) is one entry, until that hold ends: a non-final release there removes nothing here; local, `self.get`,
private-retry, other-key and separate downstream holds are not deduplicated. The host keeps a type's list from its
first `host.references(Type)` on (one small object per asked type; entries come and go with references). **A link drop is a departure**
(accurate and simple); smoothing (a phone switching networks) is the UI's job, e.g. a debounced viewer count. Counts
per person or origin are derived by the app from the principals and origins. There is no consumer-side linger
(a closed tab closes its link); provider-side `linger` keeps a just-closed object warm and keeps the worker alive
(section 3). Replaces the presence, viewer and login-abandon leases. "Leaving" is never derived from an unmount
(section 21). A holder of an admitted object (slice 14) is listed from its first allow until a denial or its
end. Event subscriptions add no presence entries, counts or principals (nor to `host.activity`, nor
revocation): a reference is listed once, subscribed or not.

---

## 20. Input into running work

### Flows kept by their owner

```ts
start({ provider }, ctx)          → { id }                                  // uuidv7
LoginFlow {id}: state | { kind: "running"; step?: { id, … }; notices } | { kind: "done" | "failed" | "cancelled"; notices }
answer({ id, step, value }, ctx)  → ok | "step no longer active"
cancel({ id }, ctx)
```

The UI watches the state; a late or second answer to a step that is gone is refused; a promise-based callback (pi-ai's
`prompt`) stays inside the owner (its job keeps the resolver). Imperative consumers (tests, scripts, a CLI, an agent
tool) use a generic client helper over the same state, not a second protocol:

```ts
async function* steps(flow, ctx) {
  let last = 0;
  for (;;) {
    const s = await until(flow.state, (v) => v.kind !== "running" || (v.step && v.step.id > last), ctx);
    if (s.kind !== "running") return s.kind;
    last = s.step.id;
    yield s.step;
  }
}
for await (const step of steps(await ctx.get(LoginFlow, { id }), ctx))
  await login.answer({ id, step: step.id, value: answerFor(step) }, ctx);
```

A long-held server `step()` call is not used: a link drop fails it and the consumer cannot tell whether it missed a
step; state re-holds by itself and `last` keeps steps from being lost or repeated.

### The Questions service

Another pattern (`apps/p2/docs/questions.md`): a shared store with per-principal views (asker: `ask`; viewer: `open`,
`answer`), typed questions (`text`, `select`, `confirm`), policies over a live audience (`first`, `quorum`, `all`),
reattachment by `key`, deadlines, authorization per question, secrets redacted. Fits tool approval and a question the
agent asks everyone present. Its store must live in an object (it predates "natives only in objects").

> **Decision needed: where a flow lives.** Options: (a) a keyed document of its owner; (b) an object `LoginFlow {id}`
> living until done. (Jobs as objects were rejected, §15; a flow kept as its owner's document plus a job is the likely
> answer.)

---

## 21. Reload and rollout

### Per host

`host.reload(facets, context)` (slice 7b; decision "Slice 7b's open points, as recommended" (1)) takes the host's
**complete new plugin set** after `load`: a plugin in it and not loaded is added; one loaded with another facet value is
changed (Chord compares no code); one passed as the very same facet object is unchanged and untouched (owner,
2026-10-29: base code passes its core facet value every time); one loaded and not in it is removed. It resolves with a
report once the commit happened and every object took its fate (a restart reports what its successor's recorded
requests found at once, a retry its new attempt's first dependency check; it does not wait for objects to go live); a
plugin whose new code fails keeps its old code and is listed in the report's `failed` (per plugin, below).
Reloads run one after another per host; before `load` resolved it throws, and so does a plugin set with an invalid
name (before anything changes); after `close` it rejects `released/closed`;
`context` bounds it (decision 4: no install watchdog): its abort before the commit rejects `aborted` and changes
nothing, after the commit it only ends the wait: it rejects `aborted` with `details.committed`, a `CommittedReload`
`{ added, changed, removed, failed }` naming what the commit applied (the plugins component adopts it, so a later
reload never passes a committed plugin's old facet; owner, 2026-10-30).

```ts
type ReloadReport = {
  readonly plugins: { readonly added: readonly string[]; readonly changed: readonly string[]; readonly removed: readonly string[] };
  readonly failed: readonly { readonly plugin: string; readonly error: unknown }[];   // new code failed: old code kept, an added one left out
  readonly objects: readonly ({ readonly object: string } & (
    | { readonly kind: "restarted" } | { readonly kind: "ended" } | { readonly kind: "retried" }
    | { readonly kind: "parked"; readonly cause: FailureCause }))[];   // ended: its type removed, it ended before its fate started, or its fate's start threw (removed)
};
```

```
1. load      new bundles (the app's or loader's: a facet arrives evaluated); a plugin whose build or evaluation
             fails keeps its loaded facet (`reload(facets, context, { failed })`)
2. staging   every new setup into a staged table, and every affected object's new factory against a recording
             `self` (declarations only, nothing activated, bound or opened); a plugin whose new code throws keeps its
             old code, staging runs again without it, then the closure rule (below)
3. commit    one batch: the host switches to the new code atomically, a publication (7a)
4. after     each object takes its fate (below)
```

- **Per plugin, never all or nothing** (owner, 2026-10-30, decision "Per plugin at startup and reload"; supersedes 7b's
  rollback per host): a plugin whose new code fails at a reload (its build or evaluation, a setup's or factory's throw
  in staging, a declaration error, `checkAccepts`, a type or registry served twice, a remote type on a host without
  principal or address) keeps its old code (its loaded facet, unchanged) and is reported in the reload's report
  (`failed: [{ plugin, error }]`, the same list `load`'s report has; an added plugin that fails is left out); staging runs again without it, and every other plugin of the reload applies. **The
  closure rule:** a changed plugin whose recorded requests would not bind because the plugin they need was kept old (or
  is missing) is kept old too, so a consumer edited together with a broken provider keeps working on its old code. At
  startup the same holds: `load` leaves a failing plugin out and resolves with `{ failed: [{ plugin, error }] }`; its
  consumers wait `failed { waiting }`; `load` never closes the host for a plugin (base code decides whether its core
  failing is fatal). A loader that kept a plugin on its loaded facet because its new code failed before staging (its
  build, its evaluation) tells the host with `reload(facets, context, { failed })`: the host lists it and applies the
  closure rule to it as to a plugin whose staging failed. What no rule detects: a consumer relying on new behaviour of a kept provider whose contract did not
  change (as in a rollout across hosts). Runtime states (registry conflicts, failed opens, migrations) stay per object
  after the commit (`onError` as always).
- **Staging** runs every new setup (each plugin into its own table, merged; an unchanged or kept plugin's loaded
  entries are reused, its setup not run again) into a staged table beside the live one (types with their factory,
  `linger` and provider, `bindProvider(contract, options.accepts)`; registry providers; facet contributions by
  plugin), then, for
  every live, activating, parked or failed object of a changed or removed plugin whose type is still served, its new
  factory with the object's params (and principal) against a recording `self`: it records the documents, tables
  and jobs it declares with their versions, its contributions and requests, runs the checks an
  attempt makes without effects (declared twice; persisted data outside a stable identity; contributions outside a
  host-lifetime object; a document or job at an older version, or at its version with another schema), and hands out
  inert handles (`self.queries`, `self.liveQuery` and `self.count` among them: a recorded `exposes` makes or changes
  no column-set binding; a column set is checked when a read opens, not by the closure rule). A reference's handle
  knows its followed members (the list rule's), its ordered members (a list's) and the names its `queries` members
  declare (a reader's); a list, a live query or a count takes only such a named query or one of the object's own
  (`self.queries`), so one given anything else (the reference itself, a `queries` member without its name, a name
  not declared, a method, a state, keyed, ordered or followed member, a table) is refused in staging as an attempt
  refuses it, and `self.query` given a named query too. **An admitted type**
  (slice 14 §2.5): its new `admit` runs against a recording `self` of what an admission declares with; its new
  factory is rehearsed with the object's current admitted value only when that value was decided under an
  `admission` schema of the new one's fingerprint. Otherwise (another fingerprint; an object denied, parked or
  failed) the factory is not rehearsed, a limit accepted: its declaration errors (the refusal of `self.job` among
  them) appear at its activation, and its requests are outside the closure rule. Staging is
  synchronous, so no request or arriving hold meets it half done (audit A1: model §1's `installing` is cut).
- **The commit** (one batch): the served types become the staged ones (an unchanged plugin's entries stay as they
  are); a removed plugin's registry provider goes (its readers wait `not_served`), a reloaded one's replaces the old
  (`RegistryRecord.serve` replaces), the reloaded plugins' facet contributions are replaced by plugin (object
  contributions follow their objects), every registry a published plugin serves composes once (what a replaced or
  removed provider, and a leaving contribution, had derived is dropped in the batch, §17); a removed type's presence
  list goes.
  After the batch, each object takes its fate, host-lifetime objects of new types start (no barrier), and the
  publication wakes the requests indexed under the names the reload serves (taken out of the index per name,
  `UnboundIndex.take(names)`, then each woken by itself, its old wait off the clock first), refused holds of those names re-run their start. **A reload
  never rejects halfway after its commit:** every step after the batch is contained per item, as the fates are
  (below): the report of each undeclared registry, the start of each new host-lifetime object, the wake of each
  request. A throw that reaches one (a fault in Chord: the app code inside, a principal key or a bind, is behind
  Chord's own catch) goes to `onError` and the next item runs: `object_failed { broken }` for a new host-lifetime
  object, as for a contained fate, `reload_step_failed { step, name, error }` for the others. What it touched is left
  in a state the host goes on from: a new host-lifetime object made before the throw is removed (it may have no
  attempt), and since nothing requests a host-lifetime object, its contributions and routines stay absent until a
  request starts it afresh, the next reload starts it, or the process restarts; a request whose wake threw lets go of
  any object it took and ends with the error (out of the index, it would wait for no one; a hold sends `gone` once);
  a registry's missed report is only a missed diagnostic, and an ended request's wait leaves the clock, so it is never
  reported `unbound_long`. Any object whose first attempt throws leaves at once (the instance made, before the caller
  gets the fault; a throw in that removal is reported apart, never in place of it), so no object waits without an
  attempt, however it was first asked
  for (a restart's readiness binds a new host-lifetime object before its eager start). An `onError` may close the host
  meanwhile: the reload then starts no further object.
  **`load` is not contained:** a throw after its publication rejects `load` and leaves the host unloaded (`reload`
  refuses to run), a failed start: base code closes the host and the process starts again. Nothing goes on running
  half published, which is what the reload's containment exists for.
- **Fates** (staging plans them: an end for an object whose type is removed, a reload with its new factory's recorded
  requests for any other; whether that reload is a restart or a retry is decided when it starts, from where the object
  stands then; objects of plugins not in the reload are untouched; decision "Reload restarts every affected object;
  old work finishes on old code", which superseded the pure swap):

  | The object | Fate |
  | --- | --- |
  | its type is removed | **ended**: as an end (natives close `end`, callers of running calls rejected `released`, handlers drained, in-memory documents gone, persisted ones kept); its holders' requests are not ended: they wait unbound `not_served` (§7) |
  | failed, parked, activating or waiting for its backoff | **retried** on the new code (`ref.retry()`'s rule, whatever broke it); an activating attempt is sealed and its natives close `reload` |
  | live (natives or not) | **restarted** (below): its old attempt serves old work until that drained and its successor's requests are ready, bounded by the reload drain bound; then it is sealed (in-memory job runs end `aborted { reload }`, persisted ones are stopped and resumed, R3), natives close `reload`, and the successor runs its factory and activates (documents stay; eager table migrations run as at activation) |
  | a restart whose successor's recorded requests find a failure, or a retry whose new attempt waits for a dependency | **parked** (decision 4): reported with the cause; the successor activates once the dependency is there |
  | ended before its fate started (a fate before it moved it, below) | **ended**: nothing starts; the next object of its identity starts on the new code |

  A restarted object gets a new instance id (an old activation chain never matches it); a retried one keeps it as
  any retry does. An admitted object restarts as any (slice 14): its successor runs the new `admit` while the old
  attempt drains, then the new factory; a decision change during the drain seals the old attempt at once. A
  route's admission takes no fate. Cycles are checked again for the new attempts; `parked_long` is unchanged. Live queries are no
  natives (section 11): the successor's run at its activation.
- **Reads across a restart (slice 14 §3.2, §5):** a restarted provider of named queries does not restart its
  readers: when its old attempt ends (its admitted work settled, before the successor prepares the tables), the
  reads of its queries leave the store's index and the readers keep their last values; when the successor is live,
  each reader reads its query for the current arguments and gives one frame, or none when the rows are equal. While
  the successor creates or migrates a table, every read over it is held. A restarted owner of a table with `exposes` binds the set again once its tables are
  prepared: while it creates or migrates the table, other owners' reads over it are held, then compile again and
  run once; a column a read uses that is gone or retyped fails exactly that read (`invalid/args`), and a set exposed
  no more fails its reads `unavailable` until one serves it. A reader restarted in the same reload opens its reads
  when the table is ready, showing `loading` meanwhile. A list's end is its object's, by the list's name:
  the successor opens the rows through it, and an end of another order or other arguments starts it again.
- **Fates start in the plan's order**, removals first; the restarts' readiness and successors start once every fate
  started, so the requests they bind meet the new served types only. **Each fate is decided when it starts**:
  the fates before it may have moved its object since staging. An `end` fate that removes the source an
  admitted object's admission reads rebuilds that object (`activating`: retried) or, while it lingers, ends it
  (`ended`); an object that is live when its fate starts restarts, any other is retried. App code runs inside a
  fate's start too: a routine's abort listener when a restart stops the routines, an opener's when a retry seals the
  activating attempt, a holder's when it is told. When it ends the object (it released the last hold) or fails it,
  the fate is taken again from where the object stands, never over it: an ended object starts nothing, and its end
  closes what it had. Each teardown has one owner at each step (below), taken over by whatever moves the object;
  after every step that runs app code the fate checks the object still has the attempt it acted on before it
  replaces it or registers a teardown.
- **Who owns the old attempt across a fate** (the drain: waiting for its calls; the close: its seal and its natives'
  close; its references and the restart's readiness bindings: held for the successor, the *handover*):

  | Step (app code it runs) | Drain | Close | References, readiness | If the app code moves the object |
  | --- | --- | --- | --- | --- |
  | restart: its routines stop (their abort listeners) | the live object's | the live object's | the live object's | an end or failure owns all of it, as for any live object (its end's drain waits for the running calls, then closes the natives); the fate is taken again (ended: nothing; failed: retried) |
  | restart: drain begins (old work routes to it), successor installed, `#endOld` and the handover registered | `#endOld` (`drainCalls`, bounded by the reload drain bound; only then does its close skip the calls) | `#endOld` (seal, `close(reload)`) | the handover | none: no app code runs here |
  | restart: holders told (their callbacks) | `#endOld` | `#endOld` | the handover | an end seals the old attempt (callers rejected), releases the readiness (so `#endOld` goes on), closes the successor (never run), and marks the handover taken; nothing starts |
  | restart: readiness and successor start (after every fate) | `#endOld` | `#endOld` | the handover | |
  | retry: the activating attempt is sealed (its openers' abort listeners) | the attempt's end | the moved state's: an end's teardown, or a readmission's rebuild (`close(end)`) | likewise | the fate is taken again: an attempt the rebuild made runs on the new code and is the retry; nothing is registered twice |
  | retry: new attempt installed, close registered, holders told (their callbacks) | the close | the retry, at once (`close(reload)`, then detach): the identity's ending; an attempt in its own steps is waited for by the new one, a parked one (it opened nothing) is not | with the close for an attempt in its own steps; the handover for a parked one (after its close) | an end abandons the new attempt, which never runs; the retry's close stays |

  **The handover** is released once what it belongs to ended (the old attempt's end, the parked attempt at once) and the
  object's *current* attempt took its own requests (its factory's requests bound, or it was denied or failed, at its
  ready timeout too), or the object ended; not at its first dependency check, which an admission parked on a loading
  source settles before the factory bound anything. A successor replaced before it bound (a second reload while the
  first one's old attempt still drains) passes it on to the next, so a dependency held only by the old attempt never
  ends between them (F-a, M§3.9). An attempt abandoned before it ran settles its first check for whoever waits on it (a
  reload's report), but takes nothing. **No identity ending waits for a handover or a successor**: an attempt waits for
  its identity's endings before its factory, so an ending that needed an attempt to take its requests would wait for
  itself. A handover waits for the endings, never the other way round; the endings (`#endOld`, a replaced attempt's
  close, an end's or failure's teardown) wait only for the old attempt's own drain and natives, bounded (the reload
  drain bound, `closeTimeout`), and for its admitted store commits to settle, which no host timeout bounds but which
  wait for no successor or handover either.
- **One fate never stops another:** a throw that reaches a fate's start or a restart's successor start is a fault in
  Chord (no factory or setup runs there, and the app code that does is behind Chord's own catch), and the commit
  stands; a restart that began has closed its gate to new calls, so a throw that skipped the successors after it would
  hold their calls until the process restarts. Each step is contained: the throw is reported to `onError`
  (`object_failed`, `broken`) and the fate reported `ended`; a restarted or retried object is removed (its holders
  wait and bind the next object of its identity on the new code at the commit's wake), while an end fate's removal,
  the step that threw, is not run again; every other fate starts, every restart that began gets its successor. What
  the throw left half done on that object is not undone, and a throw in its removal is reported too: the guarantee is
  the other fates and their successors, not a clean failing object. A readiness released before it started (its
  object ended first) waits for nothing, so the old attempt's end goes on at once.
- **Old work** (decision "Reload restarts every affected object; old work finishes on old code", rule 2): the calls
  running on an object at the commit and every call they cause. On one host they are found through `ctx`: a method's
  `ctx` is a node of its call chain (the attempt it runs on, then the chain of the call that made it), so a call,
  `ctx.get` or root scope given the method's `ctx` (`withoutAbortSignal(ctx)` for a root) is old work while any
  attempt in its chain drains for a restart. An object old work creates runs its first activation as that work (its
  opener's calls, a root given its opener's context, bind the open old attempts as the work's own calls do); its later
  work is its own (section 6, "What an object keeps of its creator"). The host counts its draining attempts and the old
  calls it runs for other hosts, so outside reloads no chain is walked. Across hosts a consumer marks such a call `old` (§22); a
  provider honours the mark only from a trusted link and runs the call as old work, counted while it runs; a relay
  drops it from a link that is not trusted (a page cannot claim old work).
- **Old work runs on old attempts:** a call of old work on an object whose old attempt is open runs there, with its
  handles valid; a getter of old work binds that attempt for any version it serves. A getter for a version the new
  code dropped binds the open old attempt or fails at once (`contract_mismatch`, never a wait for a code update). An
  object that did not exist starts on the new code; its requests bind open old attempts as any request does (rule 5
  below). **New work** (anything else) waits at the gate and runs on the new code (bounded by `readyTimeout`,
  `unavailable/park_timeout`); a parked successor showing `failed { waiting }` rejects it with that cause. A call
  never gets `not_ready` there: a hold over a link stays bound while the old attempt is open, so its consumer sees
  `live` and sends; when the hold then leaves the old instance, it tells the consumer `loading` and keeps the calls
  still in flight: they go on waiting at the gate (§22, decision "Calls in flight survive a `loading` unbind").
- **The seal** (rule 3): the old attempt is sealed once its own calls and the old work routed to it drained (a call
  routed after the drain began joins it) and its **readiness** holds: the requests its successor's factory made in
  staging, bound once every fate started, are each live, ended, or failed for a reason other than another host's
  version skew (`contract_mismatch` or `unavailable/version` from a remote provider, kept on `waiting` causes along a
  chain; it heals when that host's reload lands). Registry requests are not waited for (the old attempt's
  contributions keep them). All of it is bounded by the **reload drain bound** `reloadDrainTimeout` (a host option,
  default 5 s, at most `closeTimeout`; the app kit passes `timeouts.reloadDrainTimeout` to the server and every
  worker): a method still running then is cut `released` and reported `drain_timeout`; long work belongs in jobs.
  Only after the seal does the successor's factory run, so no new declaration meets old work: old work writes the
  documents and tables at their old versions, and the successor migrates what it wrote. The readiness bindings and
  the old attempt's references are released only once the successor's own requests bound (a dependency held only by
  them never ends, M§3.9); presence lists (§19) never show readiness bindings (they are no consumers of their own).
  A failed request is shown by the successor while it lasts (new calls get the cause, consumers of the old attempt
  see the failure) and no longer once it recovered; from the old attempt's end on, the successor's own dependency
  checks decide what it shows. The version fences stay for calls cut by the seal (R15: a document or table whose version
  rose throws `released/version` there).
- **Consumers meanwhile** (rule 5): a same-host consumer whose version the open old attempt binds sees the object
  `live` and follows the old instance (its new code may read the provider's old state for up to the drain); a
  reference or hold of a version only the new code serves shows `loading` until the successor is live. At the seal
  the old attempt stops being the instance its holders bind (`loading`; a hold waiting for a window slot unbinds);
  once its admitted commits published it stops changing and the references take their last values from it. When the
  successor goes live they move to its members by name (one frame from the last value; a member the new binding
  lacks fails `invalid/member`; §7); internal derives are rebuilt; in-memory documents migrate through `migrate` when
  the new code declares a higher version; `self.writable` starts at its new initial value (decision 2); `retryOn`
  sources are re-declared.
- **Contributions:** an old attempt with natives withdraws its contributions at the seal (F-b); one without keeps
  them until its successor is live, which replaces them in one batch, or drops them when the successor fails or parks
  (F-c). **Routines** stop at the restart; their calls drain with the old attempt's; the successor's start when it
  goes live.
- **Events** (decision "Events: fire-and-forget members"): a restarting object's old attempt emits until its seal, and
  the holds bound to it get those events; its successor's events go to the holds that bound to the successor (from
  their binding's counter value: nothing is replayed). A re-exposing object follows its source's restart without
  restarting: its references move.
- **Against a running host data operation** (decision "Documents and table rows can belong to a host"; spec
  `host-keyed/spec.md` §5): a restarted object's successor (as every activation) runs its load phase (hydration,
  persisted loads, table preparation, live query loads) through the host data gate: while an import or delete is
  exclusive it waits, so it loads what the operation committed; an operation waits for the load phases under way. An
  owner a running import activated for its table history passes the gate before the import becomes exclusive.
- **Reload cycles** (rule 6): a wait of old work on an object whose activation waits, through its parked
  dependencies or the gates its opener waits at, on the old attempt that very work runs on fails at once with
  `unavailable/reload_cycle`, naming the chain (`app.f(fresh) → app.p`: old work creating an object whose new code
  needs the raised provider). Checked when the wait starts and whenever an attempt parks or an opener begins waiting
  at a gate. What leaves Chord (roots opened without the method's `ctx`, Durable tasks, an app's locks) and cycles
  across hosts end at the reload drain bound.
- **Natives are not kept across reloads by name:** natives have no line, transactions or schema, so old and new code
  would interleave unchecked. In practice a restart costs little (the Durable harness is base code, terminal PTYs live
  in their own process, model runtimes, sandboxes and the search index rebuild in milliseconds); reloading the plugin
  that owns SSH connections or the relay socket hurts.
- **UI on client hosts** (decision "Slice 11, P4", refined by "Tutorial gaps" (1)): a page or terminal applies a new
  plugin script with `host.reload`, as any host; the UI re-renders from its registries and keeps what lives outside
  the changed plugin. A component of a reloaded plugin is a new function, so React (or a terminal scope reopened by the
  app) mounts it anew and its own state (`useState`) starts over. What must survive a plugin update (a half-typed
  message, a scroll position) is **page state**: values the client host keeps by key (`usePageState(key, initial)` in
  `chord/react`, `scope.pageState(key, initial)` on a `TuiScope`, one store per host), any same-host value, never on
  the wire, untouched by reloads and gone with the page (a page reload, a terminal's new base bundle). Rejected: React
  Fast Refresh (a Babel or SWC transform in every web build, fragile when hooks change).
  **A retired generation's code is let go** (decision "Retired generations collected after a client reload"): one
  closure of a replaced plugin script keeps that script's whole module scope, so nothing the client keeps may hold one
  past the apply. The client takes the scripts its page started with out of the bootstrap once (`chordPage.queued`
  emptied, no copy kept in its options, loop or updates; a static client keeps none) and keeps a plugin's script only
  while it runs. Its host's **reload state** is page state (`reloadState(host)`, key `chord.reloads`: `{ revision,
  applying }`): the revision moves when the client starts applying a set and again once the reload settled, `applying`
  in between; apps read and follow it (`read`, `subscribe`; an app's held references, p4's, drain at each move); only
  the client moves it (`applying(host, apply)` from `chord/surfaces`, also for tests that reload a page host themselves).
  React keeps a component's previous render (its alternate fiber: hook state, effects, the children it removed) until
  the component rendered twice more, so a reader holding a replaced registry value or language keeps the old code: each
  Chord reader (`useWatch`, `useRegistry`, `useMessages`, `usePageState`; an app's own through `useSettled(value)`,
  given the stable snapshot, never a wrapper made per render) that commits a new value (by `Object.is`, as React
  compares snapshots) while an apply is under way, or first after one ended, renders itself twice more, each time in a
  commit of its own, driven by its own passive effect (no timers, nothing global; a render that never committed and
  StrictMode's second run change nothing; a reader moved to another host starts over). A value change outside applies
  costs nothing more. `t` and `t.render` read the host's language at each call (`t.reading`), so a translator kept past
  a change (a mount's callback) keeps no `Language`. **Not covered:** a reader's change after the apply ended that a
  restarted object's successor brings (its contributions replace the old attempt's once it is live) settles only when it
  is that reader's first change since the apply; after an unrelated change of the same reader, the previous value stays
  in its alternate until it renders twice more. Its sibling: UI the old attempt still contributes after the reload
  resolved (until its successor is live) is drawn from the retired generation and can take references then, after the
  apply's last move; an app's linger keeps those as long as it keeps any released reference (p4's held store: at most 30
  s), then lets go: bounded, no growth. A memoized subtree is the app's: what it renders of another plugin is resolved
  by id inside a component that reads it, not kept in props; a component under React's `<Activity mode="hidden">` runs
  no effects, so it settles when shown.
- **No factory trial, no migrate dry run, no consumer contract check during staging:** staging records declarations;
  incompatible consumers wait at bind (`failed { waiting }`, `contract_mismatch`); a reference joining a held remote
  object (§7) is not checked against the provider's new contract while the old attempt still serves its hold. The
  one exception is the closure
  rule above: when a plugin of the reload failed, a changed plugin's recorded requests are checked as a bind would
  check them, to keep it old.
- **Start barrier** (host start and first load; dependency model §6, decision (a), slice 7a): `load` runs the facets'
  setups (the core facet with its start data among them) and **publishes** them in one batch (types served,
  registries served and composed once, contributions in their tables); requests that waited for the publication are
  placed after that batch (holds and `host.hold` wait for the publication only, never for the barrier: two hosts
  whose objects need each other's types start without a deadlock). Then it activates the host-lifetime objects and
  resolves when each has its **first outcome**: live, failed by its own cause, or parked with no blocker that is a
  local object still without its first outcome (`local`: executing on this host, a keyed pin still loading here
  included; a wait on another host or on a failed dependency ends the first pass), or ended (`host.close` settles a
  waiting `load`). One first-outcome signal per object, separate from the readiness dependents wait for, counted once,
  never reopened by retries. So `CodeMode → Harness` waits for the harness's outcome. **What it promises:** every
  host-lifetime object here had its first try, and the contributions of those that went live are in their tables;
  **not** every tool that will arrive (a parked or slow contributor, tools found in `onLive`, MCP): what a first turn
  needs is p3's explicit admission check. Base code calls `harness.resume()` after `load` (the harness is an ordinary
  host-lifetime object that opened Durable paused during the barrier; owner, 2026-10-21, refines R17). Nothing waits
  for specific contributions: what is missing shows where it is used (section 24). Failed plugins are reported with
  their error. Reloads need no barrier.

### Rollout across hosts

- **The rollout is the app's** (decision "Slice 7b's open points" (3)): it calls `host.reload` on each host in order,
  server, then workers, then clients; Chord guarantees per host (staging, commit, a failing plugin kept on its old
  code). The plugins component's `rollout` (slice 7c) runs such steps. An install never waits for activations (a reverse-order rollout would
  deadlock).
- **Each host knows only its own install** (model §5): until its reload commits (while the app bundles, before
  `host.reload`), a hold that does not fit its running code is answered `failed { waiting, version }` and the commit
  wakes it (a blip of at most one install; staging itself is synchronous, audit A1). What a consumer on
  another host sees follows §7: kept and freshly bound while its version is accepted; `failed
  { waiting }` (`version`, `not_served`) otherwise, bound again by the install that serves it; a consumer whose own
  code moves to a new version releases its old request and makes a new one.
- **A contract change between hosts in one rollout leaves a gap** (decision "The rollout order stays; no `loading`
  grace"): a consumer on an earlier step whose provider on a later step moves to a new version waits for the
  provider's step (server first: server consumers of worker types). A restarting consumer's readiness waits out the
  other host's version refusal, so its old attempt keeps serving meanwhile, up to the reload drain bound; past it, or
  for a consumer created meanwhile, the reference waits `failed { waiting }` with its last values. `accepts` cannot
  close the gap within one rollout (the old provider never serves the new version). The recipe: two applies, the
  provider first (serving the new version and accepting the old one), then its consumers. Admission sources
  `accept` their previous version (§6): a refused version is a failed source, which seals its readers.
- **The app's loader keeps its own duties:** the desired code set, a digest over the facet bundles' content hashes (an
  unchanged server restart reinstalls nothing), serialized installs, a host that starts or reconnects installing the
  current set before anything is routed to it, a rejected own install failing its own requests with the reason.

### What a user sees during a reload (owner, 2026-11-04)

The contract between reload and the people using an app: each row is checked end to end through a real page and a
worker (the reload suite), not only by unit tests. "The page" is any client over a link (a browser page, a terminal);
"a call" is a method call from it.

| Change rolled out | What stays on screen | Calls | State |
| --- | --- | --- | --- |
| a plugin whose new build, evaluation or staging fails | everything; the plugin keeps its old code, the error is reported to the app (a page's own evaluation failure is reported in that page) | unaffected | unaffected |
| pure code (no natives) on the server or a worker (a restart) | `live` with the last values (and what the old code still commits) while the old code drains, up to `reloadDrainTimeout`; then `loading` briefly; then a fresh snapshot from the new code | running calls, and the calls they cause on any host, finish on the old code (up to `reloadDrainTimeout`, then `released`); calls arriving meanwhile wait (the provider host's `readyTimeout`) and run on the new code; never `not_ready` | documents and tables unchanged; `self.writable` values start over; in-memory job runs end `aborted { reload }`, their `finish` on the new code |
| code holding natives (a restart) | as pure code; the old code's natives close (`reload`) at the seal, the new code's open before the fresh snapshot | as pure code | as pure code; natives reopened |
| a contract change the new code still `accepts` | the old page keeps working through the mapping | answered through the mapping | unchanged |
| code that serves an admission source (slice 14) | nothing while the source only reloads (the last decision is kept); a successor that fails or parks, or a contract the readers' version does not fit, seals the objects that read it until it heals | rejected `unavailable` on a seal, except a call that committed (§6, "A call that committed answers") | unchanged |
| a contract change not accepted, or a type removed | the reference waits with its last values (`failed { waiting }`) until the page's code updates or the type returns | calls fail at once with the cause (`contract_mismatch`, `unavailable` not served; §7) | unchanged |
| a web or terminal plugin | the other plugins untouched, scroll kept; the reloaded plugin's components remount; a page fetches the plugin's new stylesheet inactive before the reload (beside its old one, at most 10 s), applies it with the new code and retires the old one a frame after the reload (a plugin whose new script failed keeps its old stylesheet with its old code, the new one never applied); a remounted reference is live at once if it joins an already live eligible remote object (§7), otherwise it sees that object's loading or failure, or makes a fresh hold; limitation: UI an object contributes stays until its successor is live and can show unstyled during that restart | the reloaded plugin's calls as above | component state starts over; `usePageState`/`scope.pageState` survive |
| base code (the app's client and worker entries, Chord, React) | applied by restarting the server: an apply answers "restart needed" with the changed files (the kit's `applyChanges`, `restartNeeded`) and rebuilds nothing (the kit builds the base bundles and each worker kind's worker base right after the server listens; no reload applies them, and a worker forked meanwhile runs the server's boot code); the page reconnects to a new base and reloads (the terminal restarts its sandbox): the only case losing what is on screen | calls in flight end with the link | page state lost; in-memory server and worker state lost; stores unchanged |

Order: the server, then every running worker by the same rules, then the clients' scripts.

### Loading plugins and the reload loop (slice 7c)

- **No dev/prod split** (owner, 2026-10-30): a Chord app is self-modifying (the owner or an agent edits a plugin while
  it runs), so finding, building, loading, watching and rolling out plugins is core machinery: one component,
  `chord/plugins` (`src/node/plugins/`, Node-side; the kernel stays portable and takes facets however they
  were made: static imports in tests and Durable Objects work the same). Reloads stay explicit: the watcher marks,
  never applies.
- **A plugin** is a folder of a repository in one of the app's roots, with one file per facet kind the app names
  (decision "A plugin is a folder of a repository"). A root whose own `package.json` has `chord.plugins` is one
  repository; else every folder at its top is one (a top folder `@scope` holds repositories, as `node_modules` does); a
  root whose own `package.json` can't be read is reported, none of its folders taken under another rule. A repository is
  the folders its `chord.plugins` lists (a glob following links inside it), or, without the list, one plugin whose facet
  files are at its top or in `src/`; no `package.json` per plugin. Chord names a plugin by its folder's path inside its
  root (`notes`, `acme-suite/polls`): builds, marks, reload reports and installs know it by that; found by directory
  listing (no source parsing; the first root wins a path, of roots in one stack the more specific one: "Discovery"
  below). How plugins name what they declare is the app's (p4:
  `plugin("<name>")`); dependencies between plugins resolve by contract name at runtime. A plugin carries the contracts
  it was written against (decision "Contracts come from where the plugin's code came from"): plugins of one root import
  each other's files by relative path (copied into the importer's script); others take contracts as an npm dependency at
  a fixed version (built in slice 12, which removed slice 10's imports by plugin name).
- **Selecting plugin folders:** `{ path, only: ["notes", "suite/polls"] }` discovers just those folders, by exact plugin
  name in that root. Without `only` discovery takes everything as above; `only: []` takes nothing. A name that isn't a
  plugin folder (a single-file plugin too) is a discovery problem. Other folders give neither a plugin nor a problem,
  even in a required root. The roots' merge rules apply among the selected plugins (the first root, or the more specific
  root of a stack); a folder left out holds no name and claims none in its stack (a broken repository's claim covers
  only the selected names in it; a repository visited for a selected name is checked as a whole: an invalid or empty
  listing, or no plugin, is its problem and claims those names). A root that is one repository is visited only for a
  selection with names: with `only: []` its listing isn't read, so even a broken one reports nothing; a selection
  visiting a broken one reports the root's problem, which claims the selected names and is fatal only in a required
  root. Selection changes neither the root nor what its plugins may import. The watcher still scans the tree, but
  entries in folders `only` leaves out don't raise `set` or mark a plugin just for being there. A file copied from one
  by a running facet (by relative path or through the app's API) still counts: an edit of it or a change to its
  directory's listing dirties its readers.
- **Loader D:** one esbuild script per facet (its own files, copied files of other plugins, its npm `dependencies`
  inlined; host packages, `chord.external` packages and Node builtins external, passed in at evaluation; where the
  app gives its host packages' names (`hostExports`, read where its hosts load them), an ES import of a host package
  that is an ES module goes through a stub re-exporting them, so an import of a name it lacks fails the build, naming
  the file and the name: decision "A plugin's import of a name its host package lacks fails the build"); each facet
  kind is defined once, `kinds: { <kind>: { platform: "node" | "browser", hostPackages } }` (slice 11); evaluated with
  `vm.Script` under a stable filename per (plugin, kind, digest); no module map: old generations are reclaimed by the GC
  once nothing holds a closure of theirs (a page's: "UI on client hosts", §21); V8's compilation cache turned off when
  the component is created; with the app's code cache (`codeCache`, a `CodeCache` over a directory), a facet compiles
  from its compiled code kept there by the plugin, the kind and the digest (decision "A facet's compiled code kept on
  disk"). `pluginFile(path)` resolves a file of the calling facet's own plugin, so a facet is bound to
  its plugin's directory: the runtime that loads shipped scripts on a host (`createPluginRuntime`, a worker's) keeps a
  loaded facet at a reload only when the plugin's script has the same digest and comes from the same directory
  (`plugin.dir`; decision "A facet is bound to its plugin's directory"): the same script shipped from another root (the
  root that won the plugin's path lost its copy) is evaluated again, a changed plugin, so `pluginFile` names the new
  directory. The content digest stays the script's own (no checkout path in it). The runtime reports what the host runs,
  `runs(host)`: each loaded plugin's script digest and directory as of its last settled load or reload, never a reload
  still pending (§23, decision "A worker says what it runs"). A plugin's dependencies are those of the nearest
  `package.json` at or above its facet files inside its repository, installed once at its install top
  (`installDependencies`, as coding-agent does: `--omit=dev --legacy-peer-deps --ignore-scripts`; the install top is the
  workspace top listing that `package.json`, matched as npm matches `workspaces`, else its own folder), so plugins
  sharing a `package.json` share one install. What is installed for a plugin is its package's hash (its bytes, with its
  install top's when that is another file): every discovery compares it, so other bytes (a first `package.json` too) ask
  for an install without an event, and an install counts the bytes its own discovery read, a later edit asking again; an
  install rebuilds every facet whose build bundled a package from that top. `acceptInstall(accept)` credits the same way without
  npm: an app accepts installs someone else ran (an author's own `npm install` in their folder, which nothing under
  `node_modules` being watched can show). One discovery; `accept(top, sharers)` judges each install top a plugin of it
  (chosen or excluded) asks an install for by the bytes it read, with every plugin sharing that top as it read them (an
  app's evidence: npm's lockfile matching them); an accepted top is credited, then one
  verify, and the next apply rebuilds from `node_modules` as it is. One discovery for all tops: a judgement and its
  credit see the same bytes, and an edit made after it is never credited by a later sharer. A `chord.external`
  package a facet loaded stays in Node's module cache until a new process (the app's judge decides whether that needs
  a restart). The caller's abort or the close ends it at once, a judge running too: no judge starts after it, the tops
  credited before it stay credited. esbuild is an optional peer dependency.
  A new repository comes from git (a shallow fetch of a ref) or npm (the packed package, its scripts not run,
  extracted): `installPlugin` stages it in a hidden folder of the root, checks it as discovery sees it, renames it into
  place and installs its dependencies; `fetchPlugin(source, dir, ctx, { npmCommand, maxUnpackedBytes })` is its fetch
  alone, for an app that checks a repository before anything reads it (an inert preview): it writes the repository into
  `dir` (made: an existing one is refused) and nothing else (no discovery, no naming, no dependencies), refusing an npm
  package whose archive holds more than the bound decompressed (its entries with their tar headers, counted from the
  gzip stream: the most extracting it can write, whatever the headers claim) before extracting it, rejecting with
  `FetchRefused` (`reason: "unpacked_too_large"`, `max`): a refusal the app tells in its own words, apart from a
  command that failed. Every command of an
  install (git, npm, tar) runs in a process group of its own (`command.ts`; a process tree through `taskkill` on
  Windows), killed with whatever it started and awaited, its killer too, when the context aborts (rejecting with its
  reason), its output bounded to its last 64 KiB in a failure's message.
- **The reload loop:** the marks say what an apply would change, computed by comparing disk with what runs (decision
  "One file watcher: changed is what differs from what runs"), never latched from file events: a read (Windows reports
  one as an event), a `touch`, a `chmod`, a checkout or a save of the same bytes mark nothing, and a change and its
  revert leave no mark. One file watcher (`src/node/files/`; apps make their own from `@earendil-works/chord/files`)
  keeps what is on disk under the roots (but the installed ones), the base directories, the plugin repositories linked
  from outside the roots and the directories of the files what runs read: every entry's kind and stamp (device, inode,
  size, modification time), each link's target, each directory's names, and the hash of each file someone compares. An
  `fs.watch` event, of any kind and with any name
  or none (an overflow), only asks it to look again: a debounced rescan of the tree or directory it concerns, which
  lists and stats and reads a compared file only when its stamp changed or while it is racy (modified within 5 s of the
  moment its hash was taken: a quick rewrite of the same size can keep the stamp). Windows and macOS watch a tree with
  one recursive watch (on Windows a watch on a directory keeps its ancestors from being renamed: one at the tree's top
  leaves plugin folders renamable); Linux and Android one watch per directory, made right before a scan lists it (Node's
  recursive watch there walks `node_modules`); every target's ancestors are watched alone, so a target removed or made
  again is seen. Every watch a target's first scan needs is made before that scan lists what it serves (its ancestors
  and a recursive watch first, each directory before its listing elsewhere): a change before the watch is in the
  listing, one after it is an event, so a server's start scans each tree once (a watch made later, after an event or a
  replaced directory, still asks for a rescan of what it serves). A rescan asked for some paths scans those paths, not
  the trees covering them: a build's view its folder's subtree, the entries of the directories its copied files lie in
  and its links; a reread and a newly wanted file their own entries (decision "One scan for a server's start"). Nothing
  under `node_modules` or `.git` is watched, listed or read; a dependency changes by an install; neither name is in any
  listing. Nor is a discovered directory plugin's `test/` folder watched once discovery found the plugin (no build reads
  a plugin's tests): it stays its parent's entry, but no tree lists it and an event beneath it concerns no tree; a build
  that reads from one has it watched from then on and is made again with it listed. A rescan's part keeps its
  directory's listing true to what it found (a new directory on its way is scanned whole), so names never disagree with
  entries. A root is installed only when the app marks it (`{ path, installed: true }`: shipped with the app, changed
  only by an upgrade, which restarts); Chord infers nothing from a path, and every other root is source. An installed
  root's plugins, and a plugin it links, are discovered once and built, never watched or compared.
  - **What runs** of a facet is its running record: the kind's first set (made at first use: what a host loads), then
    what a rollout shipped to every host of every step (`rollout`): the files its build read with the hash of the bytes
    it read (its own and copied ones), the targets of the links its imports and its facet file went through (every link
    of a chain, a directory's too, as the system follows them, from the path esbuild selected: its resolution keeps
    links, and each file is handed back to it by its real path, so modules are what they would be without links kept),
    the names of each directory outside its plugin's folder one of its files lies in (and of that directory's parent for
    an `index.*` file: `shared/foo.ts` beside `shared/foo/index.ts` changes what `../shared/foo` resolves to), and its
    plugin folder's files but its `test/` folder's (never part of a folder view; a build that read from it lists that
    folder and every directory beneath it instead), those three as the file watcher's layout showed them when the build
    started and still shows after a rescan of them at its end (its view). A part the start did not show (a directory not
    listed yet, a link not read yet) or that changed while the build ran counts as differing, also one that came back (a
    link switched and restored: the layout keeps each names set and each link target as one object until it changes, so
    the start and the end compare by identity): at most one extra rebuild, never a resolution blessed that the build did
    not make (a `foo.ts` removed while esbuild took `foo/index.ts`, back before the rollout). A directory of its view the
    start did not list but the end does (a copied file's, in an installed root's plugin or outside the roots: watched
    only since another facet that copied from it runs) is no change anyone made: the build is made again at once, its
    start listing it, so nothing is left to apply. The limit: a change undone
    again between two scans, seen by esbuild alone, is not seen. Nothing in `node_modules` or `.git` is part of a view
    (never watched: a plugin linked into `node_modules` is never compared). Plugin folders never nest (discovery refuses
    overlapping plugins), so a folder's files are its plugin's alone.
  - **A plugin is dirty** while a facet's record differs from disk (a file's bytes, gone, a link's target, a listing, a
    file added or removed anywhere in its folder, assets too), was built as another plugin record (`samePlugin`: its
    files moved, another root wins it), or is missing once its kind's first set exists (a plugin discovered since, a
    failed first build; before a kind's first set nothing of it runs, so nothing is dirty); while it still runs though
    discovery no longer has it, in a kind's current set or by a running record (a removal to deliver: every build names
    it removed and every rollout ships the removal again until one delivers it to every host of its kinds, a host
    failing a step's reload delivering nothing of that step's kinds, and its records go only then); or while it holds a
    latched mark, something disk cannot show: a failed build (until a successful build of it runs everywhere, its first
    build too), a facet a newer build superseded at a rollout, a copy of a file of a plugin directory discovery no
    longer has (a removed plugin's readers, marked at the discovery that finds the directory gone, a build's or an
    install's, or when a build that copied it before the directory went starts running after, and built by every build
    though unnamed until their mark clears), an install of its dependencies (its plugins, every running facet that
    bundled a package from that top, and a build started before the install that runs after it). A latched mark clears
    once every facet of its plugin that runs, of each kind whose set exists, comes from a build started after the mark
    (one counter, for latched marks only: a mark set while a build ran survives that build's rollout, and one kind's
    first set never clears a mark another kind's facet still needs). A plugin whose newer build was shipped but is not
    known to run everywhere is dirty (a facet that never ran everywhere too, when a host took it: its plugin may run
    there, so its removal is pending until delivered; one no host took runs nowhere) and stays so until a rollout ships
    a known build of it everywhere: failed on a host, a built kind no step shipped, a rollout that stopped after a step
    shipped it, a copy of a build rolled out (no build the watcher knows), a host reloaded alone (`reload`). Edits
    during a build need no rule: an edit of a file the build read after it read it differs from the record the build's
    rollout brings, a revert to what the build read matches it.
  - **Installs** are computed too: a plugin asks for one while the bytes of its `package.json` (with its install top's
    when that is another file) are not the ones installed (as first found, or as its last install read them); a revert
    clears. What is installed is kept per physical plugin (its name and directory): a plugin found at another directory
    under its name (a link flipped to a fresh copy, another root's copy winning the name) is a new copy, its package
    installed as found (none, when it has none); a first `package.json` added in place asks for an install; an install
    that ends credits a plugin only while it is still at the directory it ran in. The bytes are the last discovery's
    (read through links as discovery reads them, every file on the way watched) until a scan asked for at that discovery
    has read them whatever their stamps (one it could not reach or read keeps them until the next discovery); links are
    followed component by component, a linked directory's too. An install counts what its discovery read as installed at
    once, whatever its caller does next, then verifies: an edit made while it ran asks again; it dirties the plugins
    installing at its top then (not a copy that won the name meanwhile) and those whose running code bundled from it.
    `acceptInstall` (installs the app accepts, made outside Chord) counts the bytes its one discovery read and dirties
    the same way.
    **`set`** (discover again) is latched: raised when an entry comes or goes where discovery looks (outside every
    plugin: anything under a root or a repository linked into one from outside it, limited with `only` to the selected
    folders and the entries and manifests on the way to them; a plugin's folder or its `src/`, a facet file at its top
    or in its `src/`, a single-file plugin's file) or a `package.json` a plugin installs from, or its repository's,
    holds other bytes through its links (each of a group edited together; an edit of the file it links to, or a link
    switched to other bytes); cleared by a discovery that read every root and started after it. An install top no
    discovered plugin has any more is forgotten (a build started before its last install counts as stale when it runs).
  - **`base`** names changes of base code (the app restarts its hosts), the files, in order (empty when none), that
    differ from the bytes a running base artifact read (each base bundle hashes what its loader hands esbuild; the
    server's own code is recorded after the start by bundling its entry, nothing written or run), are gone, or are
    source files new in a base directory (ones the start's inventory lacks, whatever a base bundle's record names),
    each named once. It is one array, kept until a file enters or leaves it: a change of plugin marks only publishes
    marks with the same `base`, and a change that leaves the marks as they were publishes nothing. The identity holds
    on the watcher's host; a follower over a link gets a new array with every frame. Following the marks reads nothing.
    A file a base read and a plugin uses marks both (an API re-exporting plugin files). One exception, latched: a file
    of the server's own code whose timestamps show an edit after the process started is recorded as differing whatever
    its bytes, since Node may have loaded other bytes than the scan read; `base` names it until the next restart, even
    when its bytes are restored (the exact rule: `src/node/app/README.md`, "Plugins").
  - **Every save before an apply counts:** an apply (`Plugins.apply`) first verifies: every target is scanned and every
    file a record names (running facets, base records, packages) is read and hashed whatever its stamp (in 64 KiB
    steps, so the event loop turns between steps of a large file), so a save whose event is not delivered yet, or was
    lost, or one that kept the file's stamp counts. An apply is rare and is the one moment a miss would ship stale code;
    between applies the scans trust a stamp unless it is racy. `changedBase(context)` verifies the same way and names
    the files: what an app answers as "restart needed" (decision "A base change answers restart needed": no base is
    rebuilt or restarted live, any base change is applied by a restart), the same array the marks' `base` holds; an
    apply answers them too (`restartNeeded`, after its own verify). Reads go through one limiter per watcher, at most 8
    open at once (reads run on libuv's threadpool, 4 threads by default: more in flight adds no throughput while each
    holds a descriptor; every path is still read, 8 at a time), each opened without blocking and checked to be a
    regular file on its descriptor (a pipe put where a file was differs). A call that finds no descriptor (the process
    is out of them elsewhere) is no answer: what was seen there stays, the next scan looks again, and every such path
    of a scan is reported in one report (`PluginsError` `compare_failed`). Closed while a scan runs, a verify or
    `changedBase` rejects with the close's reason; called once closed, `changedBase` answers what the watcher knew at
    its close, reading nothing. An apply closed before its rollout runs no step; a build or a discovery ending after the
    close leaves nothing. A watcher that cannot watch (the system's limit) reports `watch_failed` once; its watches
    stop, its scans at a verify still see every save.
  - **Discovery** is not watched for what it reads: every build (an apply's, a reload's) runs discovery again in full
    over the roots but the installed ones (each listed once, its first complete listing kept), after the roots' first
    scans, and takes its result: whatever discovery would find, a build finds, for any layout. A plugin that builds
    otherwise now is built again with its new record: its files moved, or another root wins it with the same files (its
    import rules are that root's), or its requiredness changed (the app's choice, else its root's); a directory plugin
    whose `package.json` has other bytes asks for an install (every plugin using that `package.json`), and one that
    became a single-file plugin loses its install mark (it has no manifest to install from). **Roots in a stack** (`{
    path, stack }`, ERNDL-1839: a Pi's own plugin root over the family's shared one, as skills and prompts take the most
    specific copy): of the roots of one stack the earlier is more specific, and a plugin whose name an earlier root of
    its stack holds, or claims with a broken folder, is shadowed: listed apart (`shadowed`, with the path of what holds
    the name), no problem, never built. A repository folder that is no plugin (an invalid `package.json` or
    `chord.plugins`, no facet file) claims its name and every name below it (`suite` covers `suite/polls`, `@acme/polls`
    never `@acme/polls2`); a listed folder or a single-file group that is no plugin claims exactly its name; a root's
    claims count for the later roots of its stack only, the earliest claim covering a name naming what shadows it. So a
    broken more specific copy keeps the name: nothing loads under it at discovery and its problem shows (unlike a build
    that fails at a reload, which keeps the plugin's loaded facet: old code kept, not discovery taking the other copy
    again). Between roots of different stacks or of none a taken name stays a problem; an overlap is a problem before
    any shadowing, so one physical path has one owner (a single file reached through a root and a link to it too). A
    shadowed plugin still owns its paths: an edit inside it asks for nothing, a facet file coming or going raises `set`,
    a copy of one of its files stays its root's. A problem names the root whose listing reported it and, in a root of
    repositories, the top-level `entry` it came from (a repository folder or a link, `acme-polls`; a merge's problem its
    losing plugin's), so an app attributes a problem by listing, never by real path. A record that changed under a name
    (another copy wins it, or it moved) drops the name's builds at that discovery, those under way too, before any
    kind's first set reads them. Discovery follows the file watcher's read rules: each of its calls takes a descriptor
    of the watcher's limiter under the build's context and the component's close (no call starts after the close, and a
    caller waiting for the discovery stops at once); a call that finds no descriptor is no answer, never a missing entry
    or an invalid manifest: the root it was listing keeps its last complete listing whole (its path goes into the
    `compare_failed` report) and `set` stays until a discovery reads every root (the change it stands for may be in that
    root), and a discovery of a root with no complete listing yet fails (the next use tries again); a facet file gone
    since a kept listing fails its build, the plugin keeping its loaded facet. First uses at once share one first
    discovery. It costs about 2 ms per build for a plugin root of 19 plugins, 4 ms for 48, 8 ms for 100
    (`benchmarks.md`).
  - **A selection** (ERNDL-1839): the app's `select(found, ctx)` hook runs after every discovery (each build, the first
    use, an install's), with the merged discovery read-only (`found.plugins` the candidates, `found.shadowed`,
    `found.problems` with `root`, `entry` and `claim`), and answers per Chord name `load { required }` or `exclude {
    reason }` (display text); a plugin it does not name loads as its root says. An excluded plugin is one discovery did
    not find, on every host: never built, no facet of it loaded as that plugin, in no set, removed by the next apply
    that takes it when it runs (the existing removal path: `Built.removed`, every host reloaded without it, its records
    retired), and no failure or problem; it is listed in `discovery.excluded` with its reason, and `discovery.choices`
    is the map the hook answered (by identity), so the app pairs its own judgement with the discovery installed. It
    still owns its paths (its folder is on disk): an edit inside it asks for nothing, a copy of one of its files stays
    its root's (and evaluates in the importer's script, as any copy), its linked repository stays watched, its
    `package.json` stays tracked by name (an edit made while it is off asks for an install once it is chosen), and an
    install of a plugin sharing its install top credits it too. That sets it apart from a folder `PluginRoot.only`
    leaves out, which is not discovered at all (no row, no path owner, no name holder). Requiredness is per plugin: the
    answer's `required` is written onto the `Plugin` record (a new record only when it differs), which ships to every
    host with the script, so the server and every worker reject `load` on the same answer (the runtime checks each
    shipped `Plugin.required`); a root's `required` flag still makes its own discovery problems (missing, an invalid
    package) fatal. A requiredness change rebuilds the plugin once (the record differs). The hook rejects only when it
    has no answer or for what must stop the app (a required plugin missing): that discovery fails (the first use's
    `load` rejects with it, an apply ships nothing) and the next use asks again. The hook reads `found` only: a call of
    the component's discovering methods from it waits for itself. Discoveries run one at a time in the order they start,
    so the hook's answers are installed in the order they were asked: a stalled install's discovery never publishes over
    a later switch's. The next starts once the one before installed, failed or was cancelled (its caller's abort ends an
    active discovery, whose late answer is dropped; a first use's discovery runs in the component's own context, so a
    first-use caller's abort ends only its wait), or at the close. A kind's first set whose builds ran while a newer
    discovery was published is made again from that one (the builds still valid reused), so an apply that read the newer
    discovery finds the set as it chose. A chosen plugin with a facet of a made kind whose current set lacks it is
    dirty: its removal shipped into the set, a host failed the step so its records stayed, and it was chosen again; the
    next apply taking it ships it, so new hosts get it. So is one the set holds a facet of that it no longer has (a
    failed build, an addition no host took): the next apply taking it drops that facet. A host reloads its kind's
    complete set, so a script one reports it added or changed, an apply's build's or not (one shipped earlier that no
    host took), counts as running from then on, as does one a host's load took and one a step or reload that threw was
    given (it may have committed): a later removal of it is named and delivered. A build compares with the discovery as
    of its call (what an apply's marks were computed from), so a discovery published meanwhile hides no change from it,
    and with a kind's first set made while it waited for its discovery (made from a discovery in between): a plugin that
    set holds otherwise builds too. A `Built` reflects the discovery it was made from: an app serializes its direct
    `build`, `rollout` and `reload` calls with its applies and never ships a `Built` after a later discovery excluded
    one of its plugins (it would bring it back until the next apply that takes it). Cost: the hook once per discovery,
    the split one pass.
  - **A scoped apply** (ERNDL-1839): `applyOnly(which, steps, ctx)` is `apply` restricted to the Chord names `which`
    takes (a switch's one name, a source's link name and the names below it): on `apply`'s queue, with its verify and
    discovery (the hook asked again), it builds the taken plugins that are dirty, new or build otherwise now and removes
    the taken names that still run and are no longer chosen or found (a stray, named only by what runs, included); every
    other plugin keeps its marks for the next apply. Another root winning a taken name replaces it on every host; not
    taken, the old code runs and the name stays dirty. The one limit: a kind's first set is made at its first use (the
    first worker, or a scoped apply's step of a kind not used yet) with every chosen plugin of it from the latest
    discovery: a kind with no set has no earlier build to keep. A facet built earlier (an apply that stopped before the
    kind's set) is reused, its edit since still pending; one never built is built from disk now.
  - A build is per plugin (a failed one keeps its old code); `rollout` runs the app's steps in order (server, workers,
    clients; decision "Slice 7b's open points" (3)). A reload control (a button, a CLI, an agent tool) is the app's. One
    base bundle per surface (host packages and the app runtime) is an app's startup optimization, the web's in slice
    11. The costs (a rescan of 1,663 files about 10 ms, an apply's verify about 20 µs per file read besides):
    `benchmarks.md`.
- **A test harness's facet build cache** (decision "A facet build cache for test harnesses"): `FacetCache`, passed to
  `createPlugins` and `testPlugin` as `cache` by a test harness only, keeps the facets a test run's processes build for
  the run's checkout (`under`) in the run's own directory, under the build memo's contract that the checkout does not
  change during the run. Only a plugin whose root, folder, repository, linked repositories and API files lie there is
  kept and taken, by its absolute paths and a key of the build options, the plugin's record and Node's and esbuild's
  versions; a test's copy builds every time. A hit needs every file the build read to be that regular file, through no
  link, with the bytes it read (a tripwire, not a validation of resolution); a failed build, one through a link and one
  bundling a package are never kept. Production builds every facet.
- Project plugins, trust, snapshots, scopes and npm/git package installs: `apps/p2/docs/plugin-loading.md` (still the
  reference for those; not in 7c).

### The plugin model (2026-11-01; slice 12)

Decisions "Contracts come from where the plugin's code came from", "Plugins import only the app's versioned API",
"The plugin model, points 3, 4, 5 and 8, imports and builds", "Single-file plugins", "Testing a plugin alone". The
rule underneath: a plugin carries what it was written against, never the running app's newest file; the files the
app's API publishes are the API's, so a plugin copies the running app's, as it uses the running API.

- **What a plugin may import:** its own files; the app's versioned API (`@acme/app/v3`, never Chord directly: Chord is
  not a host package plugins may name; the API re-exports the Chord surface the app supports); the npm `dependencies` of
  the importing file's nearest `package.json` inside its repository (bundled at the installed version); any other file
  of its root by relative path (another plugin's contract, a repository's `shared/`, another repository's of the same
  root, also one linked into the root from elsewhere, whose files count as the root's: a copy; a link on the way
  pointing elsewhere rebuilds the importer); a file the app's API publishes (`@acme/app/v3/notes`: a subpath of a
  listed version that is none of the API's own modules, given `AppApi.files`), resolved from the API package through
  its `exports` and copied like a file of the root, so every plugin of every root copies the running app's file and an
  edit of it rebuilds them all; another repository's files through npm (`@bob/notes`, `@bob/notes/web`,
  pinned by an npm version or a git ref `github:bob/notes#<commit>`; a plugin inside a multi-plugin repository through a
  dependency on the whole repository, by path into it or its `exports`). A repository lists its plugin folders in
  `chord.plugins` (as pi's manifest). One facet imports one API version only. Everything a plugin imports is its own
  copy, but the host packages (decision "A plugin is a folder of a repository").
- **Builds staying current** (ERNDL-1292, ERNDL-1781): a build records the files it read and copied, and once it runs a
  file of them holding other bytes dirties the plugin (compared with what runs: "The reload loop" above); the next apply
  rebuilds it on every host. An edit of a copied contract dirties every importer, and a directory removed or replaced in
  place dirties every facet whose files beneath it are gone or hold other bytes. A change made during a build to a file
  the build read differs from the record its rollout brings. When a plugin is removed, the plugins that copied a file of
  it (a contract imported by relative path) are built again though no one named them, and fail naming the file; a build
  made against a discovery that changed meanwhile is checked the same way against the new one, for the plugin
  directories that went. Only the latest build started of a facet publishes its result: a late, older one, or one of a
  facet discovery forgot meanwhile, only returns its result, and an apply never ships such a facet over the newer one
  (its plugin stays dirty, with a retry mark if it had none); builds are retired per facet, records with the facet. **A
  plugin whose build fails keeps its loaded facet and stays dirty until an apply ships a successful build**, its first
  build too and whether or not a host reported it. Plugins never overlap: a plugin inside or around another's directory
  (a root inside another root's plugin) is a discovery problem, so every path has one owner. **No identity across
  plugins:** each importer runs its own copy of a contract file it imports (copied by relative path, or bundled from a
  pinned dependency: one module instance per plugin script, a new one at every rebuild), so nothing compares the
  declarations in it (contracts, registries, column sets, an app's kinds) by object identity across plugins: Chord
  matches them by name, version and fingerprint, and an app's layer above it does the same.
- **Versions:** the app lists the API versions it provides; an unlisted one is a build error naming the available ones.
  The process runs one Chord: an older API version is a layer over today's, re-exporting Chord's compatibility module
  for its previous API while Chord keeps one; contracts bind through `accepts` whatever Chord runs.
- **Split by host kind:** the API has a shared module and per-kind modules (`/v3/web`, `/v3/tui`, `/v3/server`,
  `/v3/worker`); a plugin's contract files mirror it by convention (`contract.ts`, `contract.web.tsx`,
  `contract.tui.ts`, ...). A contract file mentions native things only through `import type`. The build checks the API
  modules by kind (a per-kind module only for its kind's facets) and a browser build refuses Node builtins; file names
  carry no rule (the host-kind import check is removed: decision "A plugin is a folder of a repository"). A token or
  `local` contract used on one kind lives in that kind's file. Shared UI between plugins: an imported file (inlined,
  frozen at the importer's build) or a registry entry (one live instance).
- **Base code** is the API modules, bootstrap (hosts, store, components such as `createHttp` and `createWorkers`, which
  take settings and process values and return facets) and one start-data facet serving process values as core
  objects. Every implementation, the harness and core registry providers included, is a plugin; the app says which
  plugins are required (a failure at startup stops the app: `select`), by default its own root's.
- **Single-file plugins:** `<name>.<kind>.ts(x)` at the top of a root that is no repository, grouped by name, no
  `package.json`, importing only the API; a folder of the same name replaces it as the same plugin.
- **Installs** from git (a branch, tag or commit cloned into `<root>/<repository>`) or npm (`<root>/<name>`,
  `<root>/@scope/name`): a repository with all its plugins, checked as discovery checks one (overlaps included), its
  dependencies once per install top; never into a root that is one repository (its own `package.json` lists its
  plugins: a folder put there would be no plugin). **Builds** are one esbuild call per facet
  from source (TS, TSX, JS, JSON, CSS, assets and WASM by URL); plugins bring no build hooks.
- **`testPlugin(dir, { kind, modules, stubs, start?, principal? }, ctx)`:** the plugin built as in production on an
  in-memory host and store, its dependencies served by stub facets, contributions to registries collected for the
  test, the contracts nobody serves listed.

- **UI reload vs. leaving:** "leaving" is never derived from an unmount, only from explicit navigation or presence (a
  dropped reference); a component unmounted by a reload has not left.

> **Decision needed: project plugins.** Per-directory plugins with trust and snapshots (`plugin-loading.md`) need their
> own pass over this design.

---

## 22. Wire

Exposed documents, derives and readables are state members: a snapshot in `bound` when a hold binds, ops per commit
(a draft's recorded ops, no diff), ops from diffs for derives, ops of job state documents (slice 5), and failed
members in the entry of the message that carries them. **Commits are atomic for consumers:** locally, subscribers are
notified once after every document of the commit is adopted; remotely, one `state` message per commit per link and
origin carries an entry per touched hold, applied in one batch before listeners run (also when one Durable commit
touches several holds), so remote consumers never see a torn commit. Consumers apply ops with `applyImmutable`: no
validation, no clone of snapshots or ops.

- **The protocol version** travels in `hello`; hosts of different versions refuse each other (a web page reloads for
  a newer server). Error reasons and message kinds are part of it. `PROTOCOL_VERSION` is 5 since ERNDL-1477
  (`hold.rebind`: a relay's re-hold, bound as a push), 4 since a `bound`'s `granted` indexed a version's ticks and
  given members, 3 since ERNDL-1242 (the `follow` message, `hold.follows`, a `state` entry's `fresh`), 2 since slice
  15 (owner, 2026-11-26: p2 is deployed, and a variant-era host must be refused at its `hello`, not fail at its first
  `bound`). Every message or reason change, and a change of what an index means, bumps it.
- **One typed `Message`** (owner, 2026-10-22, "Wire protocol"): a pi-schema schema `MESSAGE`, a tagged union over
  `kind`, from which the protocol types derive; every decoded message is checked against it (compiled once) unless
  the link is trusted (section 3). Kinds:

  | Kind | Direction | Fields |
  | --- | --- | --- |
  | `hello` | both, first | `protocol`, `incarnation`, `calls?` (the call window N; absent: none, a trusted link's; the binary codec writes 0) |
  | `hold` | to provider | `origin?`, `hold`, `type`, `version`, `fingerprint`, `params` (part), `address`, `principal?`, `incarnation?`, `chain?` (activation chain, Q5), `limit?` (decoded size limit, 4b), `follows?` (`{ members, n }`: the followed members its consumer follows, indexes into the version's sorted state members, and the set's number; ERNDL-1242), `rebind?` (`true`: a relay's re-hold of a hold whose first `bound` it forwarded downstream, even empty, which the provider binds as a push under the window, section 3; ERNDL-1477; taken from any link: from a child it only makes that hold's own binding a push) |
  | `follow` | to provider | `origin?`, `hold`, `members`: the whole set `follows` names, now, and `n`, its number (ERNDL-1242); control, outside the window; relays forward it and keep it for a re-hold |
  | `revoke` | parent to child (route link) | the revocation value (4b) |
  | `release` | to provider | `origin?`, `hold` |
  | `retry` | to provider | `origin?`, `hold`, `hops` (the retry's hop budget, 1-16: 16 from the first host, one less for each host it passes on from, none sent at 0; audit A5); relays forward it unchanged |
  | `call` | to provider | `origin?`, `call`, `hold`, `method` (index), `args?` (part; absent: no arguments), `segments?`, `old?` (`true`: old work of a reload, §21) |
  | `abort` | to provider | `origin?`, `call` (named `cancel` until 2026-10-27) |
  | `ack` | to provider | `origin?`, `events?`: without `events` one per applied `bound`/`state` message; with `events` (at least 1) the `event` messages of the origin consumed since the last such ack, never combined with a state ack |
  | `closed` | relay to provider | `origin`: the downstream origin ended |
  | `bound` | to consumer | `origin?`, `holds: [{ hold, granted, members: [{ member, value }], failed, follows? }]`; `granted` indexes into the hold version's sorted ticks and given members (D149, D153 Q1: the provider computes an older version's names, the consumer expands nothing; a consumer shares one set per granted combination for a version of at most 30 such names, a small integer of index bits, and makes one per binding above); `follows`: the number of the follow set applied before the snapshot (ERNDL-1242; absent: 0); one batch |
  | `state` | to consumer | `origin?`, `holds: [{ hold, members: [{ member, ops }], failed, retired, fresh }]`; one batch (`retired`: members retired since the last message, slice 6a; `fresh`: `[{ member, n }]`, followed members whose encoder starts in this entry and the number of the follow set that started each, ERNDL-1242) |
  | `failed` | to consumer | `origin?`, `hold`, `cause { kind, error }` (`kind`: `transient`, `broken`, `waiting` (slice 7a) or `denied` (slice 14)), `retryIn?` (a transient cause's backoff; absent: broken, waiting); each new cause of a parked object is a message of its own |
  | `loading` | to consumer | `origin?`, `hold`: a new attempt after a failure, or a relay's upstream dropped |
  | `result` | to consumer | `origin?`, `call`, `value?` (part; absent: `null`), `segments?` |
  | `error` | to consumer | `origin?`, `call`, `error` (a ChordError's JSON or a plugin's code, message, details) |
  | `gone` | to consumer | `origin?`, `hold`, `error`: the held object ended (revocation 4b; a reload never ends a hold, it unbinds it with `failed`, slice 7b; relays never make one) |
  | `ping`, `pong` | both | the heartbeat |
  | `event` | to consumer | `origin?`, `events: [{ hold, member, at, value }]` (decision "Events: fire-and-forget members"): `member` an index into the binding's event members (sorted, as state members and methods), `at` an integer, `value` a part; one per event flush per link and origin, possibly empty (a relay's filtered one) |

  A `bound` on a hold that is bound already replaces its replicas in one batch, another grant allowed (re-holds,
  slice 7b's restarted objects, another grant included).
- **Codecs are pluggable per link** (both ends use the same): `binaryCodec` (default: a kind byte with a flag for a
  following origin varint, varints, raw incarnations and fingerprints, length-prefixed strings and parts; about 23 B
  for a streamed token) and `textCodec` (Delta-style JSON tuples without field names, a message with an origin wrapped
  as `["@", origin, tuple]`; for debugging; `describeMessage` prints any message so). Measured: a 2,000-token reply
  about 46 KiB instead of 196 KiB. No CBOR (revisit only if benchmarks show encoding as a bottleneck). Events: the
  binary codec adds the kind `event` (a count, then per entry hold, member and `at` as varints and the value as a part:
  67 B for one paddle sample) and flags an event `ack` in the kind byte (`0x20`, its count following, so a state ack
  stays one byte); the text codec writes `["E", [[hold, member, at, value]…]]` (wrapped with its origin as any message)
  and `["a", events]`. Every bound hold receives all its granted events (no subscription message); a consumer
  without listeners drops them on arrival, unparsed. A hold's `rebind` is a bit of its optional-fields byte in the
  binary codec (no byte more) and a trailing `true` after its follow set in the text codec (ERNDL-1477).
- **Parts are opaque** (slice 4a): `params`, `args`, `value`, snapshot values and ops are a `Part` (JSON text at the
  origin, its UTF-8 bytes once a binary codec received it). A part is parsed only where it is owned, right when its
  message is handled (the provider parses params and arguments, the consumer results, snapshots and ops), so a relay
  forwards it unparsed and a malformed part is still a protocol error. A message naming an unknown id is ignored
  before its parts are parsed. The text codec re-serializes parts at decode (one parse per part per hop, accepted for
  a debugging codec).
- **Names travel as indexes** into the hold's bound version (the binding's state members, methods and event members,
  each sorted; the granted names sorted). A reload that no longer accepts that version unbinds its holds first
  (`failed { waiting }`, slice 7b). **Bindings are fenced per acknowledgement** (slice 14: an admission may rebind a
  hold several times before the first `ack`): a hold keeps one fence per unacknowledged `bound` and decodes a call by
  what its consumer had applied when it sent it, the names before the oldest `bound` it has not acknowledged; a call
  sent after the consumer was told a failure is refused with it. A fence goes with the `ack` of its `bound`, so a
  consumer that only reads state keeps none. A consumer that receives `failed { denied }` keeps the hold's replicas as
  its references' last values (§7, "A reference that goes away"), unbound until a later `bound`. **Every call made
  before its caller learnt of the denial is answered `forbidden/revoked`** (owner, 2026-11-15): in flight, still waiting
  for a call-window slot (at the consumer, or at a relay for its upstream window), or crossing the `failed` on the wire;
  whether it had got a slot is congestion, not access. The one exception is a call that committed (owner, 2026-12-11):
  it answers with its result, here as on its host (§6, "A call that committed answers"). A call first made after the
  denial meets the denied reference and gets its plain `forbidden`. `PROTOCOL_VERSION` stays 1.
- **Checks by layer:** the codec's structural decode, the `MESSAGE` envelope (skipped on trusted links), the bound
  version (ids, indexes, order), then the owners (`checkParams`, `checkArgs`, Delta's decoder).
- **Unknown ids are ignored on both sides (Q1):** they are normal races (a `result` crossing an `abort`, a `call`
  crossing `gone`, a state part crossing a `release`); the side that ended a hold or call settles its own pending work
  (a consumer receiving `gone(h)` rejects its pending calls on `h`; per-direction order guarantees nothing else for `h`
  follows). Protocol errors close the link and are reported (`protocol_error`): a message failing the schema or the
  codec, a malformed part, a reused live id, more than N running calls of one origin, a broken handshake (a first
  message that is no `hello` of the link's codec, a second `hello`, another protocol version).
- **Byte segments:** a payload (arguments, a result) whose method's schema has a `bytes()` leaf carries each
  `Uint8Array` as a raw segment referenced by `{"$bytes": i}` and read back as a view of the received message; `$bytes`
  is the one reserved key there (`invalid/args`). Never base64. State is JSON only.
- **Encoders:** each member of a hold has its own Delta encoder and decoder (path interning end to end between
  provider and consumer), restarted with every snapshot. Two holds of the same principal (two tabs) encode the same
  ops separately (O(change) each). A part is encoded once at its origin; relays never re-encode it.
- **Sending:** one `state` message per commit per link and origin while the window has a slot; otherwise the ops wait in
  the members' pending queues and leave as one message when an `ack` frees a slot, or before a call's `result` or
  `error` of that origin, past the window (section 3, "a call's answer follows its state"; a relay sends its own before
  each answer it forwards). A hold's first `bound` goes at the end of the turn it bound in, past the window after the
  origin's waiting state, with the origin's other first bindings of that turn; a rebinding's when a slot is free
  (section 3, "A hold's first `bound` is its answer"). Events go at the event flush (section 11), within the origin's
  event window (section 3); a consumer consumes an `event` message once its parts are inflated and parsed and its
  entries delivered or deliberately dropped (no listener, an unknown or released hold, a part over the limit) and
  acknowledges it then (`ack { events }`); an index outside the bound version is a protocol error. A value nothing
  listens to (an unknown hold, one not live, a member without subscriptions) is dropped unopened: neither inflated (the
  consumer resolves the index and the interest before it schedules an asynchronous inflate) nor parsed.
- **Relays** read and rewrite only envelopes (section 3, "Relays").
- **Followed members on the wire** (ERNDL-1242): a hold subscribes a followed member of its version only while its
  consumer follows it (its `hold.follows`, then each `follow`), a plain one always (a version where the member is plain
  keeps it subscribed, and the hold's `bound` waits until such a member, followed in the instance's version, has its
  first outcome: section 27). A reference held with a follow set (section 7, "A hold's follow set") names it in its
  first `hold`, and in section 7's common case (the hold binds the live instance at its object's own version and
  fingerprint) the hold's `bound` waits likewise until each member its consumer follows when it binds (from the hold, or
  by a `follow` that arrived while it waited, which re-evaluates the wait: one that drops members may let it bind) and
  is granted has its first outcome, so the `bound` carries them; a wait on an instance ends when that instance detaches
  (section 7). Outside it the hold binds at once and those members start fresh after the `bound` (a round trip later),
  the consumer's reference staying `loading` until each has one. Which instance a hold binds is the `binds` rule,
  version and fingerprint: a restart's open old attempt while it binds them, else the object's own provider when it
  does; a `follow`'s indexes, at the hold and later, are read off that one version (a bound hold's own), and it sends
  for a member that instance's `memberAt(member, version)`, its mapping for an older version also while it drains. A
  failure the hold told while pending is not told again (its object tells its holders at the seal and again when it
  stopped changing). The consumer's reference is live only once each has one (a joiner of a bound hold: its replica's).
  `bound` carries a followed member only when followed and valued then; one followed with no value yet (a paused list
  runs now), and one followed after the binding, starts *fresh*: its first entry (a `[["r", value]]` when it has a
  value, else its first frame or failure) lists it in `fresh`, encoded by a new encoder. An unfollow unsubscribes it and
  drops its queued ops, failure, retirement and encoder (a state with nothing left for any hold is not sent). The
  consumer drops a replica's value and decoder when the `follow` that leaves it out is sent, and from then on drops the
  member's ops and failures unopened (a deflated part is never inflated) until an entry that starts it fresh for a set
  it is followed under; a followed member missing from `bound` is no protocol error. **The fence is exact by numbers:**
  the consumer numbers its follow sets per hold (`hold.follows { members, n }`, each `follow` the next `n`); the
  provider echoes, per fresh member, the number of the set it had applied when it started it (`fresh: [{ member, n }]`),
  and in `bound` the number of the set it applied last before the snapshot (`follows`). The consumer keeps, per followed
  member, the number of the set that started it (`startedAt`), and takes a fresh start, or a `bound` snapshot of the
  member, only when the echoed number is that one or later: the provider had applied the set that started it, and the
  member stayed followed since. A start made for an earlier set (the member was unfollowed and followed again meanwhile:
  A's first answer arriving after B's follow), a snapshot made before the set, and an old fresh failure are dropped. A
  relay keeps the latest `{ members, n }` with its kept hold, so an upstream re-hold carries the consumer's own number
  and its echoes still name the consumer's sets (which is why the rule is "that set or later", not "exactly that set").
  Members whose follow did not change keep decoding as they were. Why a fence and not "the next `r`": each member's
  encoder interns paths across messages, so a consumer that skipped ops would decode later ones wrongly, an older `r`
  still in flight would show a stale value, and the first answer of a cancelled follow could start a later one at the
  wrong value. The fresh value rides the member's pending queue under the window like any state. Follow indexes are
  checked where they arrive, once the hold's object is known (a `hold.follows`, a `follow` before or after the bind):
  one naming no followed member of the hold's version is a protocol error (reported, the link closes).
- **Size limits per part (R2, Q2; slice 4b):** limits apply to each part (an event's value too: an oversized one is
  dropped where it is parsed and counted, its hold stays bound), configurable per
  link, checked from the part's length before it is parsed or inflated; the decoded limit is enforced in the one
  decode function. An oversized part fails only its own hold or call (`too_large/part`); the other parts of the message
  apply; a snapshot over the limit fails its hold with no automatic re-hold. A reference joining a shared remote object
  (§7) receives no snapshot and checks none (a value grown past the limit by small deltas does not fail it); an
  oversized snapshot or state part fails the shared object and all its references; only a reference that retries moves
  to a new private hold. No message, codec or protocol-version change; the per-hold encoder and two-tab rules stay. The decoded limit travels with relayed
  work: the relay checks the admitting link's wire limit itself and stamps its decoded limit on the upstream `hold`
  (honoured on the parent link only, never taken from a client; calls inherit their hold's), and the host that
  inflates enforces the smaller of its own and the stamped one while inflating, after the part's owner and id are
  known (parts for unknown ids are never inflated, Q1). A relay checks only what arrives from downstream; answers
  from upstream (the app's own workers) it forwards unchecked and unparsed, and the end that parses them checks them
  against its own link's limits (owner, 2026-10-24: each end checks what it parses; a relay check needed a re-hold
  with the same id, which old messages in flight could mistake for the new hold). So IPC carries no limit of its own.
  A reference failed `too_large/part` is never held again automatically: it leaves its path, so a reconnect does not
  hold it; only `ref.retry()` puts it back (a new hold). This lives only in the consumer's memory, as long as the
  reference. The
  WebSocket's `maxPayload` stays only the transport's hard cap (e.g. 64 MiB; code 1009 closes the connection).
  Defaults for client WebSockets: 16 MiB on the wire and 64 MiB decoded per part; none on IPC.
- **Compression at the origin** (owner, 2026-10-19; slice 4b): a JSON part above a threshold (e.g. 16 KiB) is compressed
  once by a host with a synchronous compressor when it encodes it (`createHost({ compression })`, Node's zlib adapter in
  a Node-only subpath), whatever the link (IPC included), only if it shrinks (an event's value too, encoded once per
  representation for every hold and link); hold params are never compressed; byte segments stay raw; the codec is in the
  part's envelope (the text codec tags every part, so no JSON value is reserved); relays forward it compressed; the end
  that owns it inflates it. Option (b) (owner, 2026-10-24): hosts without a compressor (browsers) send uncompressed and
  inflate asynchronously (`DecompressionStream`), holding later messages of that link in order (bounded by the window, N
  and the first `bound`s of the host's own holds; acks go out after apply). **Child links refuse compressed parts**
  (protocol error): honest clients never send them, and a 65 KB part could inflate to 64 MiB on the server; so
  asynchronous inflate happens only on a host receiving from its parent or a route. Because a host cannot tell whether
  its parent sees it as a child (a tab) or over a route (a worker), call arguments sent up a parent link are never
  compressed; results and state going up are. Compressed hold params are a protocol error on every link. The
  asynchronous inflate runs one part at a time; the queue behind it is bounded by the sending peer's window, N and the
  first `bound`s of this host's own holds, so only a misbehaving parent or route peer could grow it (accepted: those are
  the app's own hosts). The adapter reports "too large" and "corrupt" as a tagged result. Limits and the threshold count
  bytes. No per-link compression.
- **Trace carriers (R5; slice 9)** are an optional field `trace` of `call` and `hold`: an adapter's string record of at
  most 8 keys, keys and values of at most 256 characters of printable ASCII (keys without spaces; W3C's headers and
  Chord's adapters fit); past the bounds, with a control character or not a string record, the message fails `MESSAGE`
  as any malformed header and the link closes (a trusted link skips the check; the adapter's `extract` then checks it).
  A carrier names stored trace and parent ids, so no control character reaches a renderer (and `renderTrace` escapes
  them anyway). Names a relay records unparsed are bounded the same way: a hold's `type` and its address's `kind` have
  at most 256 characters. The
  binary codec flags it in the kind byte (`0x40`, beside the origin's `0x80`) and writes it as JSON after the origin;
  the text codec writes it as the last element (a hold's after `limit`, absent ones before it `null`; a call's after its
  payload, whose two fields are then positional, `null` when absent). Relays read it from the envelope and forward
  their own span's carrier (a relay recording nothing forwards it as it came). `PROTOCOL_VERSION` stays 1.
- **Old work across hosts** (decision "Reload restarts every affected object; old work finishes on old code"): a
  consumer marks a `call` `old: true` when its caller is old work of a reload on its host (§21); the provider honours
  the mark only from a trusted link (it runs the call on open old attempts, as old work of its own host while it
  runs) and ignores it otherwise; a relay drops it from a downstream link that is not trusted. The binary codec flags
  it in the call's kind byte (`0x20`; on any other kind that bit makes an unknown kind); the text codec writes it as a
  call's seventh element, after the trace carrier (`null` when absent). `PROTOCOL_VERSION` stays 1.
- **Adapted bindings get diffs** (slice 7b; decision "References are the only indirection" (5)): a consumer bound
  through `accepts` attaches to the object instance's shared mapping for its version: per member one derive of the
  instance's member through `(current) => old` (a changed member), of its whole state (a removed member), or the
  member itself (unchanged), made on first use, dropped when no reference of that version is left, gone with the
  instance; one map and one diff per commit per version whatever the number of old references, each hold encoding its
  own ops, so an old tab never receives a large state whole on every commit. A new instance (a reload) has its own
  mappings; the references move to them as to any new instance (one frame, never a new mapping applied to the old
  instance's values). A version the instance does not accept gives no member: the reference waits unbound with its
  last values.
- **A `failed` on a bound hold unbinds it** (slice 7b, model §5): the consumer applies it as a start-over plus the
  failure (its calls waiting for a slot reject with it; the provider rejects its calls in flight once, except a call
  that committed, a denial included: its instance answers it, §6 "A call that committed answers"); the
  provider detaches the hold's sources, drops its unsent pending ops and a queued `bound`, and keeps the ack slots of
  `bound` and `state` messages already sent until their `ack` or the link's loss. A reload sends it when the object's
  type is removed (`not_served`), its version is no longer accepted (`version`), or a restart's successor parks on a
  failed dependency; a restart (once its old attempt no longer serves the hold's version) or a live failure already
  retrying sends `loading`; both are followed by a fresh `bound` when the object is live again (applied as a
  re-binding; a tab's watchers may get a frame for an unchanged member).
- **A `loading` unbind keeps the calls in flight** (decision "Calls in flight survive a `loading` unbind"): the
  provider unbinds the hold as above but rejects none of its calls, and the consumer keeps them (only its calls still
  waiting for a slot reject `unavailable`). Each kept call gets exactly one answer from what it already waits on: the
  instance it runs on (its result within the drain, else `released` at the seal) or the gate (the new instance's result, the parked
  cause, `unavailable` after `readyTimeout`, the object's end); an `abort`, a `release`, `gone` or the link's close
  ends it as any call. Until its fresh `bound` is sent the hold takes calls by the names it was bound with (sent before
  its consumer learnt of the `loading`): they wait at the gate too, never `not_ready`; after a `failed` it takes none.
  The kept call runs by name: a method the new binding lacks fails (`forbidden` when not granted, else
  `invalid/member`); a version the new code no longer
  binds unbinds the hold (`failed`, `contract_mismatch`), which rejects its calls before the gate lets them run. Kept
  calls hold their call-window slots meanwhile. A relay forwards `loading` and keeps its forwarded calls (its own
  `loading` after an upstream drop rejects them first).

---

## 23. Optional components

The app kit's Node components (slice 10, `slice-10.md`, decision "Slice 10's points"): `chord/http` and
`chord/workers` in `src/node/`; the web page host and the TUI are slice 11. Each is ordinary code on Chord's
public API; nothing in the kernel depends on them.

### HTTP (`@earendil-works/chord/http`)

The core is one Web-standard handler built from the registry `Http` (decision "The HTTP core is a fetch handler"):

```ts
const http = createHttp(server, {                    // settings are arguments, fixed for the component's life
	listen: { host: "127.0.0.1", port: 8788 },        // Chord's own Node listener; none: the app mounts `fetch`
	links: { path: "/chord", options: (request, principal) => ({ limits, maxPayload }), opened: (request, principal) => onClosed },
	closeTimeout: 30_000,
	onError,                                          // HttpError
}, ctx);
await plugins.load(server, { kind: "server", core: [{ name: "chord.http", facet: http.facet }, appCore], modules }, ctx);
// an app with its own server: hono.all("/*", (c) => http.fetch(c.req.raw, { localAddress, localPort, remoteAddress }))
// plain Node: nodeRequest(message, res) converts with the listener's checks; server.on("upgrade", http.upgrade)
await http.close(ctx);                                // before host.close: drains running requests
```

- **The facet** (plugin `chord.http`, passed as the same object at every reload) serves the registries `Http`
  (`compose` builds the router) and `Authenticators`, and with `listen` the listener: a host-lifetime object whose
  native is Chord's Node server, opened right after `load`'s publication, so a reload never closes it (decisions "The
  HTTP server is a native object", "Settings are arguments, extensions are registries"). `fetch` resolves the
  registries once; requests before the host's `load` answer 503 at once (`host.registry` throws `not_ready` then).
- **Contributions to `Http`:** `{ routes?, wraps?, sockets?, maxPayload?, hosts?, framers?, relays?, csp? }`, a value
  or a writable (a change recomposes the router). A request uses the router as it was when it started.
- **The security baseline** (decision "The HTTP component's security baseline", on for every request and upgrade
  before any plugin code): (1) **provenance**: local only when the connection's local address is loopback, `Host` is
  a loopback name with the port and no `Forwarded`/`X-Forwarded-*` header; a forwarded request on loopback only
  through a contributed relay whose `verify` names its origin (`{ kind: "relayed", relay, origin }`); otherwise only a
  contributed host (https); duplicate or missing `Host`, userinfo in it, absolute-form targets: 403; an unparsable
  target 400; `TRACE`, `TRACK`, `CONNECT` 501 (a route for them is refused at compose). A mounted handler without
  `localAddress` and `localPort` is never local. (2) **Foreign requests** (Fetch Metadata) never reach the
  authenticators: anonymous, except a top-level `GET` navigation to a `page: true` route. (3) A foreign `Origin` is
  403; an unsafe method from a browser needs the app's own `Origin`; a `crossSite: true` route opts out and always
  runs anonymous. (4) **Default headers** on every answer, the component's own included: `no-store`, `nosniff`,
  `no-referrer`, `X-Frame-Options: DENY` (without framers), a CSP (`default-src 'none'`, scripts `'self'` and a
  per-response nonce `request.nonce`, `connect-src` self and its WebSocket, `frame-ancestors` the framers or
  `'none'`, plus contributed `csp` sources); a response's own headers replace same-named ones. (5) `cookie(name,
  value, { secret, request, sameSite?, maxAge? })` and `readCookie(request, name, secret)`: `HttpOnly`, `Path=/`,
  `SameSite=Strict` or `Lax`, `Secure` on a remote origin, value and expiry signed. (6) `bytes` refuse foreign
  requests, are attachments unless `inline` (then with a `sandbox` CSP), download names stripped of control and
  bidirectional characters.
- **Who:** the `Authenticators` registry, in contributor order (an app needing precedence contributes one that
  decides); the first principal wins, a throwing one is reported and skipped, none: anonymous. They run raced against
  the request's signal and stop once it aborts. Who someone is stays app policy (D3); the registry replaces D3's
  single function so plugins (a device pairing, a share) can add credentials.
- **A request's scope:** one `host.root` with its principal (an explicit `undefined`: anonymous; an anonymous scope
  gets no remote object served here, `forbidden` → 403) spans matching, wraps, the route and the response until its
  body is written or abandoned; its signal aborts on disconnect. `HttpRequest`: `method`, `path`, `params`, `query`,
  `headers`, `origin`, `provenance`, `framer` (the origin allowed to frame its page, a relay's shell), `nonce`,
  `json(limit?)` (1 MiB; 400, 413), `body(limit?)`.
- **Patterns** (D8): exact segments, `:name`, a trailing `/*`; decoded segments with `/`, `\`, NUL, `.` or `..` are
  400; the most specific match wins segment by segment; a pattern from two contributions is a reported conflict, the
  first by plugin name wins; `HEAD` falls back to `GET`; no route: 404. A route is a function or `{ handler, page?,
  crossSite? }`. Wraps (D2) as below.

```ts
type HttpResponse = { readonly headers?: Readonly<Record<string, string | readonly string[]>> } & (    // D5
  | { kind: "json"; value: JsonValue; status?: number } | { kind: "html"; body: string; status?: number }
  | { kind: "bytes"; mime: string; size?: number; read(offset, length, ctx): Promise<Uint8Array>; download?: string; inline?: true; ranges?: boolean }
  | { kind: "redirect"; to: string; status?: 302 | 303 | 307 } | { kind: "error"; status: number; message?: string });
```

`bytes` are pulled in 256 KiB reads as the consumer reads (ranges 206/416, `HEAD`, chunked without `size`, R6); no
read starts once the request's scope is sealed; a short or throwing read destroys the connection. 204, 205 and 304
carry no body. `fileResponse(path, { download?, inline?, ranges?, mime?, root? })` stats at once (missing: 404; with
`root`, a real path outside it: 403), opens its handle at the first read, closes it when the scope seals. A throwing
route or wrap is a 500 without its message.

```ts
type Wrap = {
  name: string;
  phase: "observe" | "headers" | "transform";   // the component's phases, outermost first
  scope?: "own" | "all";                         // default "own": only this contributor's routes
  route?: string;                                // only this route; a missing route is a reported conflict
  wrap: (req, next, ctx) => Promise<HttpResponse>;
};
```

Wraps (D2) run within a phase in contributor order (no numeric priorities: plugins have no single registration
order; Fastify's lifecycle phases and encapsulation are the model). Wraps may add a security boundary on top of a
route's checks, never instead of them.

- **Sockets** (D6): `sockets: { "/terminal/:id": (socket, request, ctx) => … }`, a `ws` WebSocket after admission
  and the authenticators (no principal: 403 before plugin code), `maxPayload` per contribution (1 MiB), pinged after
  15 s of silence and terminated 15 s later. **Links:** `links.path` upgrades to `host.accept(webSocketLink(socket), {
  principal, admittedOrigin, limits })` (`admittedOrigin`: the upgrade's `request.origin`, which the link's calls read as
  `ctx.admittedOrigin`, §4); a client that stops reading is cut off past 4 MiB waiting; `links.opened(request, principal, close)`,
  when given, hears each link opened (`close()` terminates it at once, as a revocation does) and may return what to
  call when it closes (the kit counts an ephemeral sign-in's
  links with it; a throw is reported as the hook `links.opened`). **What is removed is closed at
  once** (decisions Q6, "allowed hosts only through contributions"): a link or socket whose host, relay or socket
  handler leaves the router is terminated and its scope sealed; an upgrade is checked again against the current router
  after its authenticators answered.
- **`close(ctx)`:** new requests and upgrades refused (503), sockets and links closed (1001, terminated at
  `closeTimeout`), running requests waited for up to `closeTimeout`, then sealed; before `host.close`.
- **Cost** (decision "a route's overhead accepted"): +20-21 µs per request over a plain Node handler (standard bench),
  +12-13 µs warmed. `ws` is an optional peer dependency (D7).

### Workers (`@earendil-works/chord/workers`)

`await createWorkers(host, Kind, { kind, entry, execArgv?, env?, authorize, admit?, principal, start, lock, idleMs?,
store, plugins, onOutput?, onError }, ctx)` (`admit`: the route's admission, passed through, slice 14: no worker starts
for a principal it does not allow; `store`: the server host's, required, `undefined` only without one, see "A
worker's exit" below) bundles the kind's worker base, then routes `Kind` itself (`host.route`, keeping its
`RouteHandle`): a forked worker per address over IPC, the link made at the fork, a start message `{ address, start,
scripts, lock }` with the app's start data and the kind's complete current scripts (`plugins.scripts(kind)`; a start a
rollout recovers, that rollout's set); the 60 s start timer covers the app's `start` hook, fork, lock and connect,
never the load after `started` (Q4, amended by decision "One start timer covers the app's start hook"). `workers.state` (a JSON watchable per address key), `inputs`,
`stop`, `retry`, `step(name)`, `close`; `workerMain(fn, { hostPackages, redact, onError })` is the child's side
(`fn({ address, start, parent, plugins, onClose }, ctx)`, `plugins` a `WorkerPlugins` evaluating the shipped scripts,
closers in reverse order). One live worker per address (`processLock`: an abstract socket on Linux, a named pipe on
Windows, an exclusive flock on a directory per name on macOS and the BSDs, each freed by the kernel when its holder
exits, decision "Process locks are kernel locks on macOS and the BSDs"; a start waits for a draining old holder
without polling).

- **The worker base** (decision "Workers start from the base code the server booted with"): `entry` and the base code it
  imports are bundled once by esbuild at `workers.build()` (the kit: right after the server listens, as it builds the
  surfaces' base bundles; a start waits for it; `built.inputs`: the files read), and every worker of the kind is forked
  from that snapshot: an edit of the app's source after the build (an agent half way through a change) reaches no
  worker; a server restart applies it (the kit gives the inputs, each with its bytes' hash as the build read it, to the
  watcher's `base` mark). A base that does not build fails every start of the kind (the kit reports it as `base_build`;
  the server runs on). What it holds: the app's files and workspace packages linked into `node_modules` (by their real
  paths); external, loaded by Node at each fork from where the build resolved them: Node builtins and every package
  resolved under a `node_modules` directory (native addons and packages reading their own files work as installed; they
  change only through an install, which needs a restart anyway). Resolution as the child's Node does it (its `execArgv`
  `--conditions`, `main` only, `tsconfig.json` paths as esbuild reads them); every imported module runs (`sideEffects:
  false` drops nothing); `import.meta.url`, `.dirname`, `.filename`, `__dirname` and `__filename` name each module's
  source file. Split at each dynamic `import()` with a literal specifier: the entry and the chunks it imports statically
  load at each fork, a lazily imported module and the packages it imports only when the worker first imports it (an
  app's lazily loaded providers stay lazy; a module still runs after its imports, but modules that do not import each
  other may run in another order than unbundled); a variable-specifier import resolves at run time against its module's
  source file, outside the snapshot. ES modules, each with its source map beside it (`<name>.mjs.map`, linked), forked
  without `--enable-source-maps`: Node would parse the whole map at the first stack made text (Chord makes a kept
  error's stack text at once), about 1M positions and 50 MiB of a p2 session worker's heap for its life; stack traces
  name the bundle's files and functions, and an app that wants them mapped passes the flag in `execArgv`, at that cost.
  `execArgv` and `env` apply to every fork as before (modules an `--import` names load from disk at each fork). The
  files live in one private temporary directory (0700, written again into a new one when a cleaner removed one of them),
  removed at `close`. A test harness's build memo (`createWorkers({ memo })`, decision "A build memo for test
  harnesses") hands every workers component of the process with the same entry and conditions the bundle the first one
  built, kept for the process's life with no check before a reuse, under the harness's contract that the memo's
  directories do not change meanwhile; only an absolute, normalized entry naming a file whose real path lies under them
  is kept, any other is built every time. Each component writes the files into its own directory, removes only that one,
  and its `inputs` are the build's record. Production passes none: a server builds each kind's base once per start. The
  worker's side alone is `@earendil-works/chord/workers/child` (`workerMain`, `processLock`, `processLockState`, and
  what an app's own runner uses to work as the component does: the crossing of errors and reports over the control
  channel, `crossed`, `uncrossed`, `crossedReport`, `uncrossedReport`, and the rollout's comparison of what a worker
  runs with a set, `startSetOf`, `sameStart` (a starting worker by its start set, D144) and `runsAll` (a ready one by
  what it says); such a runner's process link is the root's `TellingLink`, which tells who closed it, ERNDL-1309): a
  worker entry importing it loads no esbuild. Plugins are unaffected: workers evaluate the server's built scripts. Cost:
  a build at start (the kit's test worker 55-100 ms, p2's session worker 215-250 ms, 4.2 MB of code); a fork then loads
  the entry and its static chunks (the kit's test worker 60 ms instead of 360 ms from source, p2's 350 ms instead of 760
  ms; on a phone, splitting and the child entry took p2's fork from 690 to 301 loaded modules, no provider SDK or
  esbuild among them, about 300 ms less to `workerMain`).
- **Keep-alive** (D9, R3, Q5): the child reports when `host.activity`'s references, jobs and lingering objects and the
  app's `busy` counts flip between all zero and not (local calls do not count; the first state with `ready`, which
  also carries the load report); the server stops a worker idle for `idleMs` (5 min).
- **Never restarted by itself** (R2): a crash, a `fatal` or a failed start leaves the address failed; its holders see
  `failed { waiting }` and stay on the path (Q1); `retry(address)` or a rollout reaching workers clears it and starts
  the held ones (Q2); a rollout recovers (`RouteHandle.recover`), so an address stopped after it failed stays stopped
  until `retry`. `stop` suspends the address while it has holders (R1, Q3). **A stop asked while a start runs is
  that start's stop** (ERNDL-1293): the route refuses the link that start returns while the address is still
  suspended, and a child that loses its link before it returned one (also before the stop was asked: the grace
  decides when it ends) is reaped after the grace and its start's rejection served nobody; either ends as the stop
  (no failure, no `worker_failed`, no `resolve_failed`), never as a failed start. The workers keep no stop state the
  route did not decide (D131): only a stop whose suspension the route holds marks the start, and each queued stop
  knows its own. A suspension lifted during that start for a holder (a `retry`, the last holder's release followed by
  a new hold; D120) drops that stop when the route takes the start's link, and clears the mark it set, so the kept
  child's later crash or lost link counts as it is; a child that dies before its link is followed by a new start (the
  route resolves again, §3 above). The last holder's release alone keeps the stop: the route refuses the link, and
  the worker is gone when `stop` resolves. A stop of an address nobody holds suspends nothing (`RouteHandle.suspend`
  says so), marks no starting child (one that dies before its link is a failure a rollout recovers) and stops, at
  its turn, the worker the start makes. A running worker's lost link (closed by
  this side, the worker killed after a 5 s grace; or by the worker itself, which then exits 0 unasked: decision "A
  running worker's own close of its link is a lost link"; any exit 0 of a running worker nobody asked for counts so,
  a handled `SIGTERM` too) is a stop its holders start a new worker after (`worker_link_lost`); a second within a
  minute of the last recovery fails the address (`worker lost its link`), also when nobody held it in between
  (decision "A lost worker link is recovered from").
- **A worker's exit** (decision "A worker's exit is published after its link's work ended", 2026-11-15): when a
  worker process exits, its link is closed first (what it sent and was not handled yet is dropped; the calls it made
  are aborted, so a transaction under a call's `ctx` not yet at its commit is refused), then the commits those calls
  had already queued in the server's store settle (`store`, a required option; the kit passes its own), and only
  then the exit shows in
  `state` and the address's next start goes on. Nothing an exited worker reported is handled or lands after `state`
  says it is gone: **a plugin needs no stale-worker check of its own.** Not covered: a call the server relayed to
  another host (cancelled there when the cancel arrives) and work started outside the call's `ctx`. A running
  worker's `state` entry carries its `incarnation` (its host's, the `ctx.incarnation` of its calls) from its link's
  handshake on, so before its first call is handled, also one its startup makes long before `ready` (the route's
  `opened`, §3): a store keeping reports across worker runs tags them with `ctx.incarnation` and compares.
- **Errors in public and private** (decision "worker errors in public"): `state` and holders get a fixed message
  (`worker failed to start`, `worker exited (SIGSEGV)`) or the child's redacted `fatal`; the full error and the stderr
  tail go only to `onError` (`worker_failed`). Every app hook of a start (`start`, `principal`, `lock`, the fork) is
  inside that boundary; a throwing `authorize` refuses the hold and is reported `authorize_failed`. `worker_exited` is
  reported only for an exit nobody asked for.
- **Workers never build** (D11): the server's plugins component builds every plugin; workers evaluate shipped
  complete sets (`createPluginRuntime`, no esbuild); `workers.step(name)` ships a rollout's set to every worker that
  does not run it (D12: `{ kind: "reloaded", host, report } | { kind: "stopped", host } | { kind: "failed", host,
  error }` per worker shipped to). **What a worker runs decides** (decision "A worker says what it runs; the rollout
  decides at its turn", ERNDL-1296): the runtime's `runs(host)` is each loaded plugin's name and the script its facet
  came from, its digest and the plugin directory its evaluation bound (ERNDL-1548), as of its last settled load or
  reload (a plugin whose new code failed keeps its loaded script, one never loaded has none, a reload aborted past its
  commit gives what the commit applied; a reload still pending shows the earlier set, decision "A worker says what it
  runs"); `workerMain` sends it with `ready`, `reloaded` and `reload_failed`, so it is known also after a reload that
  threw. Each address's rollouts take turns in the order they arrived, whatever its start's phase (a rollout reserves
  its turn when it arrives), one reload outstanding at a time; at its turn a rollout ships the set unless the worker
  runs exactly it. From `ready` on that is what the worker said (the same plugins at the same digests from the same
  directories: the same script from another root ships, its `pluginFile` binds another directory; a plugin whose build
  failed is never run, so after `ready` a set with a failed build ships every time): a set it runs only in part (a
  plugin that failed at its start or at a reload) ships again, a rollout back to an earlier set after a reload in part
  ships it, and a set it runs ships nothing and lists nothing. A rollout never waits for a starting worker's `ready` (it
  decides without `ready`, which nothing bounds once the worker connected): before `ready` the worker is decided from
  its start message's builds (the same plugins, each script at its digest from its directory, each failed build the same
  build, so an unchanged set ships nothing, also with a failed build in it; else the reload goes at once and the worker
  applies it after `ready`, as before this change), so a worker that starts in part is retried by the next rollout after
  its `ready`. A worker forked whose start has not recorded its set yet (its read may hold an older set than the
  rollout's) is decided once it started. A reload a starting worker loses its link before answering ends at the loss
  (`failed`, "its link is gone"), not at its exit, and a retried address's entry keeps its start's own error, also when
  the server dropped the link before `ready`. A start a rollout recovers loads that rollout's set, so its entry reports
  that load; a later rollout that finds it before its fork takes its turn at once and decides once the start started,
  from its start message (the start timer bounds the wait); any other start before its fork is not listed, since it has
  not read its set yet and reads the newest when it forks. A failure whose start still unwinds (published before the
  route settled that start's rejection) is recovered once that start settled, with a new start, never joined; a new
  hold's resolve of a failed address throws its failure synchronously, so no rejection of it unwinds for a recovery to
  land in. Before `ready` a starting worker keeps only its start set's digests with their directories and failed builds,
  never the builds' sources.

### The app kit (`chord/app`; slice 13)

Decisions "The app kit, point 1" to "point 5". `startServer(options)` on the server, `startWorker(options)` in a worker
entry. Opinionated and small: an app is its API, its built-in plugins and a start script.

- **Shape:** the app's layout is fixed: `src/api/v<n>/` (shared and per-kind modules) and the built-in plugins root
  `plugins/`. The API is a real package (decision "Tutorial gaps" (3)): a workspace package of the app's repository
  (`"name": "@acme/app"`, `"exports": { "./v1": ..., "./v1/web": ... }`) that npm links, so Node, TypeScript, tests and
  plugin builds resolve it alike (a test imports a plugin's `contract.ts`). The data directory is a `startServer` option (no environment variables), default a dot directory named after
  the app in the home directory. One server; worker kinds are a list the app defines, each a host kind with its own
  params (sharding is the app's) and how it starts (entry, start data, principal, idle time); zero kinds is a server
  with clients only.
- **Principals and users:** the principal is tiny (a kind and an id) and the app's type; the kit needs only the server's
  principal, each worker's (with worker kinds) and the owner's, values of that type the app chooses (decision "The kit's
  owner is a principal the app chooses": the owner may be one of the app's users; the kit adds no kind of its own). The owner is
  strict JSON and never the server's principal (refused at start); the kit serves it as start data (`AppInfo.owner`).
  User data lives in objects keyed by the user's id. Optional kit plugins: users (accounts with an app-supplied profile
  schema), authenticators (device pairing, invite links, an ephemeral pick-a-name login).
- **Authentication:** no owner by loopback alone: the start script prints a link with a one-time token that sets a
  signed cookie of the owner's sign-in; the owner link, the owner token file and device pairing sign in as the app's
  owner principal, and the owner-only routes (pairing's approval, invites) recognize it by canonical JSON, each
  principal's key computed once per principal object; a change of the owner between starts replaces the owner token file
  and revokes its old sign-in; deny by default (the HTTP component refuses requests without a principal unless the route
  or socket is public); `SignIns` issues and revokes sign-ins (one browser or device signed in as a principal: its
  cookie or token, its expiry, its revocation; decision "Sign-ins, not sessions"); command-line clients send a token in a header (an
  owner token file readable only by the app's OS user; a device pairing flow from other machines). A token is
  `<id>.<secret>`, only the secret's hash kept; a browser carries it in the signed cookie `chord-sign-in`. Browser and
  device sign-ins persist in the server's store and end unused after 400 days (a browser's cookie is renewed once it is
  a day old); ephemeral ones (the pick-a-name login) live in memory only, at most `limits.ephemeralSignIns` (1,000;
  past it the oldest ends), each ending with its client's connection (its last link closed and none opened for a
  minute) and with the server's run.
- **Storage:** one store for the server, a directory per worker under its kind and address with its store; plugins
  never use data-directory paths. `Files`, one per host (decision "Files v2"), is the default file storage: its
  bytes as immutable blobs in the host's `files/`, its index in tables of the host's store; every file in a space at
  a path, folders as index entries and moves in the index only, a version per write and copies sharing blobs (a blob
  goes once nothing references it), small writes and chunked transfers, idempotency keys, fixed indexed metadata
  (`source`, `ref`, `key`, `mime`, …) plus free `meta`, queries by folder, path, `ref` and `key`, live folder
  listings (`FilesFolder`), a summary per space a worker pushes to its server's index, caps per host, and
  `copyFiles` for a new address made from an existing one. Raw directories only where a real path is needed, owned
  by one object, under the worker's directory. Export and import the data a host created (`exportData`, `importData`): the store's archive plus its
  files; export stops nothing (a running worker packs its own store; without one the server reads it under the
  worker's lock), import refuses an address that has data (decision "App kit naming and export").
- **Data belonging to the address** (decision "Documents and table rows can belong to a host"; spec
  `host-keyed/spec.md` §6): the kit's archive format 2 adds `server.archive`, the server's records and rows belonging
  to the address (`exportHostData`, JSONL). The server's part and the worker's part are taken at two points in time
  (no transaction spans two stores). `importData(archive, address, ctx, { existing })` refuses an address with data
  (a directory, or server records or rows), replaces it with `existing: "replace"`, and copies under another address
  of the kind (host cells and keys rewritten); `deleteData(address, ctx)` (refused while the worker runs) removes the
  directory and the server's data. **Ordering, no durability promise** (owner, after the delta review: no journal):
  under the worker's lock an import unpacks whole into staging (nothing changed yet), moves an existing directory
  aside (replace), renames staging into place, and commits on the server last, the one commit; a failure before it, or
  a definite refusal, undoes the renames and rejects; an unknown outcome (`storage_failed`) undoes nothing and is
  reported in the rejection; the aside directory goes only after the commit. A delete commits on the server first,
  then removes the directory. Crash windows: an import between placing the directory and the server's commit (fix:
  import again with `existing: "replace"`); a delete after the server's commit (an orphan directory nobody refers to,
  removed by a repeated `deleteData`); leftover staging directories.
- **Plugins:** the app's root (required) and the user's root in the data directory; installs from git or npm; one
  "apply changes" call builds and rolls out to the server, then every running worker. The kit serves it to the owner
  as a remote object on the server, `AppChanges` (`chord.app.changes`, params `{}`; decision "The kit serves the reload
  control", owner, 2026-11-11; not built yet): state `marks` (the plugins component's state: `dirty`, `install`, `set`,
  `base`, the changed base files) and `apply()`, which runs `applyChanges` and answers each step's host, the plugins
  whose new code failed and kept the old, and the base files a restart would apply (`restartNeeded`); any other
  principal is refused `forbidden`. Pages, terminals and agent tools use the one object.
- **Restart needed** (decision "A base change answers restart needed"): `plugins.state.base` names the base files that
  differ from what runs, compared by content (§21, the reload loop, with its one latched exception): the app's `base`
  files and directories hashed at start, the server's own code (a best-effort static scan of its entry,
  `process.argv[1]`, bundled by esbuild with the server's conditions only to record what it reads, in the base child,
  killed at the close: the literal imports of the start script's graph, lazy ones included, never a computed `import(x)`
  or a loader's module; a static import of a file that does not resolve recorded as gone, any other unresolved import
  left out, a failed scan reported), and the bytes each base read (the page's, the terminal's, each worker kind's),
  compared once when the kit watches them and at every change. A base that did not build is recorded as never built (its
  entry with a hash no bytes have), so `base` names it until a restart builds it. `applyChanges` answers the rollout's
  result and `restartNeeded`, the base files changed (in order, after the apply's verify: every save completed before the
  call counts); nothing is rebuilt or restarted live. An apply during the start's recording (before `app.baseWatched`
  settled) waits for it, bounded by its context and the close, so its answer covers the code the start records; once its
  rollout ran it never rejects (its base answer is what its own verify found). The bases'
  records and the scan are added after the start, off its path (`app.baseWatched`; until it settles `base` is not known,
  an empty list may mean "not compared yet"; the close does not wait for it): the server answers meanwhile. The latched
  exception covers the window between Node loading the server's modules and the scan reading them; an edit whose
  timestamps do not show it (a coarse or skewed file system clock) goes unseen there. The page's and the terminal's base
  resolve packages with the server process's conditions (`--conditions`/`-C` of its flags and `NODE_OPTIONS`), or the
  app's `web.conditions`/`tui.conditions`; a worker kind's with its own `execArgv`.
- **Startup cost:** `startServer` resolves once the server listens; nothing it built is kept between starts (owner
  decision "A"). The web and terminal base bundles and each worker kind's worker base are built right after the listen,
  at once, from the files as they are then (`app.basesBuilt` settles once every build ended): a page request (the page,
  the surface's files, its `base` hash, a launcher's start) waits for its surface's build, a worker start for its
  kind's. A base that fails to build is reported (`AppError` `base_build`) and fails only what needs it: the page and
  the surface's files answer 503, the kind's workers fail their start; the server runs on, and a restart builds again.
  An Apply waiting at a surface's step for its initial build stops when its context is aborted (the build goes on: it
  is shared). The kit's close first ends its own work, the context its surfaces were made with and its scan runs in: a
  surface's build under way and the scan stop, their children killed, before HTTP drains the requests, so a request
  waiting for a stalled build answers 503 and the close does not wait for it. The scan of the server's own code runs after the builds. Workers are forked with
  `NODE_COMPILE_CACHE=<dataDir>/cache/node`, and each kind's worker base is written to
  `<dataDir>/cache/workers/<kind>/` at its first fork (emptied first, removed at close), only while the start holds the
  data directory's lock: a build that ends after its start closed writes nothing. The path stays the same, so Node's compile
  cache knows the files (about 18 ms of the first worker's start). The server's own process must get
  `NODE_COMPILE_CACHE` from its supervisor or start command (its modules load before the kit runs). A minimal server's
  `startServer` takes about 30 ms; example 53's about 40 ms, its first worker answering about 320 ms after the start
  began (was about 560 ms with the builds on the start's path); Node's loading of Chord's source before the start script
  (about 390 ms, about 110 ms with a warm compile cache) is the remaining cost.

### Web and TUI (slice 11)

Decision "Slice 11's points", "Slice 11, P3" to "P9", and "Tutorial gaps" (1) (page state).

- `chord/surfaces` serves the client surfaces (web and terminal) from the server; `chord/web` is a page's client host
  with its connection loop (p2's `keepConnected`), loading and applying the plugins' web facets. A base bundle per
  client kind built on the server from the app's entry (content-hashed; packages resolved with the server process's
  conditions unless the app gives its own, so a page runs the Chord source the server runs; the fonts, images and
  WebAssembly its stylesheets name are files under `assets/`, named by their content; a page's is an ES module, each
  literal `import("…")` in it a lazy chunk under `lazy/` named by its content, fetched once at its first call and
  sharing the script's modules through shared chunks the page preloads, its inputs recorded with the rest (an edit is
  base code: restart needed), a fully dynamic `import(x)` or one of a file that does not resolve a build error naming
  its file, in a package the base imports too, a template or conditional target every file it matches (decision "Lazy
  page modules"); built in the base child, which a surface's `close()` or its context's abort kills, or taken from a
  harness's build memo: decision "A build memo for test harnesses", a base kept for a test process's life by its
  request, under the harness's contract that the checkout does not change meanwhile; the same memo keeps worker bases); at page load the kind's
  current plugin set as one combined file named by its hash, later changed plugins one script each, each a script that
  registers itself (no eval); new scripts apply in place (`host.reload` in the page), their stylesheets (named by their
  content) loaded before and each plugin left with the stylesheet of the code it runs; pages learn of them through an
  object the web component serves (`WebScripts`, version 2; `TuiScripts` for terminals), whose state says where the
  scripts stand: `{ kind: "building" }` until the surface's first set, then `{ kind: "built", set }`; the surface's
  local object follows the build's state (`self.follow`), so nothing is pushed and a client holding it during the build
  gets the first set when it lands; a page reloads when it sees another base (after the server's restart). A client starts without its
  server (a page renders offline, a service worker's kept page): it follows the scripts object in the background and
  applies the set shown when following begins as well as later ones. The web surface answers where a position a page's
  stack names in a published file of its last few sets is in its plugin's sources (`pagePosition`, read only: a
  plugin's own script through its inline map, the combined file through the part holding the line; decision "Page
  positions in published scripts"), so an app reports a page's errors at its plugins' files and lines.
- **The connection loop** (`surfaces/connection.ts`, decision "Slice 11, P6"; the same loop in a page and a terminal's
  sandbox, its clock, timers and wakes given): after a drop it reconnects after 250 ms doubling to 5 s (reset by a
  connection open 10 s; the longest pause while the device is offline), at once on a wake (visible again, back online,
  restored from the back/forward cache, a network change) and for the first drop after a wake (the socket that was
  away); on a wake it replaces an open socket silent past the server's pings (25 s) once its next ping is overdue (at
  least 1 s, for frames held while frozen); it gives up a socket not open after 20 s. After a close it asks the app's
  `canRetry` beside the next attempt, never before it (a page's check asks the server's base over HTTP: seconds on a
  network just woken), one question at a time (closes while one is open ask nothing more); a "no" stops the loop, and
  an attempt it ends is reported `waiting`. A client asks the server's base there: another one stops the loop, then
  calls `outdated` (a page reloads). States: `connecting`, `connected` (the socket opened), `waiting`.
- An app with an HTTP stack of its own (p2) serves the surface's files itself (`webSurface({ routes: false, ... }, context)`:
  the surface contributes no `Http` routes and gives `file`, `pageAssets` and `base`); a page styling itself turns the
  kit's themes off (`startPage({ themes: false })`: no `Themes` provider, nothing written on `:root`); a page built
  offline and served elsewhere (p2's Cloud Brain page)
  is static (`startPage({ follow: false })`: its combined plugins only, no updates, never outdated); a server whose
  loader resolves packages through a tsconfig's `paths` (a source checkout without `dist/`) names it (`tsconfig`), and
  the base resolves through them too. Decision "Surfaces for an app with its own HTTP stack and styling".
- **Looks and themes** (decision "Looks and themes", 2026-11-02; `src/surfaces/`): a theme is data in one registry,
  `Themes` (version 1; `Theme`: `{ id, name, mode, colors, web?, tui? }`), with the base roles `accent`, `bg`, `fg`,
  `muted`, `error`, `warning`, `success` (apps add roles; a later role is a version bump mapping old entries from the
  fallback theme); plugins contribute themes, never the app's base CSS or components. A principal picks one dark and one
  light theme (`ThemeChoice`, remote on the server, a preference kept per the host's principal key like the locale
  choice), the system preference chooses between them; a page writes the active theme as CSS variables on `:root`
  (`--<role>`, its `web` extras), a terminal looks a role up (`terminalColor`: true colour or the nearest of 256).
  Plugins scope their CSS with CSS modules. A facet's stylesheet names each CSS module in its source map by its path
  relative to the plugin, as a script's map names its files, so the same files build the same stylesheet, and the same
  content-hashed name, in any checkout.
- `chord/react`: `HostProvider`, `useHold`, `useWatch`, `useRegistry(R)` (`R` may be `undefined`: no value; a value
  usable when the component renders is there in its first render, read with `host.usableRegistry`, one commit; otherwise
  it comes once usable, through `host.registry`; a value read for another registry or host is never shown after `R` or
  the host changes; a value lost later shows `undefined` and its recovery re-renders, §11), `useRefState`, `useEvents(member, listener)` (an event member subscribed while mounted, below
  "Channels"), and `usePageState(key, initial)`: `useState`'s pair kept by the page's host under a key, so a component
  remounted by a plugin reload (a new function) keeps it (§21, "UI on client hosts"), and `useSettled(value)`: the
  settle every Chord reader runs after a client reload (§21), for an app's own reader of a host value that may carry
  plugin code. `useWatch` of an ended or denied reference's member gives its last value (§7, "A reference that goes
  away"); `useLive` says it is gone. `useLive(ref)` (slice 15 §1.5): the reference while it is live, and while it loads
  again after it last settled live (a rebind for another `granted`, a link drop: the tools stay up, calls park; the
  reference's own history, not what a render read), `undefined` otherwise (no reference, its first load, failed or
  denied, ended); it re-renders when that changes and when its `granted` changes, so given members come and go in the
  same render as the grant (a held reference binds after the first render, an admission's other allowed value rebinds it
  while the component is mounted, §6). The terminal's is `TuiScope.live(ref)`, a reader. `useWatch(undefined)` and
  `useEvents(undefined, …)` do nothing.
- `chord/tui/launcher`: a Node client connecting with a token, always running the downloaded code (the app's terminal
  entry on `chord/tui`) in a sandbox (decision "The terminal's sandbox is a child process": a child process on pipes
  with an empty environment, `--permission` granting nothing and no SQLite; the builtin allowlist and a frozen
  substitute `process` inside; a bridge terminal; the trusted launcher outside, confirming copy, open and attach on its
  own prompt); a component scope (`hold`, `watch`, `registry` (a reader: a value usable now is read at once, so the
  first draw has it), `on` (an event member's listener), released on dispose,
  one `changed` callback for the
  app's redraw; `pageState(key, initial)`, the host's page state shared with `usePageState`; `optimistic(read, reduce?)`,
  a reader showing optimistic actions while their calls are pending, with `add` and `pending`, React's `useOptimistic`,
  §3), no pi-tui dependency.

### Messages and languages (built after slice 11)

Decision "Messages and languages in the app kit", refined in the build (2026-11-03). Text people read is rendered per
viewer, never by a server. The shared parts are in Chord's root (`src/surfaces/`, portable), `useMessages` in
`chord/react`, `scope.messages` in `chord/tui`, `lang` and `dir` in `chord/web`; the kit serves `Translations` on the
server, workers, pages and terminals and `LocaleChoice` on the server. Apps re-export what their plugins use.

```ts
// plugins/notes/messages.ts: one shared file every facet that renders imports
export const messages = defineMessages("notes", {
	en: { newNote: "New note", count: (n: number) => (n === 1 ? "1 note" : `${n} notes`), saved: (title: string, at: string) => `Saved "${title}" at ${formatTime(at)}` },
	de: { newNote: "Neue Notiz", count: (n) => `${n} Notizen`, saved: (title, at) => `„${title}“ um ${formatTime(at)} gespeichert` },
});
// plugins/notes/web.tsx
const { t, locale } = useMessages(messages);                 // re-renders on a locale or translation change
self.contribute(Translations, messages.translations);        // in the facet: the plugin's own catalogs
// plugins/notes/worker.ts: a message as data (state member `notice: union([MessageSchema, nul()])`)
draft.notice = messages.message("saved", note.title, note.at);   // { namespace: "notes", key: "saved", params }
// any client: t.render(notes.notice.value)
```

- **Messages in code:** `defineMessages(namespace, catalogs)` (a namespace is a name like a type's; catalog keys are
  language tags, canonicalized) returns `t`, typed by the first catalog: the others take their functions' parameter
  types from it, and a missing key, an unknown one or a wrong argument is a type error (when only strings differ,
  TypeScript may report a missing key at the first catalog's line). Values are strings or functions; `formatTime(at,
  options?)` (a `Date`, milliseconds or an ISO string; `timeStyle: "short"` by default) and `formatNumber(value,
  options?)` use `Intl` with the locale being rendered, the platform's outside a render. A language keeps one formatter
  per options object (ERNDL-1320; a `WeakMap` by the options object inside the `WeakMap` by the language, the defaults
  constants kept the same way): a formatter costs about 34 µs, a format about 1 µs, so callers declare their options
  once as a constant (`const WRITTEN = { dateStyle: "medium", timeStyle: "short" }`), and options that vary with a
  message's params (a currency) as one constant per variant; an inline literal is a new formatter per call, collected
  with the literal (about 7 µs more than before the cache: its `WeakMap` entry, accepted). Outside a render nothing is
  kept (no hot path, and the platform's default locale can change, a browser's).
- **`t` is per host** (refinement (3)): `useMessages(t)` returns `{ t, locale }` bound to the `HostProvider`'s host,
  `scope.messages(t)` a `t` bound to the scope's: both read the host's language at each call (`t.reading(read)`, a `t`
  reading the language `read` returns), so one kept past a change renders the current language and keeps none (§21, "UI
  on client hosts"); `useMessages` gives a new `t` with each language (memoized children see the change),
  `scope.messages` calls `changed`; `t.in(language)` binds to any `Language`. The plain `t(key, ...args)` renders in the
  language of the render under way (a **render scope**: synchronous, set while a bound `t` calls a message function, so
  a nested plain `t` or `formatTime` follows it), and outside one in the first catalog (servers, tests, logs). No
  module-level current language: one process runs many hosts, and a server renders per recipient.
- **Rendering a key:** down the language's chain (`pt-BR`, `pt`): the host's `Translations` catalog for the namespace
  and locale, else the plugin's own; else the first catalog. Each key found further down is reported (`fallback`), a
  contributed message that throws is reported (`failed`, naming its plugin) and the chain goes on (use sites guard
  contributions, §17).
- **A message of any namespace** (ERNDL-1320): a page renders other plugins' messages (a denial's, a tick's label, an
  author line) with `renderMessage(message, language)`: the bound `t.render` over the declaration the namespace's
  `defineMessages` made (its own catalogs and its first, `MessagesSource`), which its first entry in `t.translations`
  carries (`declaration`) and the host's index keeps (`TranslationIndex.own`). The same function with the same object,
  so it renders exactly as the plugin's `t.in(language).render` does (the chain, the fallbacks, own keys only, every
  function inside the language's render scope, the reports). A namespace the host has no declaration of shows the key,
  reported `unknown`: a plugin whose messages others show (a denial, a tick's label, data in state) contributes
  `t.translations` from a facet on every client kind that shows them, even one that renders nothing else there.
  `renderMessage` takes a `Language`: before its host follows one (`hostLanguage` is `undefined` until the follower
  starts) the caller shows the key.
- **Translations** (refinements (1), (2)): a registry (`chord.translations`, version 1) whose contribution is a list of
  `{ namespace, locale, messages, override?, declaration? }` (a contributor contributes once per registry, and one
  translation plugin translates several namespaces). A plugin's own catalogs are its built-in contributions literally:
  each rendering facet contributes `t.translations`, so the registry knows every locale offered (for the device default
  and a settings list), and the first entry carries the namespace's declaration (`declaration`, set by `defineMessages`
  on the first catalog's entry by position, never by a translation); `t` still renders its own catalogs if a facet
  forgot. The composed `TranslationIndex` keeps one catalog per namespace and canonical locale: the first by plugin name
  wins and the other is reported (`registry_conflict`), `override: true` wins over a catalog without it; an invalid
  locale is left out, reported; `own` keeps each namespace's declaration with its plugin, as the entry carried it, in
  the one pass over the table (the first by plugin name; a second is reported `registry_conflict`; an override, also one
  in the plugin's own contribution, never touches it); `locales` lists every locale offered. Catalogs may be partial
  (`MessagesOf<typeof t>` is the full shape a translation fills); contributions are per host, so a translation plugin
  keeps them in a shared file and contributes them from each facet that renders. Catalogs never cross links.
- **The locale:** `LocaleChoice` (remote on the server, params `{}`, per principal: `pick`, a language tag of at most 35
  characters or `null`, and `choose`), kept like the theme choice: both are a **preference** (`preferenceContract`,
  `preferenceFacet`: one persisted document of picks by the serving host's principal key, `host.principalKey`, the last
  10,000 choosers; ERNDL-1320: an app whose key leaves a principal's sign-in out keeps one pick per person on all their
  devices, in one slot). A pick is stored under `~` and the key: no stored key is an array index, which an object would
  list first and so evict first whatever its age (`"42"`). Picks stored before (under the bare canonical JSON) are never
  read again, so every app's picks reset once with this change, and age out under the bound. A client's
  `followActiveLanguage(host, preferred, changed, report, ctx)` resolves the locale: the pick when a catalog offers it
  (or a base, or another region of its language written in the same script: `zh-Hant` for `zh-TW`, never `zh-Hans`),
  else the first of the device's languages offered (`navigator.languages`
  on a page, followed on `languagechange`; the system locale in the terminal: the launcher's `locales`, by default
  `LANGUAGE`, `LC_ALL`, `LC_MESSAGES`, `LANG`, then `Intl`'s, passed in the bridge's start), else English (the source of
  truth), else the first offered. The result, a `Language` (`{ locale, formats, dir, chain, translations, report }`;
  `formats` the device's own tag of the locale's language and script, in which dates and numbers are formatted (`en-IN`
  for English texts on an Indian device), else the locale; `dir` from the locale's likely script), is the host's page state under `chord.language`, which `useMessages` and `scope.messages`
  follow; it changes only when the locale or the index does, nothing reloads. The follower keeps no index of its own:
  when `Translations` loses its value (its provider went, or a reload retired its composition and the next one throws)
  the language falls back to no translations until the registry has one again (§17). A page writes `lang` and `dir`
  on its root element. Reports go to the client's `onError` once each (`{ kind: "messages", report }`).
- **Messages as data:** `t.message(key, ...args)` returns `MessageData<"notes", "saved">` (`{ namespace, key, params }`;
  `Message` is the link protocol's), only for keys whose arguments are JSON scalars (`MessageParam`), so a `Date`
  argument does not compile. A contract member uses `MessageSchema` (any namespace and key). Both live in the kernel's
  `data` since slice 15 (a denial carries one, §6), re-exported by `surfaces`. `t.render(message)`
  refuses another literal namespace at the type level and checks at runtime what crossed a link: another namespace, a
  key the first catalog lacks or params that are no list show the key (reported `unknown`), a message that throws on
  its params shows the key (reported `failed`). Prompts, model output, logs and error codes are never translated.

### Channels

WebSocket byte channels with acknowledged windows, separate from object links, wait for a second user after the
terminals (slice 10 D6); they would be built on top of plugin sockets. Game-like traffic (positions, cursors, samples
interpolated by their own timeline) is events (section 11, decision "Events: fire-and-forget members"): lossy JSON
values over the object links, subscribed in React with `useEvents(member, listener)` (subscribed while mounted, the
latest committed listener called: updated in a layout effect, so an event delivered between a render's commit and its
passive effects reaches that render's listener) and in a terminal with `TuiScope.on(member, listener)` (stopped on dispose); inputs go up as
calls through the client's own latest-only outbox. A WebSocket is TCP: one lost packet stalls everything behind it
for a round trip; WebTransport datagrams are the later path.

### Chunked transfers

Large byte transfers are chunked by the owning object: `begin`, `append({ upload, offset, bytes })`, `finish`,
`read({ id, offset, length })`, about 1 MiB per chunk. The awaited `append` is the backpressure; after a drop the
writer asks for the stored offset and resumes; unfinished uploads expire (the owner's routine). A helper wraps the
loop. Chord has no stream type (it would need its own rules for drops, cancellation, relays and restarts).

---

## 24. Durable integration and portability

### Durable

- Durable keeps importing today's Chord's `context`, `delta`, `json`, `output` and `sqlite`; `next/` imports the same
  modules, so `Context`, `Draft` and `JsonValue` are one type. Durable's conversation view, task graph and documents
  are `Watchable`s through Durable's watches (Durable's `WatchHandle` now lives in Chord); Durable adopts and dispatches
  them synchronously inside the storage's commit (S1, W1; with `StoreStorage` that is the store's commit step), so a derive over a Durable view travels with it. This needs Durable to publish a commit when it adopts it (owner, 2026-10-26; a pi change, upstream first; explainer `durable-observers/`): inside `adopt`, its trackers, telemetry events and internal observers (view mounts, task graph, scheduler, submissions) run, and the host `observeCommits` observers are dispatched in one microtask queued before the observers, so they run before every wait the commit resolves and every abort it queues, but after the storage's synchronous step, never inside Chord's batch; host listeners and watch listeners have no order between them (owner, 2026-10-26). Durable's public primitive for adapters is a synchronous observer, `observeConversation`, `observeTaskGraph`, `observeDoc` (its `advance(call, ctx)` gets a `WatchCall` and runs inside `adopt`: record only, no awaits, no Session calls, no throws); `watchXXX` is built on it for app code. Chord's `self.follow(attach)` (slice 6b D9) is a source over it. Otherwise a derive over two Durable views computes between their frames of one commit. With `StoreStorage`, Durable's `adopt` runs inside the host's batch; the store knows nothing of Durable (no special cases) and needs only its step and flush to stay synchronous. Durable's
  state getters (`documentState`, `viewState`, `taskGraph()`) and the `replicatedState` family are removed (W14). Only
  plain data crosses between Durable and v2 objects.
- **The harness is an object in the core facet** (base code): a `Harness` `local` object with empty params, so host lifetime (it runs for the worker's whole life,
  whether or not anyone holds it) opens Durable paused with `self.open` during the barrier and gets model
  access and execution environments from registry entries, looked up at each use:

  ```ts
  const models = self.registry(HarnessModels);              // declared dependencies (slice 8 S3): activation waits
  const envs = self.registry(HarnessEnvironments);
  const extensions = self.registry(HarnessExtensions);
  const harness = self.open(async (context) => Harness.open(await StoreStorage.open(store, Harness.name, context), {
    models: () => models.value,                              // read at use
    env: (target) => envs.value(target.cwd),
    settings: () => currentSettings(),
    registry: registryReader(extensions, context),           // Durable's RegistryReader over the composed value (slice 8)
  }, context), (h, _reason, context) => h.close(context));
  ```

  Durable's `models` and `settings` accept functions (pi `7ec1f648e`). Durable opens with scheduling paused; base code
  calls `harness.resume()` after `await host.load(...)`; the worker connects to its parent first (W6), so host-lifetime
  stores can reference server types during the barrier; requests arriving during `load` park like any call to a
  loading object (refines R17). A missing tool gives its call an error result the model sees; a missing model makes the generation
  report "model unavailable" and wait (not fail) until a model contribution appears; a task whose definition is missing
  stays blocked (`missing_task`) until the plugin is installed or the task is aborted, as Durable does.
- **Durable's views from other objects** (slice 8 §5): the harness object contributes its `Native<Harness>` to a
  registry of p3's; another object declares that registry (`self.registry`), wakes on it (`self.retryOn`) and follows
  a view over its value (`self.follow(harness, (open, observer, ctx) => open.durable.observeConversation(id,
  observer, ctx))`, decision "A follow re-attaches over a changing source", ERNDL-1191). A Session close ends
  Durable's synchronous observers `failed` ("session closed"; decision "Slice 8 S1"; app watches still end `ended`);
  a reload withdraws the old Harness first, so that end is an old attachment's and ignored, and the next Harness's
  view arrives as one replacement (`[["r", view]]`, after what it committed while it attached): nothing fails. A
  failure of the Harness still given fails the member (`follow_failed`), retried after a backoff or with the next
  Harness; the object stays live. While no Harness is given the member keeps its last view. A failed first
  attachment fails the object `transient` as any activation's: `self.retryOn(harness)` wakes it on the next Harness
  (without it, it waits for its backoff). `registryReader`'s listener runs inside Chord's batch: it only wakes
  Durable's scheduler (a Chord call there throws `invalid/reentrant`). A followed source keeps of an attachment only
  its `detach` (`FollowAttachment.detach: (this: void) => void`, called on its own), never the attachment: its first
  value goes once a later one replaced it, in both forms (decision "A followed source keeps only its attachment's
  detach", ERNDL-1289). The runtime keeps none either: Durable's mounts keep each observer's latest revision only, and
  an adapter between them (p3's transcript follower) keeps only Durable's detach.
- `HarnessModels` and `HarnessEnvironments` start with one contribution each, from the models and envs plugins'
  objects that own the natives; several providers or environment kinds are their `compose`. After a models reload
  the next request uses the new runtime; a running stream finishes on the old one.
- **Chord from Durable code (Q6):** tools, hooks and sections get Durable's `ToolExecutionApi` and a `Context`, never a
  Chord `ctx`. p3's core opens the harness with a base context holding the host under a typed key
  (`withContextValue(ChordHostKey, host, …)`); every phase context inherits it. A core helper opens a call scope from
  any Durable context: `chord(async (ctx) => …, context)` = `host.root(fn, context)` (host principal; attribution as
  data; references released when `fn` settles; slice 8 D3). No wrapping of
  tools and no p3 `defineTool`. Clients are never reachable this way (they are not addressable): a tool that needs the
  user goes through an owner's state, e.g. the Questions service (`apps/p2/docs/questions.md`): the model-facing
  `ask_user` tool and any other tool call `Questions.ask`/`wait`, tabs render the open questions and `answer` them.
  Documented with this example.
- **Code mode** (a plugin) keeps owning its `pi-codemode` sandbox; its tool entry looks up the current sandbox when
  `execute()` starts, so a call pinned by a phase before a reload (e.g. waiting in an approval hook) starts on the new
  sandbox; on `reload` and `close` its `close` detaches the old sandbox, returns at once and disposes of it when its
  scripts finish or after `closeTimeout` (30 s at most, R16, Q7); after a worker stop Durable replays as today.
- **Telemetry:** `HarnessOptions.telemetry`; submissions and tasks store an optional carrier (section 29).

### Portability

Adopted in the kernel: host = identity plus incarnation; the loader is an adapter; values independent of the
transport; durable state only in persisted documents. A Durable Object deployment
(`apps/p2/docs/research/chord-on-durable-objects.md`) would map a logical host to a DO, compose plugins at build time
(Workers forbid `eval`), replace the relaying tree with edge routing and use alarms for routines.

> **Decision needed: a Durable Object profile.** Problem: a DO can lose its memory while clients stay connected
> (hibernation); routines need wake-ups (one alarm per DO); links between DOs are RPC stubs. Hot reload is not needed
> there; plugin composition is. For later.

---

## 25. Apps: ownership and porting

- **Every thing has one owner, the smallest object it belongs to;** ownership nests; rules set at creation are written
  in the creating commit (Durable `createConversation` with `init`).
- **Core owners are always present;** a plugin owner may be missing (optional dependencies are registries owned by the
  dependent, section 7). Avoid a core god object: each core owner owns only what belongs to it.
- **Revocation of work in shared stores:** a store that runs work on behalf of a principal stores the grant (or device)
  as data with the work and reconciles from the grant owner's live grants (a routine aborts jobs, withdraws questions,
  drops queued input whose grant no longer exists); no revocation hook. The window between a revocation and the
  routine's run is accepted (R10): a step started in it still runs; there is always some window.
- **Reading without starting a worker** is plain pub/sub in an ordinary plugin: a host-lifetime object of its worker facet
  records the summary locally and publishes it to the plugin's server object (a method call from a routine on the source); clients read
  the server object, which never starts a worker; it keeps the latest value per session (a document if it must
  survive a server restart) and ignores reports from an older worker incarnation. **The caller's incarnation is
  stamped by Chord (R20):** a call arriving over a link carries the calling host's incarnation from the link handshake
  (`ctx.incarnation`, next to `ctx.principal`, not part of the principal or its key, so object identities do not
  change with restarts); nobody sends it as data and it cannot be forged. On relayed calls it is the **origin** host's
  incarnation (Q13, owner, 2026-10-21): the relay takes it from the link the hold came in on and sends it in
  the upstream `hold` (a client's value is ignored, like its principal); calls inherit their hold's (section 4). Session list, status, children, unread and
  artifact lists follow this.
- **Porting guideline:** what core enforces on data lives in a format core owns, written by the plugin that creates
  the data; a plugin's private document is read only by that plugin. Example: subagents mark one-shot and
  cwd-following child conversations in a core per-conversation policy document (`readOnly`, `followsSessionCwd`);
  chat and relocation read it; `ReadOnlyConversations` and `SessionCwdFollowers` go away.
- **p3 is built next to p2,** fully isolated (`apps/p3`, own data directory), without migrating p2 data; plugins are
  derived from the functionality map (`apps/p2/docs/p3-functions/`), not ported one to one.
- **Session lifecycle:** archive retires nothing (stops the worker, ends guest access, closes forwards); a session
  delete removes the whole session (tagged documents, the worker's databases, files, the catalog entry).

---

## 26. Decisions needed

Open, decided with the slice named or a concrete case (numbers kept stable; everything else is decided and folded into
this document):

| # | Topic | Section | When |
| --- | --- | --- | --- |
| 11 | where a flow lives | 20 | when login is ported |
| 14 | project plugins | 21 | own pass over `plugin-loading.md` |
| 16 | a Durable Object profile | 24 | when a DO target becomes concrete |
| 24 | a per-type drain override: a host option or fixed (no install watchdog: `reload` takes the app's context, decision "Slice 7b's open points" (4); a restart's old attempt is bounded by `reloadDrainTimeout`; a failing job `finish` backs off 1-60 s and blocks after five failures, decided) | 3 | if a real case needs it |
| 28 | Astra's circuit breaker (a hard transport-buffer cap plus a stall deadline); the heartbeat is built, the cap was never decided | 3 | if a real case needs it |

Apps (p3), from the functionality map, decided per domain when p3 is designed:

| # | Topic | Problem and options |
| --- | --- | --- |
| 17 | session files | one owner `SessionFiles {session}` on the server for uploads, sent-file snapshots and artifact versions (caps per kind, index readable without a worker, copy on clone/fork, delete with the session); proposed, sub-points: one preview limit, fork's artifact list, copying attachments into remote environments |
| 18 | session delete | per-session objects plus `SessionTag` plus a session directory, or owner hooks through a registry; search index per session or global plus a hook |
| 20 | connection pools | SSH connections to one environment exist four times: one owner with a pool, or per-use connections |
| 21 | config files with a single writer | settings, models and auth are watched by every process and written by two: one owner on the server, others follow its state |
| 22 | file formats as versioned interfaces | `envs.json`, downloads, uploads have no version: version them like documents, or keep each internal to one owner |
| 23 | the terminal host process | a detached process with its own code: part of the revision (reloaded or restarted with it) or deliberately outside |

---

## 27. Versions and adapters

| Surface | Version | On change |
| --- | --- | --- |
| object type | `version` plus contract fingerprint | every change bumps; forward evolution and `checkAccepts` (Q10); otherwise `contract_mismatch` |
| registry | `version` | `accepts` adapter on contributions |
| document | `version` plus schema fingerprint | pure `migrate`, on access; a schema change without a bump fails the object `broken` |
| job | `version` | `accepts` maps older args and results forwards (`finish`, `running`); the state document's own `migrate`; `blocked` without an adapter or for a newer version |
| native | none | the object restarts on reload |
| column set (slice 14) | none | checked by column name and type when a read opens, and again when its binding changes |
| named query (slice 14) | its contract's (the argument schemas are in the fingerprint) | as any member; edits and `accepts` for named queries are carry-over |
| ordered member (ERNDL-1317) | its contract's (row schema, key, effective order and direction in the fingerprint) | as any member; edits and `accepts` deferred with the named queries' ([ERNDL-1318 Chord: evolve and accepts edits for ordered and queries members](https://linear.app/earendil/issue/ERNDL-1318)) |
| `cached` member (ERNDL-1354) | its contract's (each cache's row schema, key and declared forms in the fingerprint) | as any member; `evolve` carries it over unchanged |
| admission (slice 14) | none on the wire | `evolve`'s `admission(schema)`; a reload's staging compares its fingerprint |
| Durable tasks and documents | `version` | Durable's `migrate` |
| link protocol | protocol version | refused; hosts update together |
| UI components, Chord and app APIs | none yet | exposed as they are; versioned with an SDK later |

**Contract evolution in code (Q10; implemented in `packages/chord/src/contracts/`, see its README):**

```ts
export const NotesV1 = remote("notes", { version: 1, params, hostAddress,
  state: { notes: arr(NoteV1) }, methods: { add: method(NoteV1, Id) }, ticks: { write: { gives: ["add"] } } });
export const NotesV2 = evolve(NotesV1, (e) =>
  e.state("notes", arr(NoteV2)).args("add", NoteV2).renameTick("write", "edit"));
tickMapping(NotesV2, 1);   // Map { "write" => ["edit"] }: a grant row written at v1 reads as today's tick

const accepted = checkAccepts(NotesV2, {
  1: { state: { notes: (current) => current.map(toV1) }, methods: { add: { args: (old) => toV2(old) } } },
});
```

- A history starts with a base written in full with an explicit version (`remote()` / `local()`; `local` has flat
  `members`). `evolve(prev, (e) => …)` always continues it with structured edits, the same for both kinds: `state`,
  `addState`, `removeState`, `args`, `result`, `method(name, args, result)`, `addMethod`, `removeMethod` (a removed
  member leaves every tick's `gives`; a new member is given by naming it in a tick edit of the same version), for a
  remote contract's ticks (D149, D153 Q3, Q4, Q7) `addTick(name, { label?, gives? })`, `removeTick(name)` (it leaves
  every `gives`), `renameTick(from, to)` (the same label and gives; ticks that gave it give the new name),
  `changeTick(name, { label?, gives? })` (a label alone keeps the fingerprint) and `splitTick(from, { to: { label?,
  gives? }, … })` (new names only, at least two; ticks that gave `from` give all of them), for a local contract's keyed
  members `keyed`, `addKeyed`, `removeKeyed` (slice 7b; owner,
  2026-10-26: keyed members' versions are mapped per key), for event members `event`, `addEvent`, `removeEvent`
  (decision "Events: fire-and-forget members"), and `addMembers({ state?, methods?, events? })`, a group of new
  members at once, each added and typed as its single add would be (a group a plugin spreads into a new declaration,
  such as p4's shared text, added to an existing one; decision "A group of members added at once"). Every version is materialized at declaration and fingerprinted at its first read (decision "A version's fingerprint
  at its first read"), so an old plugin's own copy of v1 computes the same fingerprint; no build step, no generated files, no hand-copied fingerprints. Edits compose in
  order, each checked against the draft as it stands; at the end of a version its ticks are checked against its
  members (every name exists, no cycle) and the names against the history (a name is a member or a tick, never both).
- **A member that becomes followed or plain** (`e.state("list", listOf(Note))`, `e.state("list", arr(Note))`;
  ERNDL-1242) is an edit, with a mapping like any changed state member (the identity when the shape stays): the provider
  reads each consumer's version from its hold, and a version where the member is plain keeps it subscribed. That
  version's promise is the member's value: its object follows the member for each such holder's life (a hold, bound or
  waiting, or a reference on the provider's host; section 11, "Object-level demand"), and the holder is hydrated (a
  hold's `bound`, a reference's `live`) only once the member has its first outcome, also when it joins an object whose
  member is paused. A hold's declared follow set (section 7) waits the same way only in its common case (the live
  instance at the object's own version and fingerprint); during a drain, a rollback or through a mapping it binds as a
  plain follow (ERNDL-1490 takes these up). No new base: unlike grants, following has no refusal per version.
- **Ticks across versions** (D149, D153; `contracts/ticks.ts`): `tickMapping(contract, fromVersion)` maps tick names
  written at an older version (a stored grant row, the things layer's) to the current version's: each tick of that
  version to the ticks it became (itself, its new name, a split's targets, `[]` when removed); a name the map lacks was
  no tick at that version (kept and ignored by its reader); `undefined` for a version the history lacks (newer than
  the code, or before a new base). A version records the step from the version before it (`VersionData.tickStep`,
  none when it added, removed, renamed and split no tick); an older version's map is composed from those steps on first
  use, from the nearest newer version already composed, and kept with the history (`contracts/images.ts`; each history
  its own, gone with it), so declaring a history composes nothing, a version without a step shares the next one's map,
  and a later lookup computes nothing. An older consumer's `granted` is read back through them (§7).
  Tick edits need no `accepts` mapping.
- **A new history base** (a params change, a member that becomes given or plain, also through a removal and a re-add:
  slice 15 §1.1, D153 Q2, because an older consumer's reference type says which members are always there) is a new
  `remote()`/`local()` with an explicit version and no accepts for older versions: old plugins get `contract_mismatch`
  and must update. Moving a member from one tick to another keeps it given and needs no base. The history records the
  answer per member of its published versions (`ContractData.given`): a member only an unpublished draft had (added
  and removed in one `evolve`) is new when a later version adds it. Contracts declared with variants before slice 15
  continue as such a base.
- **Mappings live with the provider,** never in the contract: the pure `checkAccepts(contract, accepts)` (called by
  the objects layer) requires, at type level and again at runtime, a mapping for every member that exists in the old
  version and changed or was removed since: changed state `(currentMember) => oldMember`, removed state `(current
  state) => oldMember` or `"refuse"` (the state the instance's caller was granted), `args: (old) => current`, `result: (current) => old`, removed methods
  `{ call }` or `"refuse"` (a changed one may take `{ call }` too; below), changed keyed members `(current document) => old document` or `"refuse"` (mapped per key
  for an older local consumer), removed keyed members `"refuse"`, changed event members `(current value) => old
  value` or `"refuse"` (section `events`, flat as every section: `{ 1: {
  events: { paddle: (current) => old } } }`; `"refuse"` refuses that version's binding, as a refused state
  member does). **Refusals are static per provider and version (slice 15 §8, (B)):** a version with any refused member
  is refused to every consumer, whatever its caller was granted; a consumer refused for a given member waits for a
  publication even if not granted it. A refused holder waits unbound (`failed { waiting, contract_mismatch }`,
  reported `unbound_long`, no holder, not in presence) until a publication fits it, as before slice 15. A restart's old
  attempt that refuses a version does not serve it meanwhile, a call that waited at the reload gate runs only if the new
  provider does not refuse its version, and a denial unbinds the holders of a version the provider no longer binds,
  as going live does); added members need nothing, and neither does a removed event member (the exception to the rule above:
  an older consumer binds and receives none of it; an event has no value to hydrate). No-op edits need identity
  mappings. Untyped JavaScript providers fail at declaration naming the member; unknown keys and wrong shapes are
  rejected. An older consumer gets each event mapped by its version's mapping, run once per emit per bound older
  version (the instance keeps one mapping per version while a reference of it is bound, dropped with the last one and
  at the instance's end); a mapping that throws drops that emit for that version only, reported once per failure
  episode (`event_mapping_failed { object, member, version, error }`), and is tried again at the next emit.
- **A replacement** (`{ call }`) serves an older version's method through the current API, on the provider's host for a
  caller on any host granted the old method (which methods a holder is granted: §7, "An older consumer's grant"; a
  removed one a tick gave: through a tick of the holder's version that gave it; a caller without it is refused
  `forbidden` before the replacement runs): `call(args, ctx, current)` gets the old arguments (checked against the old
  schema) and returns the old result; `current` is the object's current methods and state members as its factory
  returned them for the caller (the given ones it was granted; the attempt's own members, so a per-object replacement
  reaches its own object), typed by the current version, a given member optional:

  ```ts
  const MachineV2 = evolve(MachineV1, (e) => e.removeMethod("exec").addMethod("run", RunArgs, str()));
  host.serve(MachineV2, ({ id }) => ({ name: constant(id), run: (args, ctx) => runOn(id, args, ctx) }), {
    accepts: { 1: { methods: { exec: { call: (args, ctx, current) => current.run({ ...args, cwd: "~" }, ctx) } } } },
  });
  ```

  The replacement is the provider's own code: `current.run` is the factory's function, called directly, with no
  admission, argument check or call count of its own (the call's own grant check, of the old method, ran first). So
  the replacement passes its own `ctx` on, the handler's context the factory's methods run with: `current`'s methods
  take exactly the type of that `ctx` (a context of its own, `withCancel(ctx).context`, is a type error). The attempt
  keeps the members it exposed only when its provider has a replacement; they go with the attempt. A member not
  granted is absent (`undefined`), also one named like `Object.prototype`'s: the grant's projection inherits no
  `Object.prototype` fields (its prototype is shared, frozen and has no members).
- **The fingerprint** is a hash (`hash64`, portable, not a security boundary) of a schema-aware, data-only normal form
  (`NORMAL_FORM_VERSION`, tied to the protocol; each member a node of its kind: `{ state }` (`{ state, followed: true }`
  for a followed one), `{ args, result }`, `{ keyed }`, `{ event }`, so a contract without keyed, event or followed
  members keeps its fingerprint): annotations dropped only on schema nodes, `required`/`enum` sorted,
  union and intersection order kept (it is meaning: defaults), a whitelist of JSON Schema keywords, executable features
  rejected; bytes are a `{ type: "bytes" }` data marker. Schemas are deep-copied into a private history (never frozen; immutable by convention).
- **Schema helpers:** `str num int bool nul lit oneOf union obj arr map opt bytes unknown` and `type Static`; the state
  member marks `listOf(Row)` and `whileFollowed(schema)` (section 5).
- **Brands** (ERNDL-1537): `Brand<B, N>` is `B` (`string` or `number`) told apart by name `N` in the types only, and
  `str<T>()`, `int<T>()`, `num<T>()` take any subtype `T` of `string` or `number`: a `Brand` (`type WorkspaceId =
  Brand<string, "workspace">; const WorkspaceId = str<WorkspaceId>()`), another library's brand (Durable's ids:
  `int<EntryId>()`), or a literal union, which is the author's promise, not a check (`oneOf` checks). The schema is the
  plain one: the same JSON, the same check (bounds, patterns and defaults kept), the same normal form, so a contract, a
  table, a `json(...)` column or a document fingerprints as with the plain helper, and adding or changing a brand bumps
  no version. `Static` carries the type through params, state, methods, events, lists, columns, rows and query
  conditions, so a value of one brand where another belongs is a type error: a key object takes each key column's
  own type, and `eq`, `ne`, `lt`, `lte`, `gt`, `gte` and `inArray` infer from the column alone (`NoInfer` on the value),
  so a parent brand, another brand or a plain string where a branded column is compared is refused and a sub-brand
  passes; compare as the wider type by naming it (`inArray<ThingId>(r.machine, things)`). A brand's
  names are keys of one type-level tag record, so brands stack: `WorkspaceId & Brand<string, "session">` is both (a
  sub-brand: it passes as a `WorkspaceId`, not the reverse). A brand is a promise, not a check: nothing tells a branded
  value apart at run time, so an app makes each brand's values in one place, with one cast, and reads the rest back
  typed through its schemas. The branded overload is each helper's last, so `ReturnType<typeof str>` names it: name
  `StringSchema`, `IntegerSchema` or `NumberSchema` instead (each with an optional type parameter).
- Chord wraps state mappings as a derive and diffs per object and version (section 22); members an old consumer does not know do
  not appear.
---

## 28. Building: slices

Chord v2 is built in vertical slices; the plan, the feature map (every feature of this document assigned to the slice
that builds it) and the carry-over of deferred obligations are in `slices.md`. Slice specs (`slice-N.md`) stay as the
history of how each slice was specified; this document states the current rules. The first layered build (kernel steps
1-6) was deleted on 2026-10-22 and survives only in git history. Done in pi: `pi-telemetry` (propagation, links,
metrics, the store interface, the renderer), `chord/context` (`Context.telemetry`), pi-ai and Durable telemetry,
`chord/telemetry-sqlite` (section 29), Chord's shared `Watch`/`NativeWatch`/`PendingOps`, Delta's `appendText`.

**Rules for every slice** (owner, 2026-10-22): the code follows the root `AGENTS.md` section "Chord v2 Code Style";
one test file per source file, one `describe` per mechanism, the spec's test list case by case; cost guards through the
in-memory telemetry adapter (section 30); GC tests for every cache and binding; one or more runnable examples
(`packages/chord/test/examples/NN-topic.ts`); hot-path slices add a light benchmark script
(`test/bench/`, by hand) with results in `benchmarks.md`; `npm run check` and the slice's tests before reporting.
Caches are `WeakMap`s keyed by their owner; no module-level strong caches; no hot-path work no decision asked for. The
function doing counted work counts it through its context; call sites never count for others; plain totals without
site labels.

**Testing the core:** every slice spec contains an explicit test list, one group per mechanism with its edge cases,
tested individually and exhaustively: activation and parked dependencies (the dependency model: unbound requests, waits without timers, wakes on every
change, retry passing on, a dependency failing while live, cycles, the start barrier's first outcomes), revocation over running jobs (R11), compatibility (R6), params
and arguments for every caller (R7), migration results and old calls on migrated documents (R8, R15), flow control
(the window per origin, folding, relays forwarding and returning acks), the incarnation fence (R20), the harness start
after the barrier (R17), native restart patterns (R16), and W1's publication list (a throwing derive, a chain A→B→C
where B throws, two owners alternating with a derive over both, reentrancy, a watch started after 150 frames, stop
during a running call, a retire with a derive over it, a reload during a routine call, GC counts of retained
revisions).

---

## 29. Telemetry

Chord reports traces, events and metrics through `@earendil-works/pi-telemetry`; one adapter per host
(`createHost({ telemetry })`, NOOP by default) decides sampling, buffering, export and filtering.

- **Types:** the adapter is a `TelemetryContext` (`startSpan` plus optional readonly `metrics` and `propagation`
  capabilities); only hosts hold it, to start roots. `Context.telemetry` is always a `TelemetrySpan` (the NOOP span by
  default); every span carries its adapter's `metrics` and `propagation`, so code with a context can record metrics
  and inject carriers. `withTelemetry(span, context)`, `traceIn(options, fn, context)` (context last; pi change with S1); `value()` and keys stay.
  `Ctx` extends `Context`, so `ctx.telemetry` is the current span; app values such as the principal stay out of
  Durable's context. `ctx.trace(name, attributes, fn)` creates a child span and gives `fn` a child `ctx`.
- **Adapters trust typed inputs:** no validation of malformed caller values and no try/catch around recording; only
  carriers from another process are checked (keys present, strings), else the root. Callers never protect themselves
  against broken adapters.
- **Across links:** `call` and `hold` carry the caller's carrier as a bounded header field (section 22); the provider
  extracts it and runs the method under it; relays add a `chord.relay` span.

  ```
  chord.call Notes.add            [tab A]
  └─ chord.relay                  [server]
     └─ chord.method Notes.add    [session:S1] principal=guest
        · event chord.commit docs=2 ops=5
  ```

- **Shared work** (one activation for several getters, a worker start, a remote object's hold shared by references,
  §7) is its own root span linked to its first trigger; each waiting span links to it. Routine runs, job runs, eviction, backoff retries and background closes are
  root spans linked to their trigger where one exists.
- **Tiers:** spans for calls, methods, relays, holds, activations, opens, closes, loads, revocations, resolves, routine
  runs and job runs; events for commits inside methods, retries and parking; metrics for state messages, WebSocket
  bytes, commit durations, in-flight calls, active holds, open links, park durations and backpressure waits. IDs are
  attributes of spans, never of metrics.
- **Nothing is measured or walked for telemetry:** only sizes the code already has. Errors carry a fixed category and
  a message truncated to 500 characters; cancelling is not an error.
- **A typed telemetry schema** ships with Chord, as pi-ai (`AI_TELEMETRY_SCHEMA`) and Durable
  (`DURABLE_TELEMETRY_SCHEMA`) have; call sites that only have a context use the generic `addEvent`.
- **Storage and reading:** `@earendil-works/chord/telemetry-sqlite` over `chord/sqlite` (Node and Cloudflare): one
  row per settled span (events and links inline), metrics aggregated per series per 10 s, a 1 s batched flush with
  retention (7 days), a bounded queue (dropped and counted). The shared read interface `TelemetryStore` (Jaeger
  style): `findTraces` (name, attributes, errors, time window, limit, cursor) returns complete traces, `getTrace`,
  `findMetrics`. Spans carry global ids and a trace id; links carry trace and span id. One renderer
  (`pi-telemetry/render`) prints links and never follows them. A web trace viewer in the playground reads the store.
- **Durable** (done): submit and phase spans, stored carriers on submissions and tasks (`TaskOptions.trace`, creation
  links), events after commit, report events; pi-ai emits `pi.ai.request`/`pi.ai.poll` from one observer in
  `lazyStream`. Persisted Chord jobs store their start carrier. A worker's Harness gets its host's adapter
  (`HarnessOptions.telemetry`) and a method that submits input passes its `ctx` (its `telemetry` the `chord.method`
  span), so `pi.durable.submit` links to it and starts its own trace, as decided.

**Built (slice 9, `slice-9.md`; `src/telemetry.ts`):**

- **The schema:** `CHORD_TELEMETRY_SCHEMA` (root export, `defineTelemetrySchema`) declares every span, event and metric
  Chord records with its attributes; the cost counters (`chord.data.*`, `chord.link.*`, `chord.store.*`,
  `chord.query.runs`, `chord.query.probes`, `chord.query.skips`, `chord.query.rows` (rows returned to Chord: output,
  not what the backend scanned), `chord.cache.loaded`, `chord.cache.read_back`, `chord.cache.splices`,
  `chord.cache.bytes_moved` (cached tables, ERNDL-1354), `chord.cycle.visits`, `chord.follow.attaches`,
  `chord.derive.*`, `chord.registry.*`, `chord.contract.adapts`) are recorded
  through it (`chordMetrics(metrics)`: typed instruments made once per adapter's metrics object and name, a `WeakMap`;
  the NOOP metrics share one set). Ids (object labels, run ids, address keys) are span attributes only.
- **Spans:** `chord.call` (a consumer's call of a remote member, until its reply), `chord.method` (a provider running a
  method: under the call's carrier over a link, the caller's span on the same host; in `Attempt.call`, so local and
  remote calls alike), `chord.relay` (a relayed hold until it is held upstream, a relayed call until its reply is
  forwarded; the member is `hold` or `#<index>`: a relay never knows names), `chord.hold` (a remote object's hold
  until its first `bound` or failure: shared work, a root on the host's adapter whatever its first getter's context,
  linked to that getter's span when traced; a joining getter links to it while it is open; its carrier rides on the reference's first hold only: a re-hold after a reconnect
  is a fresh `chord.hold` root of the host's adapter linked to the first, and a relay's re-hold upstream after a drop a
  fresh `chord.relay` root linked to its first, so a page kept open for days never adds children under a span long
  ended), `chord.activate`,
  `chord.open` (under the activation), `chord.close` (a root), `chord.load`, `chord.reload` (a `chord.reload.fate`
  event per object), `chord.resolve`, `chord.revoke` (recorded after the synchronous revocation, its `count`),
  `chord.routine` (a root per call), `chord.job` (`intent` under the starter, `run` and `finish` under the start's
  carrier), `chord.http`. Every span Chord starts, `ctx.trace`'s too, names the host that recorded it: `chord.host`, the
  host's address key (`list|groceries`, `server`), `client` without an address, capped like the other attributes (a
  viewer tells hosts apart by it, never by a store's span ids). Outcomes are attributes; a failure is `status: "error"` with a fixed category (`call_failed`,
  `method_failed`, `relay_failed`, `hold_failed`, `activation_failed`, `open_failed`, `close_failed`, `load_failed`,
  `reload_failed`, `resolve_failed`, `routine_failed`, `job_failed`, `http_failed` for a status of 500 or more,
  `trace_failed`) and the message cut at 500 characters; a cancel (the caller's signal, `aborted`, an open its attempt
  abandoned) sets status ok explicitly (an adapter marks a span failed when its callback throws). String attributes a
  peer chose (an object's label with its params key, an address key, a principal's kind, names from the wire) are cut
  at 256 characters: stores keep them for days.
- **Admissions** (slice 14): a decision is an event `chord.admit { outcome }` (`allow`, `deny`) of the admitted
  attempt's activation span, a route's of its hold's `chord.relay` (or `chord.hold`) span.
- **Activations:** one span per attempt on the host's adapter, linked to the object's first trigger (the span that
  created it, or a hold's carrier), a retry's to the attempt before it; it ends `live`, `failed` (a transient failure's
  backoff a `chord.retry` event) or `ended`, or `parked` with a `chord.park { cause }` event, and a parked attempt's own
  steps resume in a new span linked to the parked one (spans stay short); one that fails or ends while still parked
  records it in a short span linked to the parked one. A getter binding to an object while it
  activates links its span to the activation (shared work); a route's first hold links to its resolve and back.
- **Parents across processes are carriers, not spans:** a settled span starts no recorded children, so whatever runs
  later under work that has ended (a job's run and finish, a re-hold) goes through a carrier extracted with the host's
  adapter. Every job run keeps its start's carrier (a persisted one stores it): a run resumed in a new attempt or
  process stays in its trace.
- **`ctx.trace`** gives `fn` a child of the same kind (a job run's keeps `jobId` and `state`), and a synchronous throw of
  `fn` rejects whether or not anything records: recording changes nothing `fn` sees but its span.
- **Routines:** each call's span links to the span of the commit that changed its source when the watch frame's
  context names one (the newest folded frame's; the first call, with the current value, has none), and a call that
  threw carries its backoff as a `chord.retry` event.
- **Cost (§30):** a span site checks `untraced(parent)` (the parent starts spans as the NOOP context does: no adapter can
  record) and then
  starts no span, builds no attribute object and injects no carrier; with the NOOP adapter a call over a link is within
  noise of the code before slice 9 (`benchmarks.md`). A recording host's call costs its spans (`OpenSpan`, a span kept
  open until its work's promise settles).
- **Events and metrics:** `chord.commit { documents, ops, rows, duration }` on the span of the context a transaction
  ran under (a method, a routine, a job phase, an HTTP request), only for a commit that changed something; `rows` is the
  table rows its writes changed, as the commit step already counts them (a `put` one, an update or delete the rows its
  statement changed; nothing is measured for it); the host-wide
  metrics go to the host's adapter (`host.metrics`), not to a context: `chord.link.bytes { direction }` (every encoded
  message of the host's links), `chord.link.state_messages`, `chord.commit.duration`, `chord.calls.in_flight`,
  `chord.holds.active`, `chord.links.open`, `chord.links.closed { reason }`, `chord.park.duration`, `chord.backpressure.wait`, and the events' (decision
  "Events: fire-and-forget members"; an emit takes no context): `chord.events.emitted` (values emitted),
  `chord.events.sent` (entries sent, one per hold), `chord.events.dropped { reason: "window" | "too_large" | "mapping" }`
  (entries dropped; a mapping's one per emit and version) and `chord.events.encodes` (value encodes), nothing measured
  or walked for them. The cost counters still
  count through the context of the work; a host with an adapter gives its links' and root scopes' work, when the app
  passed a context without a span (`BACKGROUND_CONTEXT`, as the kit does), a span that records nothing but carries the
  adapter's metrics (`countingOnly`), so they reach the adapter in an app too.
- **Components:** `createHttp({ telemetry })` makes each routed request a `chord.http` root (method, route pattern,
  status; never the path), its scope's `ctx` under it; a W3C `traceparent` (with its `tracestate`) is extracted (as the
  carrier `{ traceparent, tracestate }`) only from a request a contributed relay verified, each header at most 256 and
  512 characters of printable ASCII (else ignored). A verified relay vouches for the proxy, not the browser behind it:
  an app's proxy must strip `traceparent` and `tracestate` from browsers' requests (or set its own), or a browser
  chooses the trace its requests join. `startServer({ telemetry })` passes the store to its host and HTTP and serves
  the ingest objects; workers and recording pages send it their spans (below). The SQLite store orders spans of one
  microsecond as their recorder started them (by start time, then id length and id).
- **Span times (after slice 9):** a span's start is `telemetryNow()` (pi-telemetry): wall-clock milliseconds at
  microsecond resolution from `performance.now()` anchored to the wall clock, anchored anew when the two part by more
  than 10 ms (a clock set, a sleep the monotonic clock did not count); its end and its events' times are the monotonic
  clock's from there. The in-memory adapter and the SQLite store share it, and `renderTrace` prints lengths to the
  microsecond. The SQLite store keeps span times in whole microseconds (`started_us`, `ended_us`): store version 2, to
  which a recorder migrates a version 1 file in place (its rows' milliseconds multiplied), since several processes
  share one file and a new store version would strand the rows already there.
- **The server is the one place telemetry is stored** (decisions "Telemetry from browser pages", "The server is the
  one place telemetry is stored", "Who a span was for"; `src/telemetry-ingest/`, exported as
  `@earendil-works/chord/telemetry-ingest` for an app with its own hosts): the server's store is the only
  writer of its file. Pages and workers record with Chord's in-memory `TelemetryRecorder` (the SQLite store records
  with it too: one carrier format, one bounded queue of settled spans and metric aggregates per 10 s) and send finished
  spans in batches over the link they already have to the server's `PageTelemetry` and `WorkerTelemetry`
  (`ingest(batch)`), served by the kit when `startServer` has a telemetry store (`TelemetryContext` with the store's
  `ingest`). A worker sends every second (and its last spans and partial metrics when it closes), written as they are,
  stamped with its host (`chord.host`: its address key, known from the principal its link stamps). A page records
  when `startPage({ telemetry: true })` and sends spans only, every 3 s and when hidden, if the app admits its
  principal (`telemetryIngestFacet({ admit(principal) })`, a refused page's hold fails `forbidden`: the per-page budget
  bounds one page, not one principal, who may open many; the kit admits every signed-in page); the server treats it as
  untrusted: the batch schema bounds everything (100 spans; names 128 characters; 32 attributes, keys 64, values 256
  characters or numbers or booleans; 16 events; 8 links; error messages 500; ids printable ASCII; no control
  characters anywhere), a span counts only when its id, trace and parent are under the page's own prefix
  (`browser:<its host's incarnation>:`, so it neither writes into another sender's trace nor poses as a server span),
  1,200 spans per page and minute (past it dropped, counted in the answer), each marked `chord.host: browser` and
  stamped with the principal attributes of its link (the hook called per span), the page's own `chord.*` attributes
  dropped, so a page never claims a host or a principal. The store writes ingested spans
  with `INSERT OR IGNORE`: a stored span is never replaced. The ingest objects' calls start no `chord.method`
  (`ServeOptions.untraced`): a span per batch would be telemetry about telemetry. A trace of a page's own starts with
  `host.root(fn, ctx, { trace: { name, attributes } })`, a root span of the host's adapter (`trace_failed` on a throw).
  A viewer clamps a page's spans against the server spans under them (the page's clock may be off).
- **Who a span was for:** `chord.method` and `chord.call` record their principal's attributes: by default
  `chord.principal`, its principal key (capped); a host's `principalAttributes(principal)` hook replaces them (none,
  the key, more: a user's name the app resolves; `{}` records nothing). Chord calls it for every span it records with
  a principal and never when nothing records (the NOOP adapter), so it is synchronous and cheap; Chord caches none of
  its results, any caching is the hook's own; the kit passes `startServer`'s and `startWorker`'s to their hosts, and
  the server stamps a page's spans with it for the link's principal. `Host` exposes `principalAttributes`,
  `incarnation` and `address` for the kit and the page recorder.
- **Reading a shared file:** `openTelemetryStore(path)` (`@earendil-works/chord/telemetry-sqlite/node`) implements
  `TelemetryStore` only, on a read-only SQLite connection (`openNodeSqliteDatabase(path, { mode: "read-only" })`:
  deferred transactions, nothing configured or checkpointed): it never writes, creates or migrates the file, and
  refuses one without a store or with a store of another version.

## 30. Cost model

As little compute and memory as possible while staying correct; Delta was built for this (its own primitives are
practically free: `diffRevisions` on shared subtrees 0.018 ms, `applyImmutable` per small change 0.004 ms). Measured
before/after per hop: `apps/p2/docs/p3-reviews/v2-cost-model.md`.

| Hop | Work |
| --- | --- |
| commit | Delta's `prepare` (copies and checks only placed values), adopt by pointer swap; storage writes the delta |
| reads in a transaction | the draft overlay, no copy; unchanged = no write |
| subscribers on the same host | the same value and ops by reference |
| derives | compute plus `diffRevisions`; unchanged parts stay the same objects (`mapShared`, cookbook) |
| send | one encode per touched hold member per commit at its origin (the member's Delta encoder); while the window is full, per op one path key and one map lookup (leaf index), and one encode per waiting member per freed slot |
| relay, per message | decode the envelope, swap the origin (one shallow copy), encode the envelope; parts copied once into the outgoing buffer, never parsed; per `bound`/`state` one FIFO entry; two bytes of origin per message upstream |
| relay, per hold | the address's params checked once (route admission, `authorize`) |
| receive | the compiled `MESSAGE` check on untrusted links; arguments validated once at the provider (compiled closed schema), params checked; one `ack` per `bound`/`state` message; per served call its record, which is also its call-chain node and its handler's context |
| heartbeat | one timestamp write per received message; one timer per host |
| apply | `applyImmutable`, structure shared |
| new hold | the value encoded once (unavoidable) |
| remote references of one host (§7) | per reference: one key (its type, params and address parts and its principal's JSON, cached per principal object) and one table lookup, its own watches, subscriptions and calls, no message; per shared remote object: one hold, snapshot and encoder at the provider, one decoder and replica per member here (measured, `benchmarks.md`: a joining reference 13 µs got and released, a commit to ten references one encode and 23 B) |
| emit | one entry on the host's list, no Delta encoder, pending queue or diff; at the flush each value JSON-encoded (and compressed above the threshold) once per representation sent (the current version, each mapped version), the part reused for every hold and link; each `event` envelope then writes it, per recipient (measured, `benchmarks.md`: 13 µs delivered to one client, 64 µs to ten, one encode either way) |
| relay, per event message | as any message (envelope only, parts never parsed), one ticket per message; never an ack of its own |
| contracts without events | nothing per binding: no event record on a reference, no event nodes on a remote binding, no taps on a hold, shared empty event names (measured against the commit before events, `benchmarks.md`: equal time, a few dozen bytes per binding for the added fields) |
| a commit writing a table nothing reads live | one map lookup per written table |
| a commit writing a table with reads (slice 14) | per read the skip test: a set lookup, then at most one keyed probe (about 4 µs through Chord, `benchmarks.md`); one run per read not skipped. Linear in the reads the assigned columns cannot rule out |
| a commit a list's window follows (D61, D70) | per written row one keyed statement (`ReadPlan.paired`); per changed row a binary search for its place, a map update, a decode (rows put in) and one op; per list one flat copy of its row array and of its value's rows (the one O(n) term, the value being a JSON array readers keep: 3 to 4.5 µs per 1,000 loaded rows); no whole-value diff |
| a change of an ordered source (ERNDL-1317) | one pass over its ops at the source and one slice of the new rows per run several ops brought (none when the change falls back to whole rows); per list over it, the splices that reach its window and at most two more, one at its length and the first past it (a comparison per row put in, to its end, and one for the first past it) and one flat copy of its rows when one did; for a change outside its window, at most two splice visits and at most one row comparison: none for a no-op, one for a single run or a change wholly behind the window; any other ops: a binary search and one slice of the new rows, then a diff of the window |
| a commit writing a cached table (ERNDL-1354) | per bulk write one key selection by its own condition; per changed key one keyed read-back; per changed row and index: its entries replaced in place when its routing is unchanged (an ordered index: a binary search, its slot written), the slots between its places shifted when it moves within an ordered entry, else unfiled and filed (a splice out and in, O(entry) slots); counted; nothing for an `update` of no cached column; a commit writing no cached table stages no cache refresh (one map lookup per written table; a bulk write's key selection, staged, selects nothing on an uncached table) |
| `exists` | one index probe per row tested |
| a join | the own rows the own condition admits, one key lookup each, a sort when the order uses a partner column (a team page of 300: 0.3 ms a run) |
| a count | every row matching its condition, on each run |
| an admitted object (slice 14) | its admission's references and derives; per change of a source one read of the decision (canonical JSON of an allowed value); one more attempt per changed value; per call one `AbortController` and one map entry of its own until its answer settles, its link to its caller released then ("A call that committed answers"); per sealed attempt with spared calls one entry on its object until their answers settled |
| a commit past the seal fence | one context lookup of its call chain; the walk up stops at the first call marked already (most commits run under no call or under one call) |
| a route admission (slice 14) | one decision per (principal key, address) with holds; per denial a `release`, per allow after it one `ping` |
| memory | one authoritative value per document per host; replicas and derived values share structure; one cached value per adapted member, object instance and version (while a reference of the version holds it); events: the host's list until the flush, per link and origin the ticket FIFO (one entry per `event` message in flight), per mapped version one mapping while bound |

**Cost guards:** Chord reports full-value walks, deep copies, encodes, schema validations and materializations as
ordinary telemetry metrics, always on (no test mode; with the NOOP adapter they cost an empty call where such work
happens). Tests use the in-memory adapter and assert them per hop (e.g. one appended note to a 500 KB document with
10 viewers: no walks, no copies, one encode per hold part at its origin and none at relays, no validations); a `vitest bench` suite measures the hops.

---

## 31. Rejected

`replicatedState` and its source family as public API; a separate IndexedDB backend; generic JSON rows and
store-maintained index entries; last-write-per-row compaction; recording raw SQL statements or SQLite changesets;
plugins' own databases holding source data; rollback after losing the driver role; JSON-field operands in bulk
updates (until needed); a lazy-lifetime flag; a `lifetime` option; derive `previous`. Drain-based handover; version fences without transactions; object restart for state changes (one exception, slice
14: an admitted object restarts when its admitted value changes, the caller's standing, kept small by rule); Durable's Session as the
object store; volatile documents; per-group lines; generic call or request ids; optimistic transactions; an outbox for
transient delivery errors; revoking proxies on `.value`; resources replaced in place (`replace`, `deps`, stale
handles); registries created at runtime and entries resolved through mutable indirection (contributions that change
with their contributor, readable contributions and readers looking up the current value at use are fine, R25); generic
registry keys with a `conflict` flag;
`restart_required`; detached references counting toward presence; contracts taken from the running app; ceremony
(`native/` directories, `defineNative`, lints); weakening type checking; "magic" input-field matching for delete; a
factory trial; a migrate dry run; principal field patterns and re-stamping for revocation; `storeKey`; a consumer contract check during staging; reload votes; `defaultProjectTrust: "always"`; loader variants A and B; a topology layer above the host API; a stream type in
Chord for byte and backpressured streams (events, section 11, are lossy JSON values without backpressure, replay or
restart rules: no stream type either); callbacks as method arguments; `opaque` members; numeric middleware priorities; host addresses as data naming an
input field; host-name strings in app code; host values (start data and platform bindings are core objects);
consumer-side linger; registry composition as a staging check; a JSONL document storage; `tx.get` for documents; validating state and documents on commits or reads (migration results are validated once, R8); copying values on same-host calls; op-rewriting projections and a
view algebra; keeping natives across reloads by name; Chord ending the process on a storage failure; an `optional`
flag on references; cross-relay reset coordination; count limits that refuse calls or holds; relays acking per hop, relay resets
(`reset { hold }`, `reset { holds }`), relay recovery and id renumbering at relays (replaced by flow control per
origin); a byte window, credit messages, snapshot admission and debt; `reset` from a consumer; a round-robin of
relayed calls at the relay; `state: false` on references (C8); `inVariant`/`expectVariant` (C15); per-call deadlines; references shared between UI
components across a remount (decision "A reloaded UI part shows its loading state"): references held at the same time
share their host's hold (decision "References share one wire hold"), but no hold is kept past its last release, and
there are no borrowed references or leases.
