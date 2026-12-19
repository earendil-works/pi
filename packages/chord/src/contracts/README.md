# contracts

Declarations of Chord object types: what an object's state and methods look like, version by version.

## For apps (`index.ts`)

```ts
import { arr, evolve, hostKind, type Implementation, method, obj, remote, str, tickMapping } from "./index.ts";

export const Session = hostKind("session", { id: str() });   // a kind of addressable host, params like a contract's
const Note = obj({ text: str() });
export const NotesV1 = remote("notes", {
	version: 1,
	params: { session: str() },
	hostAddress: ({ session }) => Session({ id: session }),   // where an object lives; not in the fingerprint
	state: { notes: arr(Note) },
	methods: { add: method(Note, str()), clear: method() },
	ticks: {
		write: { label: messages.message("tickWrite"), gives: ["add", "clear"] },   // only for callers granted it
		export: { label: messages.message("tickExport") },                         // a right that is no member
	},
});
export const Notes = evolve(NotesV1, (e) => e.args("add", obj({ text: str(), tag: str() })).renameTick("write", "edit"));
type NotesProvider = Implementation<typeof Notes>; // { notes, add(args, context), clear(context) }
tickMapping(Notes, 1); // Map { export => ["export"], write => ["edit"] }
```

- `remote(name, { version, params, hostAddress, state, methods, events, ticks })` (slice 15, D149): one shape for
  every caller, with `state` (schemas), `methods` (`method(args?, result?)`; an omitted side is `null`, and a method
  whose arguments are `null` omits them: `clear(context)`), `events` (schemas of the JSON values the object emits,
  decision "Events: fire-and-forget members") and `ticks` (`ticks.ts`), what an admission may grant: each `{ label?,
  gives? }`, `gives` naming members and other ticks (typed against them; refused at declaration when unknown, given
  twice or reaching itself through ticks), `label` a message as data (`MessageData`, `message.ts`; optional;
  declaration refuses another value, `isMessageData`, but checks no catalog: `messages.message(key)` does, by its
  type), which the access UI renders. A member some tick gives (given, or grantable) exists for a caller only if a
  granted tick gives it, through the closure; a tick without `gives` is a right of its own. `TickName<C>` is the union
  of a contract's ticks, `GrantedName<C>` of its ticks and the members they give. `local(name, { version, params,
  members })`: one flat map, where a schema is state, `method(...)` a method, `keyed(schema)` a keyed member,
  `event(schema)` an event member, `queries(...)` named queries and `ordered(Row, { key, order?, direction? })` an
  ordered member (`ordered.ts`, ERNDL-1317: rows in a total order, the order then the key fields not in it, one
  direction; strings by code unit, `false` before `true`; `compare(a, b)` for providers; a fingerprint node of its
  own; carried over unchanged by `evolve`, edits in [ERNDL-1318 Chord: evolve and accepts edits for ordered and
  queries members](https://linear.app/earendil/issue/ERNDL-1318)), and `cached(cachedFacts({ name: { row, key,
  indexes?, ordered? } }))` a `cached` member (`cached.ts`, ERNDL-1354: an owner's caches by name, each by its rows'
  schema, key and the index forms readers may read, `byEq` and `byPrefix` from `cache-forms.ts`, the same forms a
  `self.cache` spec takes; a fingerprint node of its own with the forms; carried over unchanged by `evolve`); no ticks.
- `admission: obj(...)` (remote only, optional; slice 14): the JSON data the type's admission hands its factory about
  a caller besides `granted` (`AdmittedOf<C>`: the data and `granted`, a set; `AllowedOf<C>` what `allow` takes, with
  `granted` a list; JSON only, no `bytes()`, no field `granted`). Never part of the fingerprint and never validated; it has a
  fingerprint of its own (`contractData(contract).admission`), which a reload's staging compares. `evolve`'s
  `admission(schema)` replaces it, as the last edit of a version.
- `hostAddress(params) => Address` (remote only, required; a declaration error without it): the address of the host that serves the object for these
  params (`host/`'s routing table). The caller computes it and sends it with its hold, so a relay routes by the address
  alone. It is not part of the normal form or the fingerprint and `evolve` carries it.
- `hostKind(name, params?)`: a kind of addressable host (`Server = hostKind("server")`, `Session = hostKind("session",
  { id: str() })`); `params` follow the params policy below. Calling it makes an `Address { kind, params, key }`, its
  key built like an identity key (`session|S1`); two addresses are equal when their keys are. The params are checked
  where the address is routed or served (`invalid/host_address`), not when it is made. No host-name strings in app code.
- Schema helpers: `str`, `num`, `int`, `bool`, `nul`, `lit`, `oneOf`, `union`, `obj`, `arr`, `map`, `opt`, `bytes`,
  `unknown`, `Schema` and `Static`, over `@earendil-works/pi-schema`'s builders: plain JSON Schema typed with the values
  it accepts. They keep the shapes contracts were fingerprinted with: `lit` carries its JSON `type`, `oneOf(...)` is a
  union of `lit`s, `map` one pattern property (`^.*$`), `obj` is closed. `opt(...)` marks an object field (or a table
  column) optional and is no schema elsewhere. Any other JSON Schema object of the vocabulary below works too; a
  non-enumerable key (a TypeBox schema's metadata) is refused. `format` is an annotation: it is part of the normal form
  and the fingerprint, but no format is checked.
- Brands (ERNDL-1537): `Brand<B, N>` and `str<T>()`, `int<T>()`, `num<T>()` (`StringSchema<T>`, `IntegerSchema<T>`,
  `NumberSchema<T>`): the plain schema, typed as `T`, any string or number subtype (`str<WorkspaceId>()`, a foreign
  brand such as Durable's `int<EntryId>()`; a literal union is the author's promise, not a check); same JSON, check and
  fingerprint.
  Names stack, so `WorkspaceId & Brand<string, "session">` is a sub-brand. Types only: an app makes a brand's values in
  one place with a cast. Example 101.
- `evolve(previous, (e) => e...)`: the next version from structured edits (`state`, `addState`, `removeState`, `args`,
  `result`, `method`, `addMethod`, `removeMethod`, `keyed`, `addKeyed`, `removeKeyed`, `event`, `addEvent`,
  `removeEvent`; the same for both kinds; a removed member leaves every tick's `gives`), and a remote contract's tick
  edits `addTick`, `removeTick`, `renameTick`, `changeTick`, `splitTick` (D149, D153), composed in order; it must
  return the editor it was given. Whether a member is given by some tick never changes by evolution, also through a
  removal and a re-add (a new history base); moving it to another tick does not change it.
- `tickMapping(contract, fromVersion)`: each tick of an older version mapped to the current ticks it became (itself,
  its new name, a split's targets, none once removed); a name it lacks was no tick then; `undefined` for a version the
  history lacks. Composed at declaration, per history. `ticksOf(contract)`: the current version's ticks, sorted, each
  `{ name, label, gives }`.
- `memberNames(contract)`: the names of the state members, methods and event members of a contract's current version,
  given ones included, in the order declared (`{ state, methods, events }`; without a local contract's keyed and
  `queries` members): for an app's helper that fills a view's implementation from a store's reference.
- Types: `Contract`, `Implementation<C, X>` (what a factory returns: for `local` a `Watchable` per state member, an
  `EventMember` per event member (an `EventSource` of its own or a reference's member) and a function per method,
  `(args, context)` or `(context)` without arguments; for `remote` every member, given state and event members as
  builders `() => …`; `X` is the context type the methods get), `ParamsOf<C>`, `AcceptsTable<C>` (the older versions a provider serves, with their mappings),
  `HostKind`, `Address<K>`, `KindShape` and `ParamsOfKind<K>`; for events `EventMember<T>` (`on(listener, ctx)`, what
  references expose), `EventSource<T>` (adds `emit`, what `self.events<T>()` returns), `EventSubscription` (`stop`) and
  `EventDeclaration` (the local marker's type).
- The types a contract's inferred type holds are all exported, so a package that emits declarations for its contracts
  names them through this entry point: the schema types (`StringSchema`, …, `LiteralsSchema` for `oneOf(...)`), the
  markers' (`Method`, `KeyedMember`, `QueriesMember`, `EventDeclaration`), the ticks' (`TickDeclaration`, `TicksOf`) and `HostKeyed` (a keyed member with a host
  kind).

Rules:

- Declarations are checked once and fail with an `Error` naming the path (`notes.methods.add.args`). A schema is
  checked against Chord's vocabulary (and a method's arguments for closed objects) at its snapshot's first read (the
  version's fingerprint, a binding, a value's check), not at its declaration: a facet declares every contract of the
  files it imports and binds few. A contract keeps the app's schema objects themselves (plain data, immutable by
  convention: never copied).
- A member name has one kind (state, keyed, method or event) for the whole history, and a name is a member or a tick,
  never both, across the whole history (the `kinds` map records `"tick"` too). Event schemas are JSON only (no
  `bytes()` leaf: refused at declaration). `ticks` is an unknown key in a local contract.
- `then`, `release`, `granted`, `state` and `retry` are refused as member and tick names: a reference has them (`then`
  would make an awaited reference thenable).
- `$bytes` is reserved only in the values of a method whose argument or result schema has a `bytes()` leaf: there it
  marks a byte segment on a link (an own key `$bytes` fails `invalid/args` when it crosses one); everywhere else it is
  ordinary data.
- Every object inside a method's arguments is closed (`additionalProperties: false`); `obj()` always is, records
  (`map()`) are allowed.
- Params are required `str()`, `int()`, `bool()` or `oneOf(...)` of strings. Params, and whether a member is given by
  some tick, never change by evolution: changing them is a new history base, a new declaration with no accepted older
  versions. Tick edits need no mapping in an `AcceptsTable`.
- Mappings in an `AcceptsTable` are direct (old version to current); when a version is added, update every accepted
  version's mappings. A mapping is required per edit after the accepted version, even for a no-op edit. A changed event
  member maps each current value back (`events`, flat by member, as `state`)
  or refuses that version's binding (`"refuse"`); a removed or an added one needs none (an older consumer receives none
  of a removed one).
- A removed method (or a changed one) may be served by a replacement, `{ call }`: `call(args, context, current)` gets
  the old version's arguments and returns its result, for a caller granted the old method (a removed one a tick gave:
  through a tick of the caller's version that gave it); `current` is the object's current methods and state members as
  its factory returned them for the caller (`current.run(args, context)`, `current.notes.value`), typed by the current
  version, a member a tick gives optional (there only while granted), its methods taking the replacement's own
  `context` (`call` is generic in it: pass it on). Its calls are the provider's own code: no admission, argument check
  or count of their own.
- Contracts are branded: a spread or hand-built copy is refused everywhere.

## For Chord's layers (`internal.ts`)

- `checkAccepts(contract, accepts)`: validates an accepts table without calling a mapping; returns the accepted
  versions (version and fingerprint).
- `contractData(contract)`: the Chord-owned data behind a handle (its `hostAddress`, its versions with their
  `MembersData`, ticks (`TickData`: label, gives, closure and the members the closure gives; `tickNames`: an
  admission's indexes), `grantable` (the members ticks give), `grants` (ticks and given members, sorted: the wire's
  indexes), its `tickStep` (the previous version's ticks mapped to its own, when it changed a tick name), `MethodData`
  and schema snapshots, its `ParamsData`, and `given`: whether a tick gives each member the history published).
  `images.ts`: `imagesAt(data, index)`, an older version's ticks mapped to the current ones, composed on first use and
  kept per history. Type-level helpers: `ShapeOf`, `CurrentMembers`, `CurrentTicks`,
  `GivenIn`, `ContractShape`, `Params` and `Method`.
- `currentVersion(contract)`, `currentMembers(contract)`, `versionAt(contract, version)`; `grantedMembers(version,
  granted)`: the members a binding granted `granted` has (shared per version and grant, a `WeakMap` by version);
  `grantedAt(contract, version, granted)`: the names a binding of an older `version` has when the current version
  granted `granted` (its ticks read back through `imagesAt`, each only when every member it gives there is granted;
  its given members by name; a given member removed since through those ticks that gave it; `granted` itself at the
  current version; one set per version and grant, kept weakly); `grantIndexes(contract, version, granted)`: the wire's
  indexes of that set; `NO_GRANTS`; `takesNoArgs(method)`: whether its
  argument schema is `null`, so references and implementations omit the argument; `MembersImplementation` is a
  shape's members as a type; `memberOrder` (state members, methods and event members, each sorted): the names the
  wire's indexes point into.
- A method's `args.bytes` and `result.bytes`: whether the schema has a `bytes()` leaf, decided once at its first read
  (a link then encodes the method's values with byte segments).
- `kindParams(kind)`: a declared host kind's `ParamsData` (a route checks addresses with it).
- `isMessageData(value)`: whether plugin code handed a message as data (a tick's label, a denial's message).
- `NORMAL_FORM_VERSION`: changing the normal form changes it and the fingerprints; it is a link-protocol change.
  Fingerprints are a portable hash, not a security boundary. Each member is a node of its kind (`{ state }`, `{ args,
  result }`, `{ keyed }`, `{ event }`): a contract without keyed or event members keeps its fingerprint. A remote
  contract's ticks are `ticks: [{ name, gives }]` beside its members (`ticksNormal`), labels left out.
- Nothing in L1 is frozen: Chord-owned data is immutable by convention.
