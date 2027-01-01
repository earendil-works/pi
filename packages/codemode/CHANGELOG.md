# Changelog

## [1.13.0] - 2027-01-01

## [1.12.0] - 2026-12-25

## [1.11.0] - 2026-12-21

### Changed

- `CODEMODE_DESCRIPTION` says the sandbox has no Node or browser APIs (`process`, `require`, `fs`, `fetch`, timers), so models stop writing `process.cwd()` and the like into scripts

## [1.10.0] - 2026-12-11

### Added

- Pending namespaces: `CodemodeExecuteOptions.pendingNamespaces` names namespaces whose tools may arrive while a script runs, such as an MCP server that is still connecting. A member under one that `tools` lacks (`tools.mcp__x__t`, `tools.mcp__x.t`, `tools.mcp.x.t`, `tools.MCP.X.T`; under nested ones the longest) calls `executePending(name, args, context)` with the namespace's name and the rest as written instead of throwing that it does not exist; `CodemodeRunOptions.pendingNamespaces` does the same for deterministic runs, whose calls go to `onCall`. `comparableName()`, `findToolNamed()` and `pendingNamespaceOf()` (main and `/portable` entries, and the new `/names` entry with `toCodemodeIdentifier()`) are how hosts match such names to tools, as the sandbox matches members. `DiscoveryNamespace.pending` lists a namespace without tools as connecting in `codemodeSection()` and `api()`, whose searches name the connecting namespaces they could not search; `namedNamespaces()` says which namespaces a lookup names, for a host to wait for
- Members compare by their `__`-separated segments without case and punctuation also once a namespace's tools are there (`tools.MCP.Docs.Search`), and a member that matches a tool that way wins over a namespace below it

## [1.9.1] - 2026-12-10

## [1.9.0] - 2026-12-09

### Added

- Added `@earendil-works/pi-codemode/discovery`: `discover(catalog, global, args)`, which answers the discovery globals over one catalog of tools and namespaces: `api(...)` (namespaces, tools by name in any spelling (`notes.list` and `list` find `notes__list` in namespace `notes`; a spelling that fits several tools shows them all), and searches, in compact TypeScript; a large namespace as an index of its tool names) and the existing `searchTools()`, `describeTool()` and `describeNamespace()`. A search hit shows a short description whole; a search within namespaces small enough to show whole shows them whole. `CODEMODE_DESCRIPTION` and `codemodeSection(catalog, budget, inline?)` are what hosts tell the model up front: the code mode tool's description and the prompt section that lists namespaces one line each, tool names, and declarations within a token budget. `searchCatalog(catalog, query, limit)` ranks the catalog's tools (BM25) for a host's own tool search
- `describeToolOutput(name, schema)` from `@earendil-works/pi-codemode/declarations`: what a tool call resolves to in one line (an object's field names, the fields of each union variant, a short type, or a pointer to `api()`), moved from the coding agent. `offeredToolsLine(tools)` from `/discovery`: one line saying what the tools the model is offered resolve to in scripts, for hosts whose declarations do not say it; tools that resolve to their text are left out and tools with the same result share an entry
- Scripts may write a namespace as a member: `tools.mcp__radius.members_list()` and `tools.mcp.radius.members_list()` call `tools.mcp__radius__members_list()`. Namespaces are not listed in `tools` or `ALL_TOOLS`; a wrong member throws with the namespace's members, and calling a namespace (`tools.mcp__radius({ query })`) throws with what to call instead

### Changed

- A member that differs from exactly one member only in case and punctuation is that member: `tools.Bash` calls `tools.bash`, as models trained on other harnesses write it, instead of failing with "Did you mean". The same holds for a namespace's members and grouped globals (`models.Classify`)
- A script that reads a tool that does not exist is pointed to `api("<name>")` when the host declares `api`, else to `ALL_TOOLS`; it no longer names `searchTools()`, which the host may not have
- A script whose own `const` or `let` hides a global (`const api = await api(...)`) fails with an error that says so and to rename the variable, instead of QuickJS's bare `api is not initialized`

## [1.8.0] - 2026-12-03

### Fixed

- Fixed scripts that declare `const` or `let` named `tools` or `console` (`const tools = await searchTools(...)`) failing with `SyntaxError: invalid redefinition of parameter name` before they ran; a local declaration now shadows the global like any other name ([#11878](https://github.com/earendil-works/pi/pull/11878) by [@arajkumar](https://github.com/arajkumar))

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
