# Changelog

## [Unreleased]

### Breaking Changes

- Scripts run on [djs](https://github.com/earendil-works/djs) (`@earendil-works/djs`) instead of QuickJS (`quickjs-wasi`). The djs module is part of djs's code and bundles with the host out of the box (esbuild, Bun, rolldown, Vite, webpack, Wrangler): leave the `wasm` option out, and drop build steps that copy `quickjs-wasi/quickjs.wasm`. A `wasm` option, where given, must be the djs module (`loadCodemodeWasm(location)`).
- The messages between `RemoteCodemodeSandbox` and its remote changed, and are opaque now: deploy a remote and its clients from the same version, and pass `CodemodeRemoteRequest`, `CodemodeRemoteMessage`, and `CodemodeRemoteReply` through unchanged. The only reply a transport makes itself is `{ type: "stop" }`. A client and a remote of different versions refuse each other with an error that says so. An `execute()` on a remote is a session with the protocol of a worker thread: the client drives the VM, so calls, deadlines, and records behave as on the other sandboxes.
- `CodemodeSandboxBase` is exported as a type only. No longer exported: the worker protocol types (`HostToWorkerMessage`, `WorkerToHostMessage`, `VmStartData`), `MAX_OUTPUT_CHARS`, `MAX_OUTPUT_ITEMS`, `MAX_STORE_VALUE_CHARS`, `MAX_STORE_TOTAL_CHARS` (the limits stay, see the README), `DEFAULT_REMOTE_MEMORY_LIMIT_BYTES`, and `cloudflareQuickJSWasm` (Wrangler bundles the djs module without it).
- Scripts run in strict mode (1.7.0 compiled them in sloppy mode): assigning an undeclared name (`x = 5`) throws a `ReferenceError`, and `with` is a `SyntaxError`. Built-ins and built-in globals are frozen: a script that patches one gets a `TypeError` instead of a patch that is ignored.
- Local time is UTC in every run: `getTimezoneOffset()` is 0, and `getHours()`, `toString()`, and dates parsed without a zone use UTC. 1.7.0 used the host's time zone outside `start()`.
- `start()` runs report the engine as `djs <build hash>, heap …, fuel …` to `onStarted` (`djs (remote)` on `RemoteCodemodeSandbox`; the fuel is the run's CPU budget, `none`, or `remote`), so a run recorded on QuickJS does not replay.
- `start()` refuses a tool whose `jsName` is not `toCodemodeIdentifier(name)`: a script reaches each tool under that identifier only.

### Added

- `@earendil-works/pi-codemode/remote`: `RemoteCodemodeSandbox` and its types alone, for a Worker or page that runs no VM itself. It never loads djs's wasm module (only `@earendil-works/djs/core`), so Wrangler does not upload the module with the agent's Worker.
- Scripts may be TypeScript; types are erased.
- `modules` on every sandbox (`CodemodeModule`): tools a script imports from a module path (`import { search_issues } from "@mcp/github"`, `import * as gh from "@mcp/github"`) instead of calling them on `tools`, for example one module per MCP server. Calls from an import carry the module's specifier as `module` (`CodemodeHostCall`, `CodemodeDelivery`, and `result.calls`).
- `begin()` and `resume()` on every sandbox: runs the host drives (`CodemodeDrivenRun`), which it saves while the script waits (`save()` gives a `CodemodeSaved`, opaque JSON, and the results applied since the last save as `CodemodeDelivery`s) and continues later in another process. When a newer djs refuses a snapshot, `resume()` asks for the saves' deliveries and begins the script again from them. `serveCodemodeStep()` and `CodemodeRemote.step()` run them on a remote, one RPC per step (`CodemodeStepRequest` and `CodemodeStepReply`, opaque: pass them through unchanged); a resume there takes no RPC until its first step. `close()` disposes the runs `begin()` and `resume()` made. A saved run carries its format version: one saved in a format this version does not read is refused with an error that says so.
- `missingToolHint`: a read of a tool that does not exist names the close matches, and ends with this hint.

### Changed

- `start()`: a call's `id` counts the calls the run hands to `onCall`, as before; calls the script made in its last step without awaiting them are never handed out, and `run.dropped` lists them once the run ended. New options `modules` and `missingToolHint`. In a deterministic run a `WeakRef` never loses its target, where 1.7.0 had no `WeakRef` and `FinalizationRegistry`.
- `interruptBudget` and `maxInterruptBudget` keep their names and values (100000, `DEFAULT_INTERRUPT_BUDGET`, is about 2 s of computing) but count the VM's work in this package's own unit instead of QuickJS's polls: only computing counts, never waiting on tools, a saved run carries what it used, and long built-in calls stop at the budget.
- `CodemodeSandbox` runs each script in a worker of its own, as before; a deadline, an abort, or `close()` stops the VM, also inside a long built-in call, and terminates the worker. `InlineCodemodeSandbox` runs the VM on the calling thread and yields to the event loop every 10 ms while a script computes; a long built-in call runs until it ends or the CPU budget does.
- Calls a script made in its last step without awaiting them are never run, and are reported as `cancelled`. Calls made earlier and still running when the script ends are aborted as before.

### Deprecated

Each warns once per process (`PI_CODEMODE_DEPRECATED`) and goes in a later release:

- `loadQuickJSWasm()`, now the djs module: use `loadCodemodeWasm()`. It does not warn: it is the same function.
- QuickJS's module (`quickjs-wasi/quickjs.wasm`) given as `wasm`, as hosts that bundle the engine did: the sandbox loads djs's own module instead; leave the option out.
- `registerTool()`, `unregisterTool()`, and the `tools` and `globals` getters: pass `tools` and `globals` to the constructor.

## [1.7.0] - 2026-11-27

## [1.6.1] - 2026-11-25

## [1.6.0] - 2026-11-20

## [1.5.2] - 2026-11-10

## [1.5.1] - 2026-11-09

### Added

- Added `resolveSchemaRef(ref, root)`, which returns the subschema a local `$ref` (`#`, `#/$defs/Item`) names in a schema, with URI-decoded and JSON Pointer unescaped segments ([#11803](https://github.com/earendil-works/pi/issues/11803))

### Fixed

- Fixed `schemaToType()`, `renderDeclarations()`, `renderToolSignature()`, and `renderToolSample()` throwing `URIError` for a local `$ref` with a malformed percent escape (`#/$defs/%E0`), so one such tool schema failed every caller that renders all tools. The reference now renders as `unknown`, like a reference that names nothing ([#11803](https://github.com/earendil-works/pi/issues/11803))
- Fixed `console.*` output and thrown non-Error values in scripts showing `NaN`, `Infinity`, and `-Infinity` as `null`; they now print as `text()` prints them ([#11901](https://github.com/earendil-works/pi/issues/11901))

## [1.5.0] - 2026-11-02

### Changed

- README: the codemode tool example builds its parameters with `@earendil-works/pi-schema` instead of TypeBox.

## [1.4.0] - 2026-10-21

## [1.3.0] - 2026-10-15

### Breaking Changes

- Worker-backed results and `close()` now settle after requesting shutdown, not after worker exit. Hosts that require actual exit must track `onWorkerStarted(exited)` or retain capacity through `acquireWorker()`'s release callback

### Added

- Added `CodemodeSandbox`'s `onWorkerStarted(exited)` callback so hosts can count a worker against concurrency limits until it actually exits, independently of its script result
- Added `CodemodeSandbox`'s `acquireWorker()` hook to reserve shared capacity before starting a worker and release it only on actual exit or constructor failure

### Fixed

- Fixed aborts, timeouts, and `close()` waiting for worker termination on Bun while a non-interruptible built-in runs; shutdown now requests termination without waiting for exit ([#10748](https://github.com/earendil-works/pi/issues/10748))

## [1.2.0] - 2026-10-12

### Breaking Changes

- Removed `MCP_TYPESCRIPT_PREAMBLE` and `mcpStructuredContentSchema()`. `renderToolOutputType()` and the declarations built on it render every output schema as its own type and no longer turn MCP `CallToolResult` schemas into `CallToolResult<T>`; describe MCP results in the output schema instead

### Added

- Added `RemoteCodemodeSandbox`, which runs each script's VM in another isolate while tools run in the caller. `CodemodeSandboxDurableObject` from the new `@earendil-works/pi-codemode/cloudflare` entry is its remote end, deployed as its own Cloudflare Worker. `examples/cloudflare` shows the setup
- Added `InlineCodemodeSandbox`, which runs the VM on the calling thread for runtimes without worker threads. Its `interruptBudget` limits scripts that compute without awaiting a tool
- Added the `@earendil-works/pi-codemode/portable` entry, which has no Node imports, and `CodemodeSandboxBase`, the API all three sandboxes share
- Added `sandbox.start()`, a deterministic run whose calls the host answers itself (`onCall`, `run.deliver()`), so a host can replay a script after a restart: a virtual clock from `startedAt`, randomness from `seed`, UTC, no `WeakRef`/`FinalizationRegistry`, results applied in the order the host numbers them, the VM's fingerprint (`onStarted`), the calls issued after each result (`onIdle`), and whether the run has its outcome (`run.finished`). Works with every sandbox; `execute()` is unchanged

### Changed

- `schemaToType()` and the declarations built on it show property constraints the TypeScript type cannot express as tags on the property's comment line, such as `// @integer @minimum 0 @maximum 30000 @default 0`. Covered keywords: `integer`, numeric bounds, `multipleOf`, string length, `pattern`, `format`, array length, `uniqueItems`, non-null `default`, and `deprecated`; constraints of nullable `anyOf`/`oneOf` fields are read from the non-null branch, and draft-04 boolean `exclusiveMinimum`/`exclusiveMaximum` are shown as exclusive bounds. Property descriptions now also split on U+2028/U+2029. A type over `maxChars` is rendered again without tags before it becomes `unknown` ([#10707](https://github.com/earendil-works/pi/issues/10707))
- `image()` errors describe the accepted image block as `{ type: "image", data, mimeType }` instead of an MCP image block
- The VM now polls for interrupts while it drains promise jobs, so a script such as `while (true) await null` is stopped at the same points as a synchronous loop

### Fixed

- Fixed `parseCodemodeSource()` ignoring a `// @options:` line that is not the first line, so its `timeout_ms` never applied; it now throws `CodemodeSourceError` ([#10631](https://github.com/earendil-works/pi/issues/10631))
- Fixed `CodemodeSandbox` failing with a broken bridge error when the host runs under `node --watch` on Node 24 or 26, which posts `watch:import`/`watch:require` messages on the worker channel ([#10725](https://github.com/earendil-works/pi/issues/10725))

## [1.1.0] - 2026-10-07

### Added

- Added `console: true` to text output items produced by `console.*`, so hosts can tell them apart from `text()` output

## [1.0.4] - 2026-10-05

### Changed

- Built-ins are frozen and built-in globals are read-only before the script runs, so patches such as `Array.prototype.toJSON = ...` have no effect. Instances can still override `constructor`, `name`, `message`, `toString`, `toLocaleString`, `valueOf`, `toJSON`, and `Object.prototype` members ([#10444](https://github.com/earendil-works/pi/issues/10444))

### Fixed

- Fixed a script that patched built-ins crashing the host process and leaving `execute()` unsettled. Malformed payloads from the worker now fail the execution with a `sandbox` error ([#10444](https://github.com/earendil-works/pi/issues/10444))

## [1.0.3] - 2026-10-05

## [1.0.2] - 2026-10-04

## [1.0.1] - 2026-10-03

### Fixed

- Fixed scripts that print in a loop growing the host's memory until it crashes: output is limited to `MAX_OUTPUT_CHARS` (16 Mi) characters and `MAX_OUTPUT_ITEMS` (100000) items, and a script past either limit fails with a `RangeError` ([#10283](https://github.com/earendil-works/pi/issues/10283))

## [1.0.0] - 2026-10-01

### Added

- Added `renderToolOutputType()`, the type a tool call resolves to.

### Changed

- Reading a member of `tools` or of a global namespace that does not exist now throws an error naming the close matches, instead of returning `undefined`. Use `"name" in tools` to check for a tool. `store()` size errors explain what the store is for.

## [0.99.2] - 2026-09-30

### Changed

- Allowed `CodemodeSandbox.workerUrl` to be a string, as required for embedded worker entrypoints in Bun compiled executables ([#10204](https://github.com/earendil-works/pi/issues/10204)).

### Fixed

- Fixed `image()` accepting malformed base64 data and unsupported image types. It now throws a `TypeError` unless the data is valid base64 of a PNG, JPEG, GIF, or WebP image, derives the MIME type from the image signature instead of the declared type, and strips line breaks from wrapped base64 ([#10215](https://github.com/earendil-works/pi/issues/10215)).

## [0.99.1] - 2026-09-29

## [0.99.0] - 2026-09-29

### Added

- Initial spike: `CodemodeSandbox` runs model-written JavaScript in a worker thread and exposes injected tools as `tools.<name>(args)` async functions.
