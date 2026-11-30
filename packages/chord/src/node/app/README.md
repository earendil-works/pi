# app

The app kit (slice 13, design §23 "The app kit", decisions "The app kit, point 1" to "point 5"): an opinionated layer
over `http`, `workers` and `plugins` so an app is its API, its built-in plugins and a start script. `startServer` on the
server, `startWorker` in a worker's entry; the kit makes the data directory, the stores, the hosts, HTTP with deny by
default, sign-ins and the owner's sign-in, device pairing, each host's files, export and import per address, and the
plugin roots with "apply changes". Node-only. Exported as `@earendil-works/chord/app`. Examples 53 (`53-app/`, a whole
small app), 54 (sign-ins and pairing) and 55 (export and import) run one app; 65 (`65-files.ts`) shows `Files` on a
host of its own.

## For apps (`index.ts`)

```ts
// start.ts (the app's start script)
const app = await startServer<P>({
	name: "acme",                                   // the default data directory: ~/.acme
	dataDir: process.argv[2],                       // optional; no environment variables
	root: "./plugins",                              // the app's built-in plugins (required root); this is the default
	listen: { host: "127.0.0.1", port: 8788 },      // 127.0.0.1 and a free port by default
	api: { name: "@acme/app", versions: ["v3"], modules: { "@acme/app/v3": v3, "@acme/app/v3/server": v3server } },
	kinds: { server: { platform: "node" }, worker: { platform: "node" } },
	principal: {
		server: { kind: "server" },
		worker: (address) => ({ kind: "worker", key: address.key }),   // only with worker kinds
		owner: { kind: "user", id: "ada" },        // whom the owner's sign-in and pairing sign in
	},
	workers: [{
		kind: Project,                              // a host kind of the app, any params
		entry: "./worker.ts", execArgv: [...], env: {...},
		facet: "worker",                            // the facet kind its workers load (default)
		start: (address, ctx) => ({ id: address.params.id }),   // WorkerInfo.start
		authorize: (principal, address) => mayReach(principal, address),
		idleMs: () => 5 * 60_000,
	}],
	files: { maxFile: 256 * 2 ** 20, maxTotal: 4 * 2 ** 30 },  // every host's caps (these are the defaults)
	install: { npmCommand: ["npm"] },               // how installs run npm
	limits: { ephemeralSignIns: 1000, pendingPairings: 100, pairingsPerAddress: 10,   // the defaults
		uploads: 64, importBytes: 4 * 2 ** 30, importEntries: 100_000 },
	web: { entry: "./src/web/main.tsx", page: (request, assets) => shell(request.nonce, assets) },   // slice 11
	tui: { entry: "./src/tui/main.ts" },
	base: ["./src/app/", "./start.ts"],             // base code besides worker entries and the base bundles' inputs
	timeouts: { closeTimeout: 30_000, readyTimeout: 60_000 },   // every host's (server and workers; the defaults)
	onError: (error) => log(error),                 // AppError: { kind: "host" | "http" | "workers" | "plugins" | "base_build" | "server_scan", error }
}, ctx);
console.log(`Open ${app.ownerLink()}`);
app.host; app.http; app.workers.get("project"); app.plugins.state; app.dataDir; app.ownerTokenFile;
await app.basesBuilt;                                       // the bases built after the listen (failures reported)
await app.baseWatched;                                      // base code recorded and watched (after the start)
await app.plugins.install({ kind: "git", git: url, ref: "v1" }, ctx);   // into <dataDir>/plugins/
const { restartNeeded } = await app.applyChanges(ctx);      // build the dirty plugins, roll out; base files changed
await app.exportData(Project({ id }), "p.tar", ctx);
await app.importData("p.tar", Project({ id: "copy" }), ctx);
await app.close(ctx);                                       // http, workers, host, store, plugins, the lock

// worker.ts
startWorker<P>({ api, kinds, busy, onError });
```

