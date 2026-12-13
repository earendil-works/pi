# plugins

The plugins component (slices 7c and 12, design §21 "Loading plugins and the reload loop" and "The plugin model"):
plugin directories and single-file plugins found, each facet built into a script by esbuild (its imports checked against
the app's versioned API) and evaluated on Node, loaded and reloaded per plugin, watched, rolled out, installed from git
or npm, and tested alone. A Chord app modifies itself (the owner or an agent edits a plugin while it runs), so this is
core machinery, no dev mode. Node-only (`fs`, esbuild, `vm`); the kernel stays portable and takes facets however they
were made. esbuild is an optional peer dependency of `@earendil-works/chord`, imported only here. Exported as
`@earendil-works/chord/plugins`; the plugin runtime alone (no esbuild, no watcher: what a worker evaluates with) as
`@earendil-works/chord/plugins/runtime`.

## For apps (`index.ts`)

```ts
const plugins = createPlugins({
  roots: [{ path: "./plugins", required: true }, join(dataDir, "plugins")], base: ["./src"], onError,
  api: { name: "@acme/app", versions: ["v3", "v2"],                                     // newest first
         files: { dir: appDir, modules: ["server", "worker", "web"], conditions: ["source"] } },  // published files
  kinds: { server: { platform: "node", hostPackages: ["@acme/app/v3", "@acme/app/v3/server", "@acme/app/v2"] },
           worker: { platform: "node", hostPackages: ["@acme/app/v3", "@acme/app/v3/worker", "@acme/app/v2"] },
           web: { platform: "browser", hostPackages: ["@acme/app/v3", "@acme/app/v3/web", "@acme/app/v2", "react"] } },
}, ctx);
await plugins.load(server, { kind: "server", core: [{ name: "@acme/core", facet: coreServerFacet }], modules }, ctx);
plugins.state                                         // { dirty, install, set, base: changed base files }, watchable
// onError gets PluginsError: a build's or reload's (BatchError), watch_failed, compare_failed (paths unread for descriptors)
await plugins.watchBase(baseBundle.inputs);           // a base bundle's record: what it read, compared with the files
const restartNeeded = await plugins.changedBase(ctx); // after a sweep: the base files `base` names, in order
const built = await plugins.build(plugins.state.value.dirty, ctx);
await plugins.rollout([plugins.step("server", server), workers.step("workers")], built, ctx);   // the app's order
```

- **A plugin** is a folder of a repository in one of the app's roots, named by its folder's path inside the root
  (`notes`, `acme-suite/polls`; segments of letters, digits, `.`, `_` and `-`, a first one perhaps a scope `@acme`): the
  name builds, marks, reload reports and installs know it by (decision "A plugin is a folder of a repository"). A root
  whose own `package.json` has `chord.plugins` is one repository; else every folder at its top is one, and a top folder
  `@scope` holds repositories as `node_modules` holds scoped packages. A repository's `package.json` may list its plugin
  folders, `"chord": { "plugins": ["./notes", "plugins/*", "!plugins/draft"] }` (paths, globs and `!` exclusions, as
  pi's `pi.extensions`; `.` the repository itself; globs follow links; a listed folder inside another listed one, or one
  without a facet file, is a problem); without a list the repository is one plugin, its facet files at its top or, when
  its top has none, in `src/`; neither found is a problem ("no plugin found: list your plugins in chord.plugins"). One
  file per facet kind the app names (`server.ts`, `worker.ts`, `web.tsx`, `tui.ts`; `.ts`, `.tsx`, `.js` or `.mjs`), its
  default export a facet. A plugin's **package** is the nearest `package.json` at or above its facet files inside its
  repository (none: no dependencies): its `dependencies` are bundled, `"chord": { "external": [...] }` keeps named
  packages external in Node builds (loaded from its `node_modules`, native addons included; they stay in Node's module
  cache until a restart); its **install top** is where `npm install` runs, the nearest directory above it inside the
  repository whose `package.json` lists it in `workspaces` (by npm's own rule, ported from `@npmcli/map-workspaces`),
  else
  its own. A package's `name` plays no role. Whether a `package.json` lists plugins is one rule (`pluginListing`), which
  discovery, `installPlugin` and `testPlugin` share. A **single-file plugin** is a file `<name>.<kind>.<ext>` at the top
  of a root that is no repository: the files of one `<name>` are one plugin (`layout: "file"`, `dir` the root),
  importing host packages only.
- `discoverPlugins(roots, { kinds }, ctx)`: `roots` are paths or `{ path, required }`. Lists each root, reads only
  `package.json` files, follows symlinks to real paths (a linked repository named by its link; a `chord.plugins` glob
  follows a link inside the repository while segments are left to match, never in a cycle, the plugin named by the path
  it matched; a glob reads a folder only while a remaining segment may match below it, a plain `*` the top alone);
  single-file plugins grouped by name. The first root wins a duplicate name, a repository's plugin a single-file one of
  its root. `{ plugins, problems }`: a root whose own `package.json` can't be read (none of its folders taken under
  another rule), a repository with no plugin found, an invalid `package.json` or manifest, a listed folder without a
  facet file or leaving the repository, a folder named no plugin name, two files of one kind, an invalid single-file
  name, a later duplicate, a plugin inside or around an earlier root's plugin directory (plugins never overlap: every
  path has one owner), or a required root that does not exist is a problem (with its `root` and `required`), not a
  plugin. Each `Plugin` records its `root`, its `repo`, whether that root is `required` and its `package` (`dir`, `top`,
  `dependencies`, `external`, and `hash`: of the bytes an install reads, its own with its install top's when that is
  another `package.json`).
