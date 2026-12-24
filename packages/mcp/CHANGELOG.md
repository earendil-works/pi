# Changelog

## [Unreleased]

### Added

- `OAuthClientRejectedError`, an `OAuthError` for a pre-registered client the authorization server rejects, and `OAuthRegistrationUnsupportedError` for one that registers no clients dynamically

### Fixed

- A refresh the authorization server rejects with `invalid_client` or `unauthorized_client` no longer deletes the tokens of a pre-registered client (`clientId` in the settings): it fails with `OAuthClientRejectedError`, and the tokens refresh again once the settings are right. Clients registered dynamically are still dropped with their tokens
- `createMcpAuthProvider()` no longer sends a request with the old token when the authorization server refuses to refresh one about to expire: the request fails with the refusal, instead of asking for the same refresh again after the 401
- A refresh or code exchange answered with HTTP 429 or 5xx fails with `OAuthError` code `temporarily_unavailable`, whatever code its body names, and the tokens stay. A 5xx at a refresh no longer asks for a sign-in, and one naming `invalid_client` no longer drops the client
- `startMcpSignIn()` goes to the browser step when the authorization server refuses the refresh before it, instead of failing

## [1.11.0] - 2026-12-21

### Added

- `startMcpSignIn()` and `completeMcpSignIn()` take a `fetch` option: discovery, client registration, the code exchange and a refresh before the browser step go through it, for applications whose requests must leave from another machine
- `createMcpAuthProvider()` takes a `fetch` option for the refresh before an access token expires, which used `globalThis.fetch` even when the transport had another fetch

### Fixed

- Loading the package no longer loads undici: the OAuth callback server requires `node:http` instead of importing it, whose ES module facade reads the builtin's lazy `WebSocket` getters (about 20 ms in every process loading the package)

## [1.10.0] - 2026-12-11

## [1.9.1] - 2026-12-10

### Fixed