- **The principal type** `P` is the app's. The kit needs `principal.server`, `principal.owner` (any value of `P`: one of
  the app's users or a kind of its own) and, with worker kinds, `principal.worker(address)` (worker kinds without it
  are a type error on `AppOptions`, also a `workers` list typed as an array, not a tuple, that is empty). The owner must
  be strict JSON (sign-ins keep it as JSON) and not the server's principal: `startServer` refuses either. The owner
  link, the owner token file and device pairing sign in as `principal.owner`; pairing's confirm and approval, its caps'
  exemption and invites recognize it by canonical JSON (`samePrincipal`: the default principal key, computed once per
  principal object). Changing `principal.owner` between starts replaces the owner token file and revokes its sign-in;
  other sign-ins issued for the previous owner stay its own (the app revokes them through `SignIns` if it wants).
- **The API's modules** are named by convention: `<api>/<version>` for every kind and `<api>/<version>/<kind>` for a
  kind's own; a kind's `packages` (React for a web kind) are host packages besides. The modules are this process's
  instances; the worker's entry passes the same `api` and `kinds`.
- **`startServer`**, in order: the data directory, by its real path (refused when it is the home directory, a file
  system's root, or another user's: the kit would make it private), its lock (one server per data directory, also
  through a symbolic link: a second is refused after a second's wait), the layout made private (below), the cookie
  secret, the server's store, the host (address `Server()`, `principal.server`), `createHttp` (the links endpoint at
  `/chord`), the plugins component with the two roots, one workers component per worker kind (none without worker
  kinds), the server's plugins loaded with the kit's core facets (`chord.http`, `chord.app.info`, `chord.app.sign-ins`,
  `chord.app.owner`, `chord.app.pairing`, `chord.app.files`, `chord.themes`, `chord.themes.choice`,
  `chord.translations`, `chord.locale.choice`), the owner token file, the listening port, the owner link. Then, off the
  start's path: the bases built (the web and terminal base bundles, each worker kind's worker base; `app.basesBuilt`;
  see "Startup cost"), and the base code recorded and watched (`app.baseWatched`): each base's record once built, then
  the scan of the server's own code. A plugin of the required root failing rejects with the plugins component's
  `PluginError`, everything closed. `close` is idempotent.
- **`startWorker`** is `workerMain` plus: the worker's directory `workers/<kind>/<key>/` and its store there, the host
  at the address acting as `principal.worker(address)`, connected to the server first (trusted, as the server's
  principal), its plugins loaded with the worker's core facets (`chord.app.worker-info`, `chord.app.files`,
  `chord.translations`), `busy`
  from the app. A worker's errors reach the server as a fixed "worker failed" (the error stays in the worker's
  `onError`).

## Start data