- `buildFacet(plugin, kind, { hostPackages, platform, api?, plugins?, publicPath? }, ctx)`: one esbuild build from cold.
  Inlined: the plugin's own files, every other file of its root it imports by relative path (another plugin's, a
  repository's `shared/`, another repository's, also one linked into the root, which `plugins`, the discovery's, tells:
  copies, listed in `copied` and `inputs`, and the links a relative import went through in `links`, so an edit or a link
  pointing elsewhere (its directory's listing names another target) rebuilds the importer; decision
  "Contracts come from where the plugin's code came from"), and npm packages: a bare import from any source file
  resolves the Node way and must be in the `dependencies` of that file's nearest `package.json` inside its repository,
  its files lying, by their real paths, in a `node_modules` at or above that `package.json` up to its install top (a
  `file:` link out, a package's relative import or link leaving them, a stray copy above the install top: refused), each
  checked against that file's own `package.json`, never another file's (another path of a host package's package than
  the kind lists, `react-dom/client` beside `react-dom`, is refused wherever it is imported: bundled, it would be a
  second copy; the error names the paths the app shares); a package's own imports, once the build ends,
  against every `package.json` that admitted it (one copy serves them all); the result's `tops` name every install top a
  package was admitted from. A relative path leaving the root and a package outside those `dependencies` are build
  errors naming the file; a facet file linked elsewhere must be its plugin's. With `api` (slice 12 §1): an API import at
  a version the app does not list, a module the kind's `hostPackages` lack, two versions in one facet, and Chord itself
  (`@earendil-works/chord`, but `/plugins`) are refused. With `api.files` (`ApiFiles`: the API package's real `dir`,
  its own `modules` below a version, the `conditions` the build resolves with), a subpath of a listed version that is
  none of those modules (`@acme/app/v3/notes`: a plugin's contract the app publishes through an `exports` pattern)
  resolves from `dir` through the package's `exports` as Node resolves them (an exact key, else the most specific
  pattern, every `*` of the target replaced; under `conditions`, then `import` and `default`), never the importer's
  `node_modules`, and is inlined as a copy:
  in `copied` and `inputs`, with the files it imports by relative path, so an edit rebuilds every importer, whichever
  root it lies in; it counts as that version's import, and its own bare imports must be host packages. A plugin's root may lie under a `node_modules` (an app
  installed from npm with its plugins): only the path below the root counts. A single-file plugin imports host packages
  only (and the API's published files, whose own relative imports are the API's). External: host packages, `@earendil-works/chord/plugins`, the plugin's `chord.external` packages and Node
  builtins (Node builds; a browser build refuses both). Browser builds collect CSS into one stylesheet (`css`; a
  `*.module.css` file scoped to its plugin and file: its classes renamed `chord_<hash>_<file>_<class>`, its import
  esbuild's mapping, `composes` and escaped names included, `css-modules.ts`; a stylesheet's `url()` is an asset, an
  `@import`ed file plain CSS) and assets (`import url from "./icon.svg?url"`, `.wasm`) into content-hashed files
  (`assets`) under `publicPath`. Refused, with the file and line: `import.meta`, `__dirname`, `__filename` (each use,
  found through the script's source map), a literal dynamic `import("x")` and top-level `await` (pointing to
  `pluginFile`; a computed `import(x)` cannot be seen at build: it runs through the facet's `require`, which names the
  facet when it does not answer). The result is plain data: `{ kind: "script", source, digest, inputs, copied, css?,
  assets }` (a wrapped CommonJS script, minified, with an inline source map of positions only, relative to the plugin,
  so the digest is the same on every checkout; `inputs` hashed as esbuild read them) or `{ kind: "failed", errors }`,
  never a throw.
- `evaluateFacet(built, { hostPackages, plugin })`: `vm.Script` in this context under a stable filename per (plugin,
  kind, digest), the default export checked to be a facet. Its `require` answers the host packages (a CommonJS package's
  exports as they are, an ESM namespace wrapped once with `__esModule` so default and named imports both work),
  `@earendil-works/chord/plugins` with `pluginFile` bound to the plugin's directory, its package's `chord.external`
  packages and Node builtins from its package's directory; anything else throws naming the facet. A computed `require`
  is refused what the build refuses: another API version than the script's (the first one required pins it when the
  build saw none), Chord under an app's API, anything but host packages in a single-file plugin. No module map, no
  cache: an old facet's closures are collected once nothing holds them.
