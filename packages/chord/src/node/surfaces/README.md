# surfaces (server side)

The web and terminal surfaces' server side (slice 11 §1, §4; decisions "Slice 11, P3" and "P5"):
`@earendil-works/chord/surfaces`. The app kit (`startServer({ web, tui })`) creates them; by hand:

```ts
const web = webSurface({ plugins, entry: "./src/web/main.ts", page: (request, assets) => shell(request.nonce, assets), paths: ["/"], public: false }, ctx);
const tui = tuiSurface({ plugins, entry: "./src/tui/main.ts" }, ctx);
// web.facet, tui.facet among the server's core facets; web.step("web"), tui.step("tui") after the server's in a rollout
// after the server's load (and its listen): the base bundle and the kind's first set; never rejects
const built = await web.build();      // { kind: "built", base, inputs } | { kind: "failed", error }; web.built after
if (built.kind === "built") await plugins.watchBase(built.inputs);   // an edit of what it read asks for a restart
web.close(); tui.close();             // at the server's close, before HTTP drains: a build under way ends, its child killed
```

- **Base bundles** (`bundle.ts`, `surface-build.ts`): built once by `build` (the kit: right after the server listens,
  every start from the files as they are then; never again until a restart: a change of a file it read is named in
  the plugins component's `base` once the app recorded `inputs`, decision "A base change answers restart needed") by
  esbuild from the entry (its imports inlined once: the app's API for the kind, Chord, React), named by the hash of
  all its outputs. A page's: an ES module `base.<hash>.js` (a module of its own importing the entry, so a chunk
  importing the entry back imports a chunk of it, and the entry's code runs also under `"sideEffects": false`), its
  CSS `base.<hash>.css`, assets under `assets/`, and its chunks under `lazy/` (decision "Lazy page modules", below).
  A terminal's: one CommonJS script the sandbox evaluates from memory with its own `require` (the allowed builtins
  only). Output paths are keyed relative to the build's output root (`base.js`, `lazy/…`), so native Windows paths
  serve the same. Every route of the surface (its files, its `base` hash, the page, a launcher's start) waits for the
  build and starts it when nothing did; a base that does not build makes them answer 503 (the surface's `build`
  resolves `failed` with esbuild's error, the app reports it) and fails the surface's rollout step; the server runs on.
  The build runs in the base child (`base-process.ts`, `base-child.ts`: one child process per build or scan, which
  answers over IPC and exits, taking esbuild's memory with it; "no answer" is decided once its IPC channel closed), in
  the context the surface was made with: its abort or the surface's `close()` kills the child. A surface given a
  `memo` (`BuildMemo`, `build-memo.ts`: a test harness's, decision "A build memo for test harnesses") takes the base
  bundle another surface of the process built for the same request (entry, platform, prefix, conditions, tsconfig)
  and forks no child. The memo keeps it for the process's life, checking nothing: the harness's contract is that the
  memo's directories do not change meanwhile, and `changedInputs()` names the kept inputs that did, for the harness to
  fail loudly at its exit. The same memo keeps worker bases for the workers component (`createWorkers({ memo })`,
  `workerBase`, by entry and conditions). Only an absolute, normalized entry naming a file whose real path lies under
  the memo's directories is kept, a page's or a worker's; any other (a relative one, one not normalized, a link out, a
  directory) is built every time. The surface resolves its conditions once, for the key and the build alike; its wait for
  another surface's build ends at its own close. Packages resolve with `conditions` (the surface's option), by default
  the server process's (`processConditions(process.execArgv, NODE_OPTIONS)`: the `--conditions`/`-C` flags of both,
  `NODE_OPTIONS` split as Node splits it, quoted values included); a page's build adds `module`, which esbuild's
  defaults have and custom conditions drop. `inputs` is every file the build read with the hash of its bytes as its
  loader handed them to esbuild (`BaseInputs`): the kit's `base` mark compares with them.
  - **Lazy chunks:** each literal `import("…")` in the page's base code is a chunk named by its content, fetched at
    the first call (the browser's module map keeps it: one fetch, one instance); the modules it shares with the script
    (React) are in shared chunks both import, which the page preloads (`BaseBundle.preload`,
    `<link rel="modulepreload">`); a chunk's CSS is in the base's stylesheet; its inputs are recorded with the rest.
  - **Refused:** a fully dynamic `import(x)` anywhere the base bundles, in a package it imports too, and a literal one
    whose file does not resolve (also when the call catches its failure): the build fails, naming the file and line.
    A template (`` import(`./langs/${name}.ts`) ``) or a conditional (`import(ts ? "./ts.ts" : "./js.ts")`) target is
    esbuild's to expand: every file it can match is a chunk and an input, and a file added to that folder later is
    picked up only by a restart.
  - **Order of side effects:** esbuild moves a module the script and a chunk share into a shared chunk, which runs
    before the script's own code. A module that needs another's side effect imports it itself, never relying on the
    entry's import order: with `main.ts` importing `./polyfill.ts` (it sets `globalThis.readTheme`) and then
    `./theme.ts` (`export const theme = globalThis.readTheme()`), a lazy module importing `theme.ts` moves it ahead of
    the polyfill and the page fails to start; `theme.ts` importing `./polyfill.ts` itself keeps the order.
  - **A failed load stays failed:** a chunk whose fetch failed (offline, a 503) rejects every later `import()` of it in
    that page until a reload (the browser keeps the failure in its module map). An engine shows the error and offers
    no retry in place.
  - **Plugins and terminals:** plugins keep no `import()`; a terminal's base inlines it.
- **Published scripts** (`published.ts`, `current.ts`): the kind's current set (`plugins.scripts(kind)` at the build,
  `plugins.current(kind)` at each rollout step) as registered scripts `<prefix>plugin/<name, / as ~>.<digest>.js`, their
  CSS beside them as `<name>.<digest>.<hash of the CSS>.css` (a change of only the CSS keeps the script's digest; each
  script with its inline source map), plugin assets under `<prefix>assets/` (the kit's
  `publicPath`), and the combined file `<prefix>plugins.<hash>.js` (without source maps: a browser reads one per file);
  a plugin whose new build failed keeps its last script, CSS and assets (reported, stays dirty); the files of the last
  four sets stay served; a plugin's files are encoded once, when it is first published, and shared by every set that
  shows it. `pagePosition(url, line, column, fn?)` (on the web surface, read only; `script-positions.ts`, decision
  "Page positions in published scripts") says where a position a page's stack names in a kept set's file is in its
  plugin's sources: `{ plugin, source, line, column, name? }`, `source` relative to the plugin's directory. A plugin's own
  script maps through its inline map; the combined file through the part holding the line (each part's first line is
  kept when the file is made), then that script's map. Given the frame's function as the stack names it (`fn`,
  minified), `name` is its original name, read from the map at its nearest whole-word occurrence before the position
  (its declaration); without, the original name of the identifier at the position. A map is parsed at its script's
  first lookup and kept in a `WeakMap` by the published script, so it goes with the last kept set showing it; a file of
  no kept set answers `undefined`. Terminal plugins have no assets (a Node build refuses them). The scripts objects (`WebScripts`,
  `TuiScripts`, version 2) show where the scripts stand: `{ kind: "building" }` until the first set, then
  `{ kind: "built", set }`. They derive from a local object (`chord.web.current`, `chord.tui.current`) that follows the
  surface build's state with `self.follow`: nothing is pushed, so a client holding it during the build (one reconnecting
  to a restarted server) gets the first set when it lands; a rollout step publishes without waiting for clients and
  reports the plugins added, changed and removed against the set before.
- **Files** (`served.ts`): `Cache-Control: private, max-age=31536000, immutable` (the baseline's `no-store` overridden
  for these routes only). A script, stylesheet, SVG, JSON or WebAssembly file of 1 KiB or more goes Brotli-compressed
  (`Content-Encoding: br`, `Vary: Accept-Encoding`) to a request whose `Accept-Encoding` names `br`: compressed at
  quality 5 on the thread pool at its first such request (a three-megabyte bundle in about 40 ms, to a fifth of its
  size), kept beside the file as long as the file is served (a `WeakMap`), so a page reached through a relay or a
  tunnel sends its bundles over the server's uplink at a fraction of their size. Other files, and clients that don't
  accept Brotli, get the bytes as they are. An app serving the files itself passes the header to `file(path, accepts)`.
- **A page's load:** the page, two scripts (the combined plugins file, deferred, then the base bundle, a module script:
  both run in document order once the page is parsed), the base's shared chunks if any (preloaded), and one stylesheet
  per plugin that has CSS (beside the base bundle's own); the bootstrap (written before the stylesheets) names each plugin's
  stylesheet, so the page knows which `<link>` goes with which plugin's code, and records how each one's load ended (a
  failed load, an HTTP error too, is loaded again by the next update).
- **Web routes** (`web.ts`): `GET /_chord/web/:file`, `plugin/:file`, `assets/:file`, `lazy/:file` (signed in unless `public`), `GET
  /_chord/web/base` (public, `no-store`: an outdated page asks it), the page at `paths` (`page: true`, signed in unless
  `public`). CSP additions: `style-src 'self'`, `img-src 'self' data:`, `font-src 'self'`. Scripts only from `/_chord/web/` (the HTTP component's `scripts`: `script-src` is that path of the request's origin
  and the nonce, so no other same-origin response runs as a script). `PageAssets` (`bootstrap`,
  `script`, `preload`, `plugins`, `styles`) and `pageScripts(assets, nonce)` for the app's template.
- **Without routes** (`routes: false`, decision "Surfaces for an app with its own HTTP stack and styling"): the
  surface's facet serves the scripts objects only; the app serves `file(path)` (an `HttpResponse`: the file forever,
  404, 503 when the build failed), the page with `pageAssets()` (and `pageScripts`) and `base()` (the hash an outdated
  page asks) itself, with its own access rules and CSP. `buildBase` and `pageBootstrap` build a page offline (a static
  page, `startPage({ follow: false })`).