The kit's start-data objects serve process values to plugins: `AppInfo` (`chord.app.info`, on the server: `dataDir`,
`name`, `version`, the newest API version, `owner`, the app's `principal.owner`) and `WorkerInfo`
(`chord.app.worker-info`, on workers: `address`, `start`, the start data the app's `start(address)` made). Plugins
`self.get(AppInfo, {})` through the app's API, which re-exports them; nothing else of the process reaches a plugin.
The facets serving them, `appInfoFacet(info)` and `workerInfoFacet(info)`, are exported for apps that run hosts of their
own (an app's tests with its server and workers in one process).

## Base code

An app's base code is its API, the start script and the worker's entry; everything else is a plugin. The pattern
(decision "The plugin model", point 8): the providers of the app's core registries and its harness objects are plugins
of the app's required root, not facets the start script passes, so they reload like any plugin and the API only
declares the registries; process values (paths, the start data, the version) reach them through the start-data
objects, not through closures over the start script. Example 53: the API declares `Sections`, the home plugin serves it
and reads `AppInfo`.

## Sign-ins

- **Deny by default** (`http`): a route or socket without a principal answers 401 before plugin code runs unless its
  contribution says `public: true`; the `/chord` links endpoint needs a principal.
- **Sign-ins** (`SignIns`, `chord.app.sign-ins`, local, one per server; decision "Sign-ins, not sessions"): a sign-in
  is one browser or device signed in as a principal: its cookie or token, its expiry, its revocation.
  `issue({ principal, label, kind: "browser" | "device" | "ephemeral", secure? })` returns `{ id, token, cookie }`, `verify(token)` the principal or `null`,
  `revoke(id)`, `list` (browser and device sign-ins: `id`, `label`, `kind`, `principal`, `created`, `lastUsed`; never a
  token or hash). A token is `<id>.<secret>` (32 random bytes, base64url); only the secret's SHA-256 is kept, compared
  in constant time. The kit's authenticator reads `Authorization: Bearer <token>` or the sign-in cookie
  `chord-sign-in` (signed with `server/cookie-secret`, `HttpOnly`, `SameSite=Strict`, `Secure` for a remote browser,
  400 days, renewed by a response once older than a day, so a browser used within every 400 days stays signed in;
  an ephemeral one only while the browser runs); a malformed token or an id that is no sign-in (a prototype
  key included) is a plain 401. Browser and device sign-ins persist in the server's store; `lastUsed` is written at
  most once a minute, and a sign-in unused for 400 days ends (checked when it is used, removed then). Ephemeral
  sign-ins (a public login) live in memory only (`ephemeral-sign-ins.ts`), never listed: at most
  `limits.ephemeralSignIns`, none outliving the server's run, so a login costs the same whatever came before. Past
  the cap the oldest ends: a flood of logins signs out the earliest ephemeral users (the trade for bounded memory). An
  ephemeral sign-in ends with its client's connection (slice 11): once the last Chord link opened with it closed and
  none opened for a minute (a reload, a reconnect), or when none opened within a minute of the login; the links
  endpoint's `opened` hook counts them.
- **The owner link:** each start makes a one-time token (single use, 10 minutes, the previous start's no longer
  valid), `app.ownerLink()` is `http://<the address listened on>:<port>/_chord/owner#<token>` (`127.0.0.1` for
  `0.0.0.0`, `[::1]` for `::`, an IPv6 address in brackets). The page at `GET /_chord/owner` posts
  the fragment's token to `POST /_chord/owner` (public), which consumes it and sets an owner browser sign-in's cookie.
  The token stays in the fragment: browsers never send it, so it never reaches a log. No owner by loopback alone.
- **The owner token file** `<dataDir>/owner-token`: a device sign-in of the owner for command-line clients on the same
  machine, mode 0600, written in one step (a temporary file made exclusively with mode 0600, then linked or renamed into
  place). Kept while its token authenticates as the owner (its sign-in exists, the secret matches, not expired, its
  principal is `principal.owner`; its mode set to 0600 again); replaced at the next start otherwise, its sign-in revoked
  when it names another principal (the owner changed).
- **Device pairing** for clients elsewhere: `POST /_chord/pair` (public, `{ label? }`) returns `{ code, poll }`; the
  owner opens `/_chord/pair/<code>` signed in (owner only, a confirm page naming the device) and approves; the
  client's `POST /_chord/pair/poll { poll }` answers `{ status: "waiting" }` until then, `{ status: "approved", token }`
  once, then 404. Codes are `XXXX-XXXX` from 31 unambiguous characters (`crypto.randomInt`), single use, 10 minutes;
  the poll secret is kept hashed. Asking is public, so pairings anonymous clients start are bounded:
  `limits.pendingPairings` in all, `limits.pairingsPerAddress` per client address (`HttpRequest.remoteAddress`); past
  them 429. The trade: whoever fills the caps locks anonymous pairing out for up to 10 minutes, and behind a tunnel or
  relay every remote client shares one address (the tunnel's), so ten requests from one party block remote pairing
  for all. A signed-in owner's own `POST /_chord/pair` is not counted: the owner can always start one. Pairings and the owner link live in memory: a restart drops them.

## Optional plugins

`defineUsers(profile)` (accounts by id with the app's profile schema: `Users` with `list`, `get`, `update`, `remove`),
`inviteFacet()` (the owner, `AppInfo.owner`, makes a 7-day single-use link with `POST /_chord/invites { principal, label
}`, whose page signs the invitee in as that principal) and `ephemeralLoginFacet<P>()` (a public `POST /_chord/login {
name }` signing in as `{ kind: "user", id: <fresh>, name }`, a type error unless `P` allows it). They are exported
facets, not plugin directories: each takes the app's settings as arguments (a profile schema, the principal type), and a
plugin directory could not import the kit (plugins import only the app's API). The app re-exports one through its API
and adds a one-line plugin to its root:

```ts
// app/v3/server.ts
export const users = defineUsers(obj({ name: str(), avatar: opt(str()) }));
// plugins/users/server.ts
import { users } from "@acme/app/v3/server";
export default users.facet;
```

## Storage and files

```
<dataDir>/                 mode 0700, like every directory below
  server/store.sqlite      the server's store, mode 0600 (and its journal files)
  server/cookie-secret     mode 0600
  server/files/            the server's files: blobs/<id> (mode 0600), .uploads/ (uploads under way)
  workers/<kind>/<key>/    a worker's store.sqlite and files/
  plugins/                 the user's plugins root
  logs/
  cache/workers/<kind>/    the worker kind's base (files 0600), written again at every start, removed at close
  cache/node/              Node's compile cache for the workers
  owner-token              mode 0600
```

Every start sets these modes again, on the server's part when the server starts and on a worker's when it starts:
a data directory made looser before (or restored with other modes) is tightened, so other local users can neither
read a store (it holds the sign-ins) nor replace it.

A worker's key is percent-encoded as one directory name (`/`, `\`, `.` and capital letters included, so keys differing
only in case stay apart on a case-insensitive file system), or `sha256-<hex>` past 160 characters.

`Files` (`chord.app.files`, local, one per host: the server's and each worker's; decision "Files v2") keeps a host's
files: their bytes in its `files/` (`blobs/<id>`, uploads under way in `.uploads/`), their index in its store (tables
`chord.app.files:files`, `:folders`, `:blobs`, `:paths` and the documents `summary` and `usage`; `files-index.ts`). Plugins never
see a path on disk.

- **Spaces and paths:** every file lives in a space (`shared`, what a user sees as the host's drive; `artifacts`,
  `uploads`, `discord`, …: lower case, digits, `.`, `_`, `-`, at most 64) at a path (`docs/report.md`: non-empty
  segments, no `.` or `..`, at most 1,024 characters). Spaces are organizational (collisions, listing, removal per
  space), not a security boundary. Folders are index entries: a write makes its folders, `mkdir({ space, path })`
  makes one; a file where a folder is (or the other way round) is refused `invalid` with `{ conflict: path }`.
  `move({ space, from, to })` renames a file (every version) or a folder (everything under it) in the index only.
- **Versions and blobs:** bytes never change. A write to a path adds a version (a new blob), one past the highest
  the path ever had: a number is never used twice for a path, also after its versions, the path or its space were
  removed (table `paths`; a move carries its versions' numbers, the target taking the higher mark). The path names the
  newest, older versions stay listed and readable until removed. A version's id
  names it (`FileInfo.id`). `copy({ id, space, path })` adds a version sharing the blob (its metadata but its key);
  a blob is deleted from disk when no version references it (`remove(id)`, `removePath({ space, path })` for a file
  or a folder with everything under it, `removeSpace(space)`). Blobs a crash left without their commit are swept
  when the object goes live.
- **Writes:** `put({ space, path, mime, source, ref?, key?, meta?, created?, bytes })` (at most 4 MiB; `created`
  only for imports: the time the file was made where it comes from, so newest-first orders stay true) and chunked transfers
  (design §23): `begin` (the same fields without `bytes`: `{ kind: "upload", upload }`), `append({ upload, offset,
  bytes })` (at most 4 MiB a chunk, about 1 MiB usual; `offset` must be the bytes stored so far, else `invalid` with
  the stored `{ offset }`), `uploaded(upload)` (where a writer resumes after a drop), `finish(upload)` (the version),
  `cancel(upload)` (a writer that gives up).
  Appends may be sent without waiting for the previous one: each is accepted at the offset the accepted ones reached
  and written at its position (one file handle per upload); `uploaded`, `finish` and expiry wait for the writes in
  flight, and a failed write ends its upload. At most `limits.uploads` (64) uploads are under way per object: past it
  `begin` is refused `unavailable` (`busy`). An upload unwritten for an hour expires; uploads end with the object,
  and those a previous run left are dropped when the object goes live.
- **Keys:** a write with a `key` the space has already stores nothing and answers the version written with it
  (`begin` answers `{ kind: "exists", file }`, or the upload under way with that key), so a retried delivery
  (Discord's `discord:<message>:<n>`) is stored once. Removing the version frees its key.
- **Metadata:** fixed, indexed fields: `space`, `path`, `version`, `source` (`owner`, `guest:<id>`, `agent`,
  `discord`, …: what the writer sets), `ref` (a producer's reference, e.g. a message id), `key`, `mime`, `size`,
  `created`; and `meta`, free JSON, stored and returned, never queried. Queries: `file(id)`, `get({ space, path,
  version? })`, `byKey({ space, key })`, `byRef({ space, ref })` (paged, oldest first), `versions({ space, path })`
  (paged, newest first), `list({ space, folder })` (paged: the folder's folders, then its files' newest versions,
  each by path; `""` is the root). Pages take `after` (the previous page's `next`) and `limit` (100, at most 1,000).
  A plugin needing other queries keeps its own table keyed by version id.
- **Live listings:** `FilesFolder({ space, folder })` (local) shows a folder's first 500 entries and whether more
  follow; `Files` reads each watched folder of a space again after each change of that space, inside the method that
  changed it (one read per watched folder and change: for the folders on someone's screen).
- **Summary:** `summary` is a keyed member, one document per space: `{ files, versions, bytes, newest }` (paths,
  versions, every version's bytes, the newest 20 versions), changed in the commit of each change. An app's worker
  pushes it to its server's index, so lists show without starting the worker (`files.summary.at(space)` in a
  factory, `files.summary.get/watch(space, ctx)` elsewhere).
- **Caps** per host (`files` option): a file over `maxFile` or a write past `maxTotal` (the blobs on disk, uploads
  under way included; a copy adds nothing) is refused `too_large`. Reads by range: `read({ id, offset, length })`, at
  most 4 MiB a call.
- **For apps with hosts of their own** (`@earendil-works/chord/app/files`, without the rest of the kit):
  `filesFacet(dir, caps, uploads)` serves `Files` and `FilesFolder` over the files directory `dir`; `startServer` and `startWorker` load it on theirs. `copyFiles({ store, files }, target,
  ctx)` copies a host's files (the part of its store's export that is `Files`' own, imported as `target/store.sqlite`,
  and its blobs, hard-linked or copied into `target/files/blobs/`) into a new host directory, where the source store
  is open, while the source goes on (p2's fork).

`Files` is `local`: a client uploads through the plugin's own remote methods, which call it.

## Export and import

`exportData(address, path, ctx)` writes the data the worker at `address` created (its store and finished files) to
`path` (mode 0600, staged and renamed), stopping nothing (decision "App kit naming and export"): a running worker packs
its own open store (`HostData`, `data.ts`, a kit object only the server's principal may use; the store's export holds
the commit queue while it reads, so the archive is one consistent point) and its files; with no worker running, the
server takes the worker's process lock (no worker starts meanwhile) and packs the store itself. A file added or removed
while the export runs may be outside that point (the index is the store's): each file is opened when the archive
comes to it (one descriptor at a time), one deleted meanwhile skipped or read from its open handle. `importData` takes the same lock (held: a
worker runs, so the address has data: refused) and changes nothing else. Registering an imported host in the app's own
index is the app's. The archive is a ustar of
`manifest.json` (`{ format: 1, app, api, address }`), `store.archive` (the store's export, JSONL) and `files/…`.
`importData(archive, address, ctx)` refuses an address that has a directory, unpacks beside it and renames into
place: the manifest must come first and name this app and format 1; only regular files and directories under
`manifest.json`, `store.archive` and `files/` are taken; absolute paths, `..`, `.`, empty segments, backslashes, NULs,
links, devices and bad checksums are refused (the kit's own tar reader, `tar.ts`); past `limits.importBytes` unpacked
bytes or `limits.importEntries` entries (counted from the headers before writing) it is refused. A refused or broken
archive leaves nothing. The next hold starts the worker on the imported store and files.

## Plugins

Roots: the app's `root` (required: a plugin of it failing stops `startServer`; `{ path, installed: true }` when the app
ships it, so it is listed once, never watched and never read at an apply, D210) and `<dataDir>/plugins/` (the user's,
a source root: installs go there). `app.plugins.state` is the plugins component's marks for the app's "apply changes"
button.

Its `base` ("restart needed") names the base files that differ from what runs, compared by content, with one latched
exception. By content: it names a recorded file whose bytes differ from the bytes the running code was built from or
that is gone, and a source file (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.json`, `.css`) new in
one of `base`'s directories (one the start's inventory lacks: a base bundle that read it does not make it known), and no
longer once the files are back to those bytes (a formatter rewriting a file unchanged, a branch switched and back, an
`npm run build` leave no mark). The list is kept from the comparisons, so following the marks reads nothing. The
exception, per timestamp: a scanned file of the server's own code whose mtime or ctime (either one) falls after the
process started (`performance.timeOrigin`) and not later than the scan's time plus 5 s is recorded as differing whatever
its bytes, and stays named in `base` until the next restart, even when its bytes are restored. Node may have loaded
other bytes than the scan read, and the bytes Node loaded are unknown. It is conservative: an edit made after the
process started but before Node read the file, a rewrite with the same bytes, and a change of metadata only (ctime) mark
too. A timestamp outside that range is ignored (stamped in the
future: a skewed clock, an unpacked archive), which does not exempt the file when its other timestamp is in range; a
file neither of whose timestamps is in range is compared by content alone. What remains unseen: an edit in that window
whose timestamp does not show it, on a file system with coarse timestamps (1 s, 2 s on FAT) or a clock behind the process's
(a network file system); for `base`'s files and directories, hashed at start, an edit between Node loading a file and
that hash.

What is recorded: the app's `base` files and directories, hashed at start; each base's bytes as its esbuild loader read
them (the web's, the terminal's, each worker kind's: the entry and everything it imports), once it is built (a base
that did not build is recorded as never built: its entry with a hash no bytes have, so `base` names it until a
restart builds it, also once its file is fixed); and the server's own code, a best-effort static scan of its entry
(`process.argv[1]`, the start script) after the bases are built: esbuild bundles it with the server's conditions only
to record the files it reads, nothing written or run, in the base child (`nodeBaseInputs`; about 240 ms with the
child's start, nothing left in the server's heap; the kit's close kills it). The scan sees the literal imports of the
start script's static graph, including lazy literal `import()`s Node may never run (conservative: such a file's edit
asks for a restart); a computed `import(x)` and modules a custom loader provides are not seen; a static import of a
file that does not resolve is recorded as gone (the running code had it); a dynamic import or a package that does not
resolve (an inactive optional import, a loader's scheme) is left out; it resolves as Node does (the conditions, `main`, no `tsconfig.json`
`paths`). Any other failure of the scan (a file esbuild cannot parse) is reported (`server_scan`) and the server runs
without that record. An entry under `node_modules` is installed code (an npm-installed app, a test runner) and, as every
file under `node_modules`, never compared (an npm upgrade is a restart anyway). Each record is compared once when the
kit starts watching it and at every change. Only the automatic records, the bases' and the scan's, are added after the
start (the app's `base` files and directories are hashed during it): the server answers meanwhile, and until
`app.baseWatched` settles (every record compared once) `base` is not known (an empty list may mean "not compared yet");
the close does not wait for it.

`applyChanges` builds the dirty plugins (and installed ones) and rolls out to the server, then each worker kind, then
the clients; nothing is applied by itself. Every save completed before the call counts: the apply first reads every
file the plugins component tracks and lists its directories (`Plugins.apply`; about 21 µs per file, about 62 ms for
3,000; `docs/benchmarks.md`).
It answers the rollout's result and `restartNeeded`: the base files `base` names, in order. An apply made before
`app.baseWatched` settled waits for it (bounded by its context and the close), so the answer covers the code the
start records; once its rollout ran it never rejects. A base change is applied by a restart (decision "A base change answers restart needed"): no base is rebuilt, no worker
restarted and no page reloaded by an apply. A surface whose base has not been built yet is built first by its step (an
aborted Apply stops waiting there: the rollout stops at that step, the build goes on; the kit's close ends it, its child
killed, before HTTP drains the requests waiting for it); one whose base failed fails its step. (In the kit an apply
reaches that step only after `baseWatched`, which waits for the first builds.)

## Startup cost

A start costs Node's loading of the server's modules (Chord's source, type stripping included, before the start script
runs; about 390 ms for a minimal server on a desktop), `startServer` itself, and esbuild builds. `startServer` does not
wait for the builds: it resolves once the server listens (about 30 ms for a minimal server, about 40 ms for example
53's). Nothing built is kept between starts. Right after the listen the kit builds, at once and from the files as they
are then, the web base bundle, the terminal base bundle and each worker kind's worker base (`app.basesBuilt` settles
once every build ended). A request that needs a base waits for its build: the page, the surface's files and its `base`
hash, a terminal launcher's start, a worker start. A base that fails to build is reported (`AppError`
`{ kind: "base_build", base: "web" | "tui" | <worker kind>, error }`) and fails only what needs it: the page and the
surface's files answer 503, the kind's workers fail their start (`worker failed to start`); the server keeps running,
and the next start builds again. The scan of the server's own code runs after the builds (it would compete with the
builds the first requests wait for).

Example 53 (one worker kind): `startServer` about 40 ms, the owner page answered about 50 ms after the start began, the
first worker request about 320 ms after (the worker base's build, about 170 ms, then the fork); with the builds on the
start's path it was about 560 ms. Example 56 (a web page): the owner page about 45 ms, the first page about 195 ms
(waiting for the web base). Each worker kind's base is written to `<dataDir>/cache/workers/<kind>/` at its first fork,
emptied and written again at every start and removed at close, only while the start holds the data directory's lock (a
build that ends after its start closed writes nothing; a later start owns the directory then), and workers are forked with
`NODE_COMPILE_CACHE=<dataDir>/cache/node` (unless the worker kind's `env` sets it): the same path at every start, so
Node's compile cache knows the files (example 53's first worker answers about 18 ms sooner than from a new temporary
directory). The server's own process loads its modules before the kit runs, so the kit cannot cache them: an app's
supervisor or start command should set `NODE_COMPILE_CACHE` (for example to `<dataDir>/cache/node`) for the server (a
minimal server's module loading then takes about 110 ms instead of 390 ms once the cache is warm). Measured on a
desktop (slayer, Linux x64, Node 24.4.1, warm file system).

## Internals

`app.ts` (`startServer`, the `App`), `worker.ts` (`startWorker`), `layout.ts` (the layout, private directories and
stores), `secrets.ts` (tokens, hashes, files of mode 0600), `sign-ins.ts`, `owner.ts` (owner link and token file),
`pairing.ts`, `files.ts` (`Files`, `FilesFolder`, the facet), `files-index.ts` (the index's tables, documents,
queries and changes), `blobs.ts` (blob files), `folder-views.ts` (live listings), `uploads.ts` (chunked uploads),
`files-copy.ts` (`copyFiles`), `info.ts` (start-data objects), `archive.ts` and `tar.ts`
(export and import), `ephemeral-sign-ins.ts`, and the optional plugins `users.ts`, `invite.ts`, `ephemeral.ts`.

## Web and terminal (slice 11)

With `web` the kit builds the page's base bundle from `web.entry`, publishes the `web` kind's plugin scripts and serves
the page through `web.page` at `web.paths` (`["/"]`), signed in unless `web.public` (`webSurface`,
`@earendil-works/chord/surfaces`); with `tui` the terminal's base bundle and the `tui` kind's scripts for launchers
(`tuiSurface`). Both base bundles resolve packages with the server process's conditions (`--conditions`/`-C` of its
flags and `NODE_OPTIONS`: a server started with `--conditions=source` serves pages built from Chord's source, never
`dist/`), or with `web.conditions`/`tui.conditions`. Plugin assets are served under `/_chord/web/assets/` (the plugins
component's `publicPath`).
`applyChanges` rolls out to the server, the workers, then the surfaces (`web`, `tui`: the new set published, clients
not waited for). Both base bundles are built right after the listen (see "Startup cost"); `app.web` and `app.tui` give
their hashes once built (`undefined` before, and when the build failed). The server also serves the `Themes` registry and
`ThemeChoice` (each principal's dark and light pick, kept in its store). Without `web` and `tui` an app has no client
surface (API only).