- `pluginFile(path)` (inside a facet script): the absolute path of a file of its own plugin; `..` out of it refused, and
  every path of a single-file plugin (it has no directory of its own).
- `mapStack(error)`: the error's stack with plugin scripts' positions mapped through their source maps
  (`notes/worker.ts:12:3`), for the app's reporters; nothing global. A script's map is kept while any evaluation of it
  lives (its facet, on any host, or the error its evaluation threw).
- `installDependencies(plugin, ctx, { npmCommand? })`: `npm install --omit=dev --legacy-peer-deps --ignore-scripts
  --no-audit --no-fund` at the plugin's install top (npm's git dependencies with a ref included): every plugin sharing
  that top gets its packages; a plugin without a `package.json` has none to install. A plugin inside another
  repository is a dependency on that whole repository, imported by path into it (`@bob/plugins/notes/contract.ts`) or
  through its `exports`.
- `installPlugin(source, root, kinds, ctx, { npmCommand?, roots? })` (`kinds`: the app's facet kinds, which discovery
  finds plugins by): `{ git, ref }` shallow-clones the ref (branch, tag or commit) into `<root>/<repository>`, `{ npm,
  version }` extracts the packed package into `<root>/<name>` (`<root>/@scope/name` for a scoped one); the repository's
  plugins are its `chord.plugins` folders, else itself; then the dependencies, once per install top. Returns their
  names. It claims the directory first (`mkdir`, no `recursive`), stages the repository in a hidden directory of the
  root, checks it as discovery does (its problems, overlapping plugins inside it, names) and renames it into place;
  refused: a root that is one repository (its `package.json` lists plugins: a folder put in it would be no plugin) or
  whose `package.json` can't be read, a ref, URL, name or version starting with `-` (git and npm get positional
  arguments after `--`), an invalid npm name or one naming no plugin folder, an existing directory (no updating in
  place), a repository with a discovery problem or no plugin, a plugin name another of `roots` has. On failure only what
  it created is removed; staging directories older than an hour (a crashed install's) are removed at the next one.
- `testPlugin(dir, { kind, modules, api?, kinds?, platform?, stubs?, principal?, address? }, ctx)` (`testing.ts`): the
  plugin (a folder, or a single-file plugin's file), discovered in the root that holds the nearest repository above it
  listing it in `chord.plugins` (else that repository taken as the root, else its parent folder as the root; the
  folder above a scope folder `@scope` for a repository inside one; a `package.json` above it that can't be read fails
  the test), built as production builds it (`kinds` by default `[kind]`; `api` required when `modules` hold versioned
  API modules) and evaluated with `modules`,
  loaded on a new host with a `:memory:` store beside `stubs`; every registry with contributions and no provider after
  the load is served by a collecting facet, again until no new one appears (`t.contributions(R)`: its entries).
  `t.unserved()` lists the names requests wait for unbound that nobody serves, `t.root(fn, ctx, { principal })` runs as
  any principal, `t.errors` holds what the host reported, `t.close(ctx)`.
- `createPluginRuntime()` (`runtime.ts`, slice 10 D11): loads and reloads hosts with shipped scripts, never builds.
  Per host it keeps each plugin's loaded facet; `load(host, { kind, core, scripts, modules }, ctx)` evaluates the
  complete set `scripts` (`PluginScript`: `{ plugin, built }`, plain data) with `modules` (the host packages, this
  process's instances, kept for the host's reloads) and calls `host.load([...core, ...facets])`; a plugin whose build
  or evaluation fails is left out, reported in the report's `failed` beside the host's own; when one of a required
  root is among them, `load` rejects with a `PluginError` (`required`, `failed`) after the host's load settled.
  `reload(host, scripts, ctx)`, one after another per host, passes the complete set: core facets and unchanged plugins
  (same digest from the same plugin directory: `pluginFile` binds it; ERNDL-1548) as the same objects, new scripts
  evaluated, loaded plugins not in `scripts` left out; a plugin whose build or evaluation failed is passed as its loaded
  facet (an added one left out) and named to `host.reload`'s `failed` option, so the host's closure rule sees it and its
  report lists it. What the host committed becomes the loaded set, also when the reload rejects `aborted` after its
  commit (`details.committed`). `runs(host)` is each loaded plugin's name and its script's digest and directory as of
  the runtime's last settled load or reload (a failed plugin keeps its loaded one, one never loaded has none, a reload
  aborted past its commit gives what it applied; while a reload is pending, also after its commit published, the earlier
  settled set), a new map per call; a host the runtime did not load throws (ERNDL-1296). Turns V8's compilation cache
  off (once per process).
- `createPlugins(options, ctx)`: `kinds` defines each facet kind: its builds' `platform` (`node`, `browser`) and the
  host packages they keep external (by specifier; the modules are given where scripts are evaluated). `roots` lists the
  roots in order, each a path or `{ path, required?, installed? }`: a root marked `installed` (the app ships it; it
  changes only by an upgrade, which restarts) is listed once, never watched and never read at an apply; Chord infers
  this from no path (D26, D210), and every other root is source. It starts the watcher and uses a plugin runtime.
  - `scripts(kind, ctx)`: the kind's complete current set, every discovered plugin's facet of it built at first use,
    then updated only by what ships the kind (a rollout step of that kind, a direct `reload`): what a worker starts
    with. `build` never changes it.
  - `load(host, { kind, core, modules }, ctx)`: `kind`'s current set loaded with the runtime.
  - `build(names, ctx)`: discovers again first, in full but over installed roots (each listed once, its first complete
    listing kept; D191: whatever discovery would find, a build finds, whatever events came; a plugin deleted or written
    just before is removed or added all the same), with the sweep's rules (D207): each discovery call takes a
    descriptor of the watcher's limiter under the caller's context and the close (none starts after it, and the caller
    stops waiting at once); a call that finds no descriptor is no answer: its root keeps its last complete listing whole
    (reported once, `compare_failed`; `set` stays until a discovery reads every root), and without one yet the discovery
    fails (the next use tries again); first uses at once share one first discovery. It builds every facet of `names`, of
    plugins discovered since, and of plugins that build otherwise now (`samePlugin`: their files moved, or another root
    wins them with the same files: its import rules and requiredness): `{ facets, plugins, removed }`, plain data
    (`plugins`: the built plugins as discovered, by name; a clone reloads the same). After a discovery, the plugins
    whose last build copied a file of a plugin directory no longer discovered are marked dirty and built too
    (`PluginWatcher.markReaders`). A plugin whose build fails keeps its loaded facet and stays dirty until an apply
    ships a successful build (its first build too); `apply` never ships a facet of its build that a newer build replaced
    meanwhile (the newer one stays current, the plugin dirty, with a retry mark if it had none), and builds and their
    records are retired per facet when discovery no longer has it. Only the latest build started of a facet publishes
    what it used (its cache entry, the watcher's record): a late, older one, or one of a plugin discovery forgot
    meanwhile, only returns its result; one made against a discovery that changed meanwhile is checked against the new
    one for the plugin directories that went.
  - `reload(host, built, ctx)`: applies `built` to the current set of the host's kind (its removed plugins and those
    rebuilt without a facet of the kind leave it, its facets replace theirs; applied and read in one step, so two
    reloads started together each pass their own) and reloads the host with that complete set.
  - `step(name, host)`: an in-process rollout step, one host named `name`. A step's `reload(built, ctx)` returns
    `{ hosts: [{ kind: "reloaded", host, report } | { kind: "stopped", host } | { kind: "failed", host, error }] }` (D12). `rollout(steps, built, ctx)`
    applies `built` to the current set of each step's kinds right before that step, runs the steps in order and stops
    at one that rejects (`stopped`); failed plugins and hosts do not stop it. It clears the dirty marks of the built
    plugins applied on every host of every step and unchanged since the build: a plugin whose build failed (whether or
    not a host reported it), failed on any host, or of a step's kinds on a host listed with an error, or with a built
    kind no step shipped, stays dirty. Given a copy of a build (not the object `build` returned), it clears no marks.
  - `installDependencies(name, ctx)` (a discovery first; the install of its top counts the bytes that discovery read as
    installed for every plugin sharing the top, their marks follow the latest bytes a discovery found (other bytes, or
    an event no discovery has seen yet, keep one), and they turn dirty, as does every facet whose build bundled a
    package from that top), `installPlugin(source, root, ctx)` (`root` one of the roots; marks `set`), `close()` (the
    watcher stops).
- **The watcher** (`fs.watch` on every directory of the roots, the base code and plugin directories linked from outside
  the roots, never on `node_modules` or `.git`; a root marked `installed` is discovered once and built but never
  watched, nor is a plugin it links; a directory appearing later under a watched one gets its watch, a root
  missing at `createPlugins` is not watched: the app builds on demand) marks, never applies: a changed file dirties
  every plugin whose facets read it (a copied contract every user; a change during a build is kept until that build says
  what it read; a directory removed or replaced in place dirties every plugin that used a file beneath it) and the
  plugin whose directory holds it (a discovery whose record of a plugin moved, a single file become a directory or a
  facet file added, dirties it and the next build rebuilds it; a plugin no longer discovered loses its builds and the
  files they read); a `package.json` a plugin installs from (its own, its install top's) sets `install`, and every
  discovery compares each plugin's package hash with what is installed for it (as first found, or as the last install
  read it): other bytes, a first `package.json` included, ask for an install, the same bytes clear a mark the discovery
  saw the cause of (and the next build reads the plugin's metadata again; a plugin the next discovery no longer has, or
  finds without a package, loses its install mark); a directory under a root, a
  facet file at a plugin's top, or a file at a root's top (a single-file plugin's appearing or disappearing) sets `set`;
  a single-file plugin's file dirties that plugin; `base` (the app restarts its hosts) is computed, not latched: it
  names, in order (empty when none), exactly the files that differ from what a running base artifact read (`base`, the
  server's own files and directories, hashed when the component is created; each `watchBase(inputs)`, a base bundle's
  record of the bytes it read), are gone, or are source files new in a base directory (ones the component's start
  inventory of the directory lacks, whatever a base bundle's record names); the list is kept from the comparisons
  (following the marks reads nothing; a revert whose event was lost stays named until the next sweep), one array,
  shared, until a comparison makes a file enter or leave it (a change of plugin marks only, or of why a file is named,
  keeps it); `changedBase(ctx)` answers that array after a sweep of the base paths and the comparisons it and events
  started, what an app answers as "restart needed" (a base change is applied by a restart, never live); a file a base
  read and a plugin uses (or holds) marks both: the plugin is dirty and the base compared; compared once when its watch
  starts (an edit since the build has no later event) and at each event, the reads of one path in order (the latest
  decides); a file two records read with different bytes stays marked, as does one whose record holds a hash no bytes
  have (the kit's latched post-start-edit rule, `src/node/app/README.md`).
  An event that changed no plugin's code marks nothing (an event says only that something about an entry changed, and
  Windows reports a read as one, its last access time): a directory still the one tracked there changed its attributes
  only (its entries' changes are events of its own watch; Linux names a watched directory by its own name in an event
  of its own); a file plugins read is marked only once its bytes differ from what one of them read, compared as the
  sweep compares them, its size and modification time first (as they were when its bytes were last found unchanged,
  nothing is read; a write that keeps both is left to the sweep before the next apply); and a `change` of a file no
  build read is none of the code of a plugin that has builds (they name every file they read). A file added or removed
  (a `rename`), a `package.json`, and any change in a plugin never built mark as before.
  Every ancestor of a base directory or of a recorded file's directory is watched alone too: an entry on that way
  created, removed, moved or replaced (an ancestor renamed, a directory made again) renews every base watch under it and
  compares its files. Each plugin mark records the generation of its latest change (generations only increase): a change
  during a build keeps the mark, however late an older rollout ends. A watcher that cannot watch reports `watch_failed`
  once; its watches stop, its sweeps go on.
- **The sweep** (`fingerprints.ts`, `content-reads.ts`; D136, D154, D172, D179): events alone would miss a save whose
  event is not delivered when an apply starts (or never is), and no timestamp is trusted. The watcher keeps what each
  reader read of every file it tracks: each file a facet's last build used (each facet's hash), the recorded base files
  (each record's hash), and what it last saw of each directory of its trees (missing, not listed yet, or listed: its
  identity, inode and birth time, and its entries with their kind, a link entry with its target; a tree's own directory
  kept while missing; never listed through a link: a link where a tracked directory was is that directory gone). A
  reader's hash goes with that reader, a file with its last; nothing under `node_modules` or `.git` is tracked, listed
  or read (also a plugin's files linked there, or base paths given there); an installed root's plugins are not tracked
  (D26, D210), and what a facet held goes once another root's win makes its plugin an installed root's (D207). What
  discovery reads is not tracked: every build runs discovery again in full but over installed roots (listed once) and
  takes its result (D191; about 2 to 8 ms for 19 to 100 plugins), a directory plugin whose `package.json` has other
  bytes asking for an install. `apply` first reads and hashes every tracked file (in 64 KiB steps) and lists every
  tracked directory (`sweep`; the cost in `docs/benchmarks.md`), one read per path, and marks what changed as its event
  would have: a directory's entries that came, went, are another kind or another link, a directory gone or replaced, a
  file whose bytes are not what one of its readers got (a same-bytes save rebuilds nothing; a reader on older bytes is
  rebuilt, also after a save during its build); a base file's read is its comparison (a revert clears; an addition is
  rechecked every sweep). A directory new to the watcher is listed in the same sweep through the limiter, recursively,
  and tracked with that listing (one it could not list is tracked unlisted, reported, and listed by the next sweep; one
  its own listing finds gone while its parent's names it, tracked or new, is left out of its parent's listing). What a
  sweep saw is what was last seen only after its marks (an aborted or closed sweep consumes nothing). Reads go at most 8
  at once (libuv's threadpool runs 4: more adds no throughput, only descriptors), a read still waiting when its context
  or the watcher ends dropped, without blocking, a regular file checked on the descriptor (a pipe there differs);
  nothing there, or something that cannot be what ran, differs; no descriptor free (the process is out of them) is no
  answer: read again by the next sweep (a new base file too) and reported, every such path of a sweep in one
  `compare_failed`. `apply` answers the base files changed after its sweep (`restartNeeded`) and, closed before its
  rollout, runs no step; `changedBase` sweeps the base paths. The close ends a sweep and a wait for comparisons and lets
  go of everything tracked (a build or discovery ending later holds nothing; a closed watcher answers what it knew).

## Examples

Each a folder in `test/examples/` with its hosts in `main.ts` and real plugin directories in `plugins/`:
`35-plugins` (load, edit, mark, build, roll out), `36-plugin-failures` (per plugin failures at startup and reload, the
closure rule, an abort after the commit), `37-plugin-imports` (what a facet may import, installs, the refusals),
`38-watch-and-rollout` (every mark, added, removed and dropped facets, stopped rollouts) and `39-browser-build` (a
browser build: stylesheet, assets by URL, plain data); with workers, `43-rollout` (a rollout over the server and its
running workers); the plugin model (slice 12): `49-plugin-api` (an app API with two versions and per-kind modules,
the refusals; its `app/` is the API examples 50-52 build against), `50-plugin-imports` (relative within a root, a git
dependency pinned to a commit, per-kind contract files, a required root), `51-single-file-plugin` and
`52-test-plugin`; `102-plugin-layout.ts` (one file: the layouts, Chord's names of plugins, where dependencies come
from and install, a `shared/` file copied and rebuilt). Authoring plugins: `docs/plugin-authoring.md`.

## Inside the directory

`discover.ts` (discovery: repositories, their plugin folders, single files), `build.ts` (one build, its import rules:
the API, the root's files, dependencies by the importing file's `package.json`, and input capture), `evaluate.ts`
(evaluation, the `require` a script gets, `pluginFile`), `stack.ts` (the source maps of evaluated scripts while their
facets live, `mapStack`), `install.ts` (dependencies, git folder packages, plugins from git and npm), `watcher.ts` (the
watcher and its marks, a JSON watchable), `base-inputs.ts` (what a base build read: each file's bytes hashed as
esbuild's loader gets them), `fingerprints.ts` (what each reader read of the tracked files, the tracked directories'
listings), `content-reads.ts` (the watcher's bounded, non-blocking reads of file contents and listings),
`css-modules.ts` (CSS modules scoped per plugin and file), `runtime.ts` (evaluated scripts as complete sets for the
portable `LoadedFacets` of `src/surfaces`, required roots, no esbuild), `plugins.ts` (the component: kinds, current
sets, `build`, `load`, `reload`, `step`, `rollout`, installs), `testing.ts` (`testPlugin`).