- **A Node entry's scan** (`node-base.ts`): `nodeBaseInputs(entry, conditions,
  context)` records the static import graph of Node code with its bytes' hashes, in the base child (the app kit's record
  of the server's own code); a static import of a file that does not resolve is recorded as gone, a dynamic import or
  a package that does not resolve is left out. `editedSince(inputs, since)` marks every file edited after `since` (when
  its code was loaded) as changed, for a scan made after the code loaded.
- **Resolution** (`BaseResolution`): a base's packages resolve with the server process's conditions, or the given
  ones; a server whose loader resolves workspace packages through a tsconfig's `paths` (p2's source resolver, a
  checkout without `dist/`) passes `tsconfig`, and the base resolves through the same `paths`. Otherwise no
  tsconfig.json is read.
- **Terminal routes** (`tui.ts`): `GET /_chord/tui/start` (`TuiStart`: base hash, script, combined; signed in), `GET
  /_chord/tui/base` (public), the files (signed in).

Examples: `56-web` (a page, two web plugins, an edit applied in place), `57-tui` (a sandboxed terminal client),
`58-themes` (a theme plugin restyling a page and a terminal live), `59-chat` (a chat: one worker per channel, uploads
through the kit's `Files`, a page and a terminal live in one room, pick-a-name login).

Tests: `test/node/surfaces/`.