- `StdioTransport.close()` finishes at its deadline when a process no kill reaches keeps the server's stdout or stderr open, instead of never resolving. Seen with a launcher that exits on stdin close and leaves its server running: on Windows always, on POSIX when the server left the process group ([#12749](https://github.com/earendil-works/pi/issues/12749))
- On Windows, `StdioTransport` kills the process trees of servers still running when the host exits without closing them, as it already did with process groups on POSIX. Before, exiting ended only the direct child, so a server started through a wrapper (`cmd /c x.bat`, a `.cmd` shim) and what it started kept running ([#12749](https://github.com/earendil-works/pi/issues/12749))

## [1.9.0] - 2026-12-09

### Added

- Added `isMcpInputSchemaDeclarable(schema)`: whether every property name of a tool's input schema is one LLM tool APIs accept (Anthropic rejects a whole request over `$vectorSearch` or `StartTime<`)

### Changed

- `createMcpResultSchema()` titles the content block schema `McpContent`, so code mode's `api()` declares it once per answer
- `mcpServerSummary()` skips heading lines that end in a colon ("Azure MCP server usage rules:")

### Fixed

- `StdioTransport` terminates the process group of a server that exited on its own, so a wrapper's server or a helper with pipes of its own no longer outlives it
- `OAuthCallbackServer` answers 400 to a request target that is no URL instead of throwing out of its request handler

## [1.8.0] - 2026-12-03

### Added

- Added MCP `2026-07-28`, the stateless protocol revision. `McpClient` still sends `initialize` first, so servers of earlier revisions see no change. It switches to `server/discover` and the stateless revision only for servers that reject `initialize`. `protocol: "2026-07-28"` speaks only that revision. Supports multi round-trip requests (answered with the client's request handlers, such as `roots/list`), the `Mcp-Method`, `Mcp-Name`, and `Mcp-Param-*` HTTP headers, and `logLevel` for servers' log messages. Based on [#12479](https://github.com/earendil-works/pi/pull/12479) by [@dmmulroy](https://github.com/dmmulroy) ([#10416](https://github.com/earendil-works/pi/issues/10416))
- Added `McpClient.listen(filter)` for `subscriptions/listen` streams of `2026-07-28` servers, `McpInitializeRejectedError` for connections whose `initialize` and `server/discover` both failed, `McpTransport.sendsHeaders` for transports whose messages are HTTP requests, and the `connectTimeoutMs` client option
- Added `protocol` to the shared `mcpServers` config fields (`"auto"` or `"2026-07-28"`)
- Added hooks for MCP extensions on the stateless revision: `extensions` in `ClientCapabilities` and `ServerCapabilities`, and the `onExtensionResult` request option, which answers results of extension result types (such as `upload_required` of the files extension) with the `requestState` to send the request again with ([#12600](https://github.com/earendil-works/pi/issues/12600))
- Added the `./config-schema` export: the `mcpServers` shape as a JSON Schema, which the config types derive from and applications build their published config schemas on ([#12563](https://github.com/earendil-works/pi/issues/12563))

### Changed

- `McpStdioServerConfig`, `McpHttpServerConfig`, and `McpOAuthConfig` are now derived from the config schema; `McpHttpServerConfig.type` now includes `"streamable-http"`, which the validator always accepted ([#12563](https://github.com/earendil-works/pi/issues/12563))
- Updated `cross-spawn` to 7.1.2 for GHSA-ghv9-86vm-4v8m (command injection when spawning batch files through `cmd.exe` on Windows). On Windows, a line break in an argument passed through `cmd.exe` now throws, and a `command` with embedded arguments (such as `"npx -y foo"`) is quoted as one command and fails, as it already did on Linux ([#12729](https://github.com/earendil-works/pi/issues/12729))

## [1.7.0] - 2026-11-27

## [1.6.1] - 2026-11-25

### Added

- Added `createMcpResultSchema(outputSchema)`, moved from pi's coding agent: the output schema of an MCP tool for programs that call it, the whole `CallToolResult` with the tool's own output schema as `structuredContent` (its local `$ref`s rewritten to resolve there).
- Added `toMcpModelContent(server, result, options)`, moved from pi's coding agent: a result's model-facing content with embedded text blobs as text, binary resources saved through the caller's `McpOutputSaver` (left out without one), and resource links that name the caller's `readResourceTool`.

### Fixed

- Fixed requests to servers that echo request IDs as strings (`"1"` for `1`) timing out instead of matching the response ([#12205](https://github.com/earendil-works/pi/issues/12205))
- Fixed Streamable HTTP SSE events that arrive in many chunks taking time quadratic in their size, which blocked the event loop for seconds on multi-MiB tool results ([#12224](https://github.com/earendil-works/pi/issues/12224))

## [1.6.0] - 2026-11-20

### Added

- Added `mcpServerSummary(description, instructions)`, a server's one-line summary for the system prompt as pi's coding agent shows it: the first line of the configured `description`, else of the server's `initialize` instructions.

## [1.5.2] - 2026-11-10

## [1.5.1] - 2026-11-09

### Added

- Added `PipeTransport`, MCP's stdio transport over a program started by the caller through an `McpPipe` (`write`, `closeStdin`, `close`, `exited`), for example `@earendil-works/pi-env`'s `openProcess()` on another machine. `StdioTransport` and `PipeTransport` share the newline-delimited framing and the stderr tail.
- Added MCP OAuth sign-in in two halves (`@earendil-works/pi-mcp/oauth`), moved from pi's coding agent: `startMcpSignIn()` refreshes the stored tokens or returns the authorization URL, and `completeMcpSignIn()` exchanges the code later, possibly in another request with the same state store. The code comes from a loopback callback server (`listenForLoopbackSignIn()`, `waitForLoopbackSignIn()`), the application's own callback route, or a pasted redirect URL (`responseFromRedirectUrl()`). Client ID Metadata Documents (`clientMetadataDocuments`) and the client name are the caller's. Aborting a sign-in's `signal` also stops `startMcpSignIn()` while it waits for the refresh lock; a store's `withRefreshLock()` throws `McpRefreshLockBusyError` when another process holds the lock too long, which makes `startMcpSignIn()` skip the refresh, while any other lock failure fails the sign-in. Also added `createMcpAuthProvider()`, which refreshes tokens once across requests and, through `McpOAuthServerStore.withRefreshLock()`, across processes; its `redirectUrl` option names a redirect URI the application signs in with, so tokens from a Client ID Metadata Document that lists only an https callback route can be refreshed. Also added the `refreshOnly` option of `authorizeMcp()`, which refreshes without registering a client or replacing a pending authorization's `state` and PKCE verifier.
- Added helpers that let applications name and configure MCP tools like pi's coding agent, moved from it: `createMcpToolName()` (`mcp__<server>__<tool>`, sanitized, with a hash suffix for long or colliding names) and `mcpNamespace()`; `normalizeMcpInputSchema()`, which makes an input schema an object schema; `limitMcpContent()` and `MCP_OUTPUT_MAX_BYTES`, which cut model-facing text over 20KB in the middle and optionally save the full text through a caller's `McpOutputSaver`; and `validateMcpServerConfig()`, which validates one entry of the `mcpServers` configuration shape (stdio, Streamable HTTP, `oauth`, `enabled`, `description`, `timeout`), returns the entry tagged with its transport, and keeps the application's own fields for it to check afterwards. `isMcpServerOverride()` recognizes entries that only override a server defined elsewhere.

### Fixed

- The third-party licenses are in `THIRD_PARTY_NOTICES/`, renamed from `LICENSES/`, which Vite's license notices read as the package's license file, failing browser builds that bundle the package.
- Fixed Streamable HTTP `application/json` responses bypassing `maxMessageBytes`; oversized JSON responses are now cancelled and rejected like oversized SSE events ([#11335](https://github.com/earendil-works/pi/issues/11335))
- Fixed Streamable HTTP errors reading the whole HTTP error body; only the first 8 KiB kept in the error is read, and the rest is cancelled
- Fixed `OAuthCallbackServer.close()` waiting for minutes when the browser kept an unused connection open to the callback port, for example a preconnect. It now closes the remaining connections ([#11311](https://github.com/earendil-works/pi/issues/11311))
- Fixed large MCP stdio messages being repeatedly copied and scanned as chunks arrived, causing slow tool responses ([#11761](https://github.com/earendil-works/pi/issues/11761))
- Fixed MCP Streamable HTTP SSE replies with CR-only line endings failing with "stream ended without a response" ([#11764](https://github.com/earendil-works/pi/issues/11764))
- Fixed oversized MCP SSE responses keeping their HTTP connections open after the message-size limit rejected them ([#11729](https://github.com/earendil-works/pi/issues/11729))
- Fixed MCP stdio server subprocesses surviving disconnect or pi exit on POSIX when the server's main process had already exited ([#11721](https://github.com/earendil-works/pi/issues/11721))

## [1.5.0] - 2026-11-02

### Changed

- README: the `AgentTool` wrapping example passes the MCP input schema as plain JSON Schema instead of through TypeBox's `Type.Unsafe`.

### Fixed

- OAuth metadata parsing and `startAuthorization()` now accept only `http:` and `https:` URLs. Before, a server could supply a `file:` or custom protocol authorization endpoint (for example `search-ms:`), which the platform URL handler would launch on sign-in.
- Fixed the excerpt of an HTTP error body in Streamable HTTP errors keeping the whole response body alive ([#9265](https://github.com/earendil-works/pi/issues/9265))

## [1.4.0] - 2026-10-21

## [1.3.0] - 2026-10-15

## [1.2.0] - 2026-10-12

### Breaking Changes

- Changed `CallToolResult.structuredContent` from `Record<string, unknown>` to `unknown`: `callTool()` now accepts any JSON value as structured content, including arrays and `null`, as MCP 2026-07-28 allows, instead of failing with "Invalid MCP tools/call structured content" ([#10416](https://github.com/earendil-works/pi/issues/10416))

### Fixed

- Fixed `authorizeMcp()` exchanging an authorization code whose `iss` parameter could not be checked because no authorization server metadata was discovered. It now throws `OAuthIssuerMismatchError`, whose `expected` is `undefined` in that case (RFC 9207). Reported by [@AizenvoltPrime](https://github.com/AizenvoltPrime)
- Fixed `StreamableHttpTransport` retrying a request after an authorization refresh even though the caller had already cancelled it or it had timed out, so the server still executed it. `McpTransport.send()` now takes an optional `signal`, which `McpClient` aborts once a request settles ([#10598](https://github.com/earendil-works/pi/issues/10598))

## [1.1.0] - 2026-10-07

### Added

- Added a `signal` option to `authorizeMcp()`, `registerClient()`, the token request functions, and the discovery functions, which aborts their requests. An aborted refresh no longer falls back to a new authorization ([#10565](https://github.com/earendil-works/pi/issues/10565))

### Fixed

- Fixed `StreamableHttpTransport.close()` calling `AuthProvider.token()`, which could refresh tokens over the network before the session DELETE and delay closing; the DELETE now reuses the token of the last request ([#10565](https://github.com/earendil-works/pi/issues/10565))

## [1.0.4] - 2026-10-05

### Fixed

- Fixed dynamic client registration failing on OpenID Connect authorization servers with `invalid_redirect_uri` for loopback redirect URIs. `registerClient()` now sends `application_type` (MCP SEP-837), derived from `redirect_uris` when `OAuthClientMetadata.application_type` is not set: `native` for loopback hosts and custom schemes, otherwise `web` ([#10493](https://github.com/earendil-works/pi/issues/10493))

## [1.0.3] - 2026-10-05

## [1.0.2] - 2026-10-04

## [1.0.1] - 2026-10-03

### Breaking Changes

- `OAuthClientProvider.clientMetadataUrl` is replaced by `clientMetadataDocument(metadata)`, which returns the document URL and its redirect URI per authorization server, or `undefined` to register dynamically. It is called whenever no client information is stored, also when the server does not advertise support, and the document is no longer stored as client information ([#10302](https://github.com/earendil-works/pi/issues/10302))

### Added

- `McpOAuthProviderOptions.clientMetadataDocument`, `OAuthCallbackServerOptions.extraPaths`, and a `path` argument for `OAuthCallbackServer.waitForCallback` that rejects responses on other paths ([#10302](https://github.com/earendil-works/pi/issues/10302))

## [1.0.0] - 2026-10-01

### Added

- Added an `authorizationServerMetadataUrl` option to `authorizeMcp()` to use a configured authorization server metadata document instead of discovery ([#10172](https://github.com/earendil-works/pi/issues/10172)).
- Added an `iss` option to `authorizeMcp()`. The authorization code is only exchanged when `iss` names the flow's authorization server, or is absent and the server's metadata does not set `authorization_response_iss_parameter_supported` (RFC 9207).
- Added `stepUpScope()`, which combines the scopes of an `insufficient_scope` challenge with the scopes granted so far.

### Fixed

- Fixed OAuth token and client registration responses with an empty or `null` optional field (such as `"scope": ""`) failing with `Invalid scope` and similar errors; such fields are now treated as absent ([#10266](https://github.com/earendil-works/pi/issues/10266)).
- Fixed `expires_in: null` in a token response marking the access token as already expired.
- Fixed invalid URLs in protected resource metadata aborting OAuth discovery instead of falling back to the MCP server's origin.
- Fixed an empty requested scope, from `scope=""` in a `WWW-Authenticate` challenge or an empty `scopes_supported`, overriding the next scope source.
- Fixed list pagination failing with a duplicate cursor error when a server ends pagination with `nextCursor: ""` or `null`.
- Fixed step-up authorization in `adaptOAuthProvider()` requesting only the scopes of the `insufficient_scope` challenge. The new token lost the scopes granted before, so other requests failed with `insufficient_scope` again. Tokens now record their granted scope, which is the requested scope when the token response omits `scope`.

## [0.99.2] - 2026-09-30

### Fixed

- Fixed `StreamableHttpTransport` failing every request on Cloudflare Workers with `Illegal invocation` by calling `fetch`, including `UnauthorizedContext.fetch`, without a receiver ([#10188](https://github.com/earendil-works/pi/issues/10188))

## [0.99.1] - 2026-09-29

## [0.99.0] - 2026-09-29

### Added

- Added a standalone MCP client with JSON-RPC lifecycle, tool discovery and calls, cancellation, progress, roots, stdio and Streamable HTTP transports, and an in-memory testing transport.
