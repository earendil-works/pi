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
const restartNeeded = await plugins.changedBase(ctx); // after a verify: the base files `base` names, in order
// select (optional): after every discovery, which plugins load (required or not) and which are excluded
//   select: async (found, ctx) => new Map([["ssh", { kind: "exclude", reason: "Turned off" }]])
plugins.discovery                                     // { plugins (chosen), excluded, shadowed, problems, choices }
const built = await plugins.build(plugins.state.value.dirty, ctx);
await plugins.rollout([plugins.step("server", server), workers.step("workers")], built, ctx);   // the app's order
// or both at once, one at a time: apply(steps, ctx); for some plugins: only ssh built or removed, other edits pending
await plugins.applyOnly((name) => name === "ssh", [plugins.step("server", server), workers.step("workers")], ctx);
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
- `discoverPlugins(roots, { kinds }, ctx)`: `roots` are paths or `{ path, required, installed, only, stack }` (`only`:
  just these plugin folders, a missing one a problem; a folder left out holds and claims no name in a stack). Lists each
  root, reads only `package.json` files, follows symlinks to real paths (a linked repository named by its link; a
  `chord.plugins` glob follows a link inside the repository while segments are left to match, never in a cycle, the
  plugin named by the path it matched; a glob reads a folder only while a remaining segment may match below it, a plain
  `*` the top alone); single-file plugins grouped by name. The first root wins a duplicate name, a repository's plugin a
  single-file one of its root. `{ plugins, shadowed, problems }`: a root whose own `package.json` can't be read (none of
  its folders taken under another rule), a repository with no plugin found, an invalid `package.json` or manifest, a
  listed folder without a facet file or leaving the repository, a folder named no plugin name, two files of one kind, an
  invalid single-file name, a later duplicate, a plugin inside or around an earlier root's plugin directory or a
  shadowed one's (plugins never overlap: every path has one owner), or a required root that does not exist is a problem
  (with the `root` whose listing reported it, `required`, the top-level `entry` of a root of repositories it came from,
  a link's name included, and what it `claim`s), not a plugin. **Roots in a stack** (`stack: "owner"`, ERNDL-1839): of
  two roots of one stack the earlier is more specific; a plugin whose name an earlier root of its stack holds is
  `shadowed` (`{ plugin, by }`, `by` the path of the holder), no problem, and so is one whose name such a root's problem
  claims (`NameClaim`: a repository folder that is no plugin claims its name and every name below it, a listed folder or
  single-file group that is no plugin exactly its name): a broken more specific copy keeps the name. Between roots of
  different stacks or of none, a taken name stays a problem. A shadowed plugin is never built, and owns its paths
  (`pathOwners`: the watcher's maps, the copy rules). `mergeRootListings` merges the roots' listings (each with its
  root's stack), as the plugins component does with its own. Each `Plugin` records its `root`, its `repo`, whether that
  root is `required` and its `package` (`dir`, `top`, `dependencies`, `external`, and `hash`: of the bytes an install
  reads, its own with its install top's when that is another `package.json`; `packageHashOf(own, top)` hashes bytes an
  app read the same way).
- `buildFacet(plugin, kind, { hostPackages, platform, api?, plugins?, publicPath?, hostExports? }, ctx)`: one esbuild
  build from cold.
  Inlined: the plugin's own files, every other file of its root it imports by relative path (another plugin's, a
  repository's `shared/`, another repository's, also one linked into the root, which `plugins` tells: the discovery's
  plugins that own paths, the shadowed ones too, `[...found.plugins, ...found.shadowed.map(({ plugin }) => plugin)]`
  (of a component's `PluginsDiscovery`, its excluded ones too: `...found.excluded.map(({ plugin }) => plugin)`):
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
  builtins (Node builds; a browser build refuses both). With `hostExports` (`HostExports`, `host-exports.ts`: an app's
  host packages read where its hosts load them, `{ dir, conditions }`, as the page's base build resolves; CommonJS, an
  `export *` of CommonJS and a package that doesn't bundle unknown), an ES import of a host package whose names are
  known goes through a stub re-exporting them, so an import of a name it lacks fails the build (`No matching export in
  "<package>" for import "<name>"`); a named import stays a property read of the package's `require`, a `require(…)`
  stays plain. Without it no host package is checked. Browser builds collect CSS into one stylesheet (`css`; a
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
  place), a repository with a discovery problem or no plugin, a plugin name another of `roots` has (kept or shadowed:
  its own claim of the directory may shadow it). On failure only what it created is removed; staging directories older
  than an hour (a crashed install's) are removed at the next one. A caller serializes an install into a root with that
  root's applies: an apply during it sees the claimed, still empty directory as a broken folder, which in a stacked
  root claims the name.
- `testPlugin(dir, { kind, modules, api?, kinds?, platform?, stubs?, principal?, address?, cache?, hostExports? }, ctx)`
  (`testing.ts`): the plugin (a folder, or a single-file plugin's file), discovered in the root that holds the nearest
  repository above it listing it in `chord.plugins` (else that repository taken as the root, else its parent folder as
  the root; the folder above a scope folder `@scope` for a repository inside one; a `package.json` above it that can't
  be read fails the test), built as production builds it (`kinds` by default `[kind]`; `api` required when `modules`
  hold versioned API modules) and evaluated with `modules`, loaded on a new host with a `:memory:` store beside `stubs`;
  every registry with contributions and no provider after the load is served by a collecting facet, again until no new
  one appears (`t.contributions(R)`: its entries). `t.unserved()` lists the names requests wait for unbound that nobody
  serves, `t.root(fn, ctx, { principal })` runs as any principal, `t.errors` holds what the host reported,
  `t.close(ctx)`. With `cache` (a `FacetCache`) the facet is taken from it while a kept one fits; with `hostExports` its
  build checks its ES imports of host packages, as `createPlugins`' do.
- `FacetCache` (`facet-cache.ts`, a test harness's; decision "A facet build cache for test harnesses"): `new
  FacetCache({ dir, under })` over the test run's own directory and the directories the run never changes (a
  checkout), `facet(plugin, kind, options, ctx)` gives the facet `buildFacet` makes: for a plugin whose root, folder,
  repository, linked repositories and API files lie in `under`, a facet one of the run's processes built and kept, when
  its key matches (the kind, the build options, the plugin's record, Node's and esbuild's versions) and every file it
  read is still that regular file, through no link, with the same bytes; else a new build, kept unless it failed, went
  through a link or bundled a package. A plugin elsewhere (a test's copy) is built every time. Each call gets its own
  object. Passed to `createPlugins` and `testPlugin` as `cache`; production passes none.
- `createPluginRuntime()` (`runtime.ts`, slice 10 D11): loads and reloads hosts with shipped scripts, never builds.
  Per host it keeps each plugin's loaded facet; `load(host, { kind, core, scripts, modules }, ctx)` evaluates the
  complete set `scripts` (`PluginScript`: `{ plugin, built }`, plain data) with `modules` (the host packages, this
  process's instances, kept for the host's reloads) and calls `host.load([...core, ...facets])`; a plugin whose build
  or evaluation fails is left out, reported in the report's `failed` beside the host's own (a failed build as
  `buildFailure(built)`, which an app shows for a build no host loaded); when a required one is
  among them (its shipped `Plugin.required`: the app's choice, else its root's), `load` rejects with a `PluginError`
  (`required`, `failed`) after the host's load settled.
  `reload(host, scripts, ctx)`, one after another per host, passes the complete set: core facets and unchanged plugins
  (same digest from the same plugin directory: `pluginFile` binds it; ERNDL-1548) as the same objects, new scripts
  evaluated, loaded plugins not in `scripts` left out; a plugin whose build or evaluation failed is passed as its loaded
  facet (an added one left out) and named to `host.reload`'s `failed` option, so the host's closure rule sees it and its
  report lists it. What the host committed becomes the loaded set, also when the reload rejects `aborted` after its
  commit (`details.committed`). `runs(host)` is each loaded plugin's name and its script's digest and directory as of
  the runtime's last settled load or reload (a failed plugin keeps its loaded one, one never loaded has none, a reload
  aborted past its commit gives what it applied; while a reload is pending, also after its commit published, the earlier
  settled set), a new map per call; a host the runtime did not load throws (ERNDL-1296). Turns V8's compilation cache
  off (once per process). With `{ codeCache }` (a `CodeCache` over the app's directory) a facet compiles from its kept
  compiled code, and its code is kept after its first run (decision "A facet's compiled code kept on disk").
- `createPlugins(options, ctx)`: `kinds` defines each facet kind: its builds' `platform` (`node`, `browser`) and the
  host packages they keep external (by specifier; the modules are given where scripts are evaluated). `roots` lists the
  roots in order, each a path or `{ path, required?, installed?, only?, stack? }`: a root marked `installed` (the app
  ships it; it changes only by an upgrade, which restarts) is listed once, never watched and never read at an apply;
  Chord infers this from no path, and every other root is source; roots of one `stack` shadow by specificity (as
  `discoverPlugins`). A record that changed under a name (another copy wins it) drops the name's builds at that
  discovery, so no kind's first set pairs it with another copy's build. It starts the watcher and uses a plugin runtime.
  A test harness passes `cache` (`FacetCache`): every facet build goes through it. With `hostExports`, builds check ES
  imports against the names the app's host packages export; a harness may share one `HostExports` across its process's
  components. **`select(found, ctx)`**
  (ERNDL-1839), optional: after every discovery (each build, the first use, an install's) the app chooses among
  `found.plugins` (the merged discovery, read-only: `shadowed` and `problems` with `root`, `entry` and `claim` beside
  them), answering per Chord name `{ kind: "load", required }` or `{ kind: "exclude", reason }`; one it does not name
  loads as its root says. `discovery` is a `PluginsDiscovery`: `plugins` the chosen ones (a plugin loaded with other
  requiredness is a new record carrying it, which ships to every host, so the server and every worker reject `load` on
  the same answer), `excluded` (`{ plugin, reason }`), `choices` (the map answered, by identity). An excluded plugin is
  one discovery did not find, on every host: never built, in no set, removed by the next apply that takes it when it
  runs, no failure or problem; it still owns its paths (an edit inside it asks for nothing, a copy of its file stays its
  root's and evaluates in the importer, its linked repository stays watched) and holds its name for installs (its
  `package.json` tracked, credited by an install at its top; it asks for an install once chosen). That sets it apart
  from a folder `PluginRoot.only` leaves out, which is not discovered at all: no row, no path owner, no name holder. A
  plugin answered required is required on every host; a required root's own discovery problems stay fatal whatever the
  hook answers. The hook reads `found` only: a call of the component's discovering methods (`scripts`, `load`, `build`,
  `apply`, `installDependencies`) from it waits for itself until the close. It rejects only without an answer or for
  what must stop the app: that discovery fails (`load` rejects with it, an apply ships nothing), the next use asks
  again. Discoveries run one at a time in the order they start, so its answers are installed in that order: the next
  starts once the one before installed, failed, or was cancelled (its caller's abort ends an active discovery and drops
  its late answer; a first use's discovery runs in the component's own context, so a first-use caller's abort ends only
  its own wait) or the component closed. A kind's first set made while a newer discovery is published is made again from
  that one. A `Built` reflects its discovery: an app serializes direct `build`, `rollout` and `reload` calls with its
  applies and never ships a `Built` after a later discovery excluded one of its plugins. **`applyOnly(which, steps,
  ctx)`**: `apply` for the plugins whose Chord names `which` takes (a switch, a source's link name and the names below
  it), on `apply`'s queue with its verify and discovery: it builds the taken plugins that are dirty, new or build
  otherwise now and removes the taken names that still run and are no longer chosen or found (a stray included); every
  other plugin keeps its marks for the next apply. The one limit: a kind's first set, made at its first use (the first
  worker, or this apply's step of a kind not used yet), takes every chosen plugin of it from the latest discovery (a
  facet built earlier is reused, its edit since still pending).
  - `scripts(kind, ctx)`: the kind's complete current set, every chosen plugin's facet of it built at first use,
    then updated only by what ships the kind (a rollout step of that kind, a direct `reload`): what a worker starts
    with. `build` never changes it.
  - `load(host, { kind, core, modules }, ctx)`: `kind`'s current set loaded with the runtime.
  - `build(names, ctx)`: discovers again first, in full but over installed roots (each listed once, its first complete
    listing kept: whatever discovery would find, a build finds, whatever events came; a plugin deleted or written just
    before is removed or added all the same), after the roots' first scans and with the file watcher's read rules: each
    discovery call takes a descriptor of the watcher's limiter under the caller's context and the close (none starts
    after it, and the caller stops waiting at once); a call that finds no descriptor is no answer: its root keeps its
    last complete listing whole (reported once, `compare_failed`; `set` stays until a discovery reads every root), and
    without one yet the discovery fails (the next use tries again); first uses at once share one first discovery. It
    builds every facet of `names`, of plugins chosen since, and of plugins that build otherwise now (`samePlugin`:
    their files moved, another root wins them with the same files, its import rules; or their requiredness changed),
    compared with the discovery as of its call (a discovery published meanwhile hides no change) and with a kind's
    first set made while it waited (a plugin it holds otherwise than now builds too): `{ facets,
    plugins, removed }`, plain data (`plugins`: the built plugins as discovered, by name; a clone reloads the same).
    After a discovery, the plugins whose last build copied a file of a plugin directory no longer discovered are marked
    dirty and built too (`PluginWatcher.markReaders`). A plugin whose build fails keeps its loaded facet and stays dirty
    until an apply ships a successful build (its first build too); `apply` never ships a facet of its build that a newer
    build replaced meanwhile (the newer one stays current, the plugin dirty, with a retry mark if it had none), and
    builds and their records are retired per facet when discovery no longer has it. Only the latest build started of a
    facet publishes what it used (its cache entry, the watcher's record): a late, older one, or one of a plugin
    discovery forgot meanwhile, only returns its result; one made against a discovery that changed meanwhile is checked
    against the new one for the plugin directories that went.
  - `reload(host, built, ctx)`: applies `built` to the current set of the host's kind (its removed plugins and those
    rebuilt without a facet of the kind leave it, its facets replace theirs; applied and read in one step, so two
    reloads started together each pass their own) and reloads the host with that complete set; the facets it took stay
    dirty (one host reloaded alone) until a rollout ships them everywhere.
  - `step(name, host)`: an in-process rollout step, one host named `name`. A step's `reload(built, ctx)` returns `{
    hosts: [{ kind: "reloaded", host, report } | { kind: "stopped", host } | { kind: "failed", host, error }] }`.
    `rollout(steps, built, ctx)` applies `built` to the current set of each step's kinds right before that step, runs
    the steps in order and stops at one that rejects (`stopped`); failed plugins and hosts do not stop it. The facets of
    the built plugins applied on every host of every step become their running records (below); a plugin whose build
    failed, failed on any host, of a step's kinds on a host listed with an error, or with a built kind no step shipped,
    stays dirty. Given a copy of a build (not the object `build` returned), it changes no record, and the plugins it
    shipped stay dirty. A rollout that stops leaves what its steps shipped so far dirty until a rollout ships it
    everywhere.
  - `installDependencies(name, ctx)` (a discovery first, `name` one of its chosen plugins; the install of its top counts
    the bytes that discovery read as installed for every plugin sharing the top at once, an excluded one too, then
    verifies: an edit while it ran still asks for an install; the chosen plugins installing at that top when it ends
    are latched dirty, not a copy that won a name meanwhile, as is every running facet whose build bundled a package
    from that top), `acceptInstall(accept, ctx)` (the same credit without npm: installs someone else ran, such as an
    author's own `npm install` in their folder; one discovery, `accept` judging each install top a plugin of it asks an
    install for, with all its sharers as read, excluded ones too; one verify after; the caller's abort or the close
    ends it while a judge runs, no judge starting after it, the tops credited before it staying credited),
    `installPlugin(source, root, ctx)` (`root` one of the roots; marks `set`), `close()` (the watcher stops).
- **The marks** (`watcher.ts`, `running-records.ts`, `base-records.ts`, on Chord's file watcher `../files/`; decision
  "One file watcher: changed is what differs from what runs"): computed by comparing disk with what runs, never latched
  from events, so a read (Windows reports one as an event), a `touch`, a `chmod`, a checkout or a save of the same bytes
  mark nothing, and a change and its revert leave no mark. The file watcher watches the roots (but an `installed` one),
  the base directories, the plugin repositories linked from outside the roots, and the directories of the files what
  runs read; `node_modules` and `.git` never. A facet's **running record** is the build that runs: the kind's first set
  (made at first use), then what a rollout shipped to every host of every step: the files its build read with the hash
  of the bytes it read (its own and copied ones), the targets of the links its imports and its facet file went through
  (every link of a chain, a directory's too, from the path esbuild selected: `preserveSymlinks`, each file handed back
  by its real path), the listing of each directory outside its plugin's folder one of its files lies in (and of that
  directory's parent for an `index.*` file: `shared/foo.ts` added beside `shared/foo/index.ts` changes what
  `../shared/foo` resolves to), and its plugin folder's files but its `test/` folder's (a test folder is never part of a
  folder view: a build that read from it compares it through listings, that folder and every directory beneath it),
  those three (its view, `BuildView`) as the file watcher's
  layout stood when the build started (after the trees' first scans and its folder's first listing) and still stands
  after a rescan of them at its end (`PluginWatcher.built`): a part the start did not show, or that changed while the
  build ran (also one that came back: the layout's names sets and link targets compare by identity), counts as
  differing, at most one extra rebuild (a change undone again between two scans, seen by esbuild alone, is the limit). A
  directory of the view first listed while the build ran is no change: the build is made again at once, with it listed.
  Plugin folders never nest (discovery refuses overlapping plugins), so a folder's files are its plugin's alone. A
  plugin is **dirty** while one of its facets' records differs from disk (a file's bytes, a link's target, a listing,
  the folder's files: any file added or removed in it, assets too), was built as another plugin record (`samePlugin`:
  its files moved, another root wins it), or is missing once its kind's first set exists (a plugin discovered since, a
  failed first build, one the kind's current set lacks: its removal shipped there, a step failed, and it was chosen
  again; before a kind's first set, nothing of it runs and nothing is dirty); while it still runs (a kind's
  current set, a running record) though discovery no longer has it (a removal to deliver: `build` names it removed until
  a rollout delivers the removal to every host of its kinds, a host failing a step delivering nothing of that step's
  kinds, and its records go only then, `retired`); or while it holds a **latched mark**, something disk cannot show: a
  failed build (until a successful build of it runs everywhere), a facet a newer build superseded at a rollout, a copy
  of a file of a plugin directory discovery no longer has (`markReaders`, at every discovery, a build's or an install's:
  `build` builds them unnamed until their mark clears; and a build that copied it before the directory went and runs
  after), an install of its dependencies (`installed`: it, every running facet that bundled a package from that top, and
  a build started before the install that runs after it). A latched mark clears once every running facet of its plugin,
  of each kind whose first set exists, comes from a build started after the mark (a mark set while a build ran survives
  that build's rollout; one kind's first set never clears another kind's mark). A plugin whose newer build was shipped
  but is not known to run everywhere is dirty (`notRunning`; one that never ran everywhere too, when a host took it: a
  removal pending until delivered; `ranNowhere` when none took it) until a rollout ships a known build of it everywhere:
  failed on a host, a built kind no step shipped, a rollout that stopped after a step shipped it, a copy of a build
  rolled out, a host reloaded alone (`reload`). What a build saw is kept with the build (a `WeakMap`, dropped at the
  close) until it runs. A plugin asks for an **install** while the bytes of its `package.json` (with its install top's,
  `packageHash`) are not the ones installed (as first found, or as its last install read them: a revert clears),
  kept per physical plugin: one found at another directory under its name (a link flipped to a fresh copy, another
  root's copy winning) counts its package as installed as found, a first `package.json` added in place asks, and an
  install that ends credits only a plugin still at the directory it ran in; the bytes are the last discovery's
  (through links as a read follows them, component by component, every file and link on the way wanted;
  `package-records.ts`) until a scan asked for at that discovery read them whatever their stamps
  (`FileWatcher.reread`); an install top no plugin has any more is forgotten. An install counts what its discovery read
  at once (whatever its caller does next), then verifies: an edit while it ran still asks. **`set`** (discover again) is
  latched: raised when an entry comes or goes where discovery looks (anything under a root or a repository linked into
  one from outside it, outside every plugin, a shadowed one included; a plugin's folder or its `src/`, a facet file at
  its top or in its `src/`, a single-file plugin's file) or a `package.json` a plugin installs from, or its
  repository's, holds other bytes through its links (each of a group edited together; an edit of the file it links to,
  or a link switched); cleared by a discovery that read every root and started after it (every discovery starts after
  the watched trees' first scans).
  **`base`** names the base files that differ from what a running base artifact read (the server's own files and
  directories hashed when the component is created; each `watchBase(inputs)`, a base bundle's record of the bytes its
  loader read) or are gone, and the source files new in a base directory (ones the start's inventory lacks, whatever a
  base bundle's record names), in order, each once: one array, kept until a file enters or leaves it (a change of plugin
  marks only keeps it, and a change that leaves the marks as they were publishes nothing); following the marks reads
  nothing. `changedBase(ctx)` verifies first; a file a base read and a plugin uses marks both; a file two records read
  with different bytes stays named, as does one whose record holds a hash no bytes have (the kit's latched
  post-start-edit rule, `src/node/app/README.md`). The marks are a JSON watchable, published at most once per microtask
  turn when they changed. A watcher that cannot watch reports `watch_failed` once; its watches stop, its sweeps and
  verifies go on.
- **Every save before an apply counts:** `apply` first verifies (`FileWatcher.verify`): every target is scanned and
  every file a running record, a base record or a package names is read and hashed whatever its stamp, so a save whose
  event is not delivered yet, or was lost, or one that kept the file's stamp counts (about 20 µs per file read, the
  lists and stats of every watched directory besides; `docs/benchmarks.md`). Between applies the scans trust a file's
  stamp unless it is racy (modified within 5 s of its read). No descriptor free (the process is out of them) is no
  answer: what was seen stays, the next scan looks again, and the paths are reported (`compare_failed`). `apply` answers
  the base files changed after its verify (`restartNeeded`) and, closed before its rollout, runs no step. The close ends
  a scan and the waits on it (a closed watcher answers what it knew, reading nothing).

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
from and install, a `shared/` file copied and rebuilt); `103-plugin-selection.ts` (the `select` hook: a plugin turned
off, a required one failing `load`, `applyOnly` switching plugins while another's edit stays pending). Authoring
plugins: `docs/plugin-authoring.md`.

## Inside the directory

`discover.ts` (discovery: repositories, their plugin folders, single files), `build.ts` (one build, its import rules:
the API, the root's files, dependencies by the importing file's `package.json`, and input capture), `evaluate.ts`
(evaluation, the `require` a script gets, `pluginFile`), `stack.ts` (the source maps of evaluated scripts while their
facets live, `mapStack`), `install.ts` (dependencies, git folder packages, plugins from git and npm), `watcher.ts` (the
marks, a JSON watchable over the file watcher), `running-records.ts` (each facet's running record and its comparison
with disk), `package-records.ts` (the packages compared with what is installed, manifests followed through links),
`base-records.ts` (the base records and the changed base files), `base-inputs.ts` (what a base build read: each file's
bytes hashed as esbuild's loader gets them), `css-modules.ts` (CSS modules scoped per plugin and file), `runtime.ts`
(evaluated scripts as complete sets for the portable `LoadedFacets` of `src/surfaces`, required plugins, no esbuild),
`plugins.ts` (the component: kinds, current sets, `build`, `load`, `reload`, `step`, `rollout`, installs), `testing.ts`
(`testPlugin`).
