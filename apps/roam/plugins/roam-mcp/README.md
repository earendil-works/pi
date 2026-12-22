# Roam MCP

**Roam MCP** lets external clients use selected tools on this Pi. It is off by default and needs no separate
port or process. **MCP servers** (`pi.mcp`) works in the other direction: it lets Pi call external servers.

## Connect an app

1. An owner enables **Roam MCP** in Plugins (`pi-roam plugin on pi.roam-mcp`). Only owners can connect apps
   unless an owner turns on **Let guests connect apps** in **Your settings → Sign-ins and security → Connected apps**.
2. In your own **Connected apps**, choose **Connect an app…**. Give the client a recognizable name. Choose
   the smallest workspace and role it needs. The defaults are Viewer, **Read only**, and no descendants.
3. Copy the URL and save the **app token** in the client's secret store before closing. It appears only once.
   Anyone with the token can use the grant. Never put it in a URL, command line, prompt, log or checked-in file.
4. Add a **Streamable HTTP** server named `pi-roam` in the client. Send `Authorization: Bearer <app token>`.
   Use direct localhost or trusted HTTPS. No OAuth or relays. Roam sign-ins and invitations aren't app tokens.

For clients using TOML, pass `ROAM_MCP_TOKEN` to the client process from a secret manager and save only its name:

```toml
[mcp_servers.pi-roam]
url = "http://127.0.0.1:8799/x/pi.roam-mcp/mcp"
bearer_token_env_var = "ROAM_MCP_TOKEN"
```

Use the address of **your** Pi. The short URL selects the authorized workspace, not Global. When descendants
are included, append `/<workspace-id>` to select one. Changing the URL never widens access.

Try “Use pi-roam to list the documents here.” For `401`, check the token; for `403`, check the owner policy,
scope and origin. Client approvals are separate from Roam permissions. Clients can use `readOnlyHint` to allow
reads without prompting. A one-run approval for an edit tool may allow **any** edit with that tool for the run.

## Access and revocation

- Every call needs both your current permissions and the app grant. Lowering your role in **Share** can block
  a cached tool. Raising it cannot exceed the app's maximum. The grant adds no Roam roles or plugin privileges.
- Descendants include future children. You need a role at every step from the grant root to the target. The
  lowest role caps the app. Moving outside the grant or losing access stops calls; restoring access can resume them.
- Only registered things **living in** the selected workspace qualify, not inherited things. Admission, ticks and
  device policies still apply. **Read only** blocks even changes a Viewer could make, such as changing widget state.
- Trust the client: it can share content with a model provider or follow instructions embedded in untrusted data.
  Give each client its own token. Tokens expire after 400 days without use. You can have up to 100 apps.

**Connected apps** shows your grants and last use. Revoke and reconnect to change a grant or replace a lost token.
Revocation blocks new requests from that app only. It can't interrupt every dispatched call, undo edits or recall
copied data. Browser sign-out doesn't revoke apps.

**Recent activity** keeps your latest 200 dispatched calls, even after revocation: app, tool, workspace, time and
outcome, never arguments, results or credentials. An interrupted call may stay marked Started. Edits run as you;
activity identifies the app, not who held its token. Discovery, unavailable tools and invalid arguments don't create
entries. A valid call that fails during execution (for example, an edit conflict) appears as Failed.

Turning off guest access pauses existing guest apps but still lets guests review and revoke them. Disabling the
plugin removes the endpoint and settings, not the grants or outbound connections. The plugin stores token hashes,
grants, activity and guest policy in its own Chord store. Removing a person deletes their apps and history, on
reactivation if the plugin was off. A missing person can't authenticate.

## Tools

`pi__things__workspace__workspaces` lists reachable workspaces with relative paths. `things` in the same namespace
lists local ids, kinds and ticks. Use each kind's typed `make` tool to create a thing. `rename_thing` and
`remove_thing` work only on opted-in things. Removal is permanent. Workspace mutations aren't exposed.

Refresh `tools/list` after creating the first thing of a kind, switching plugins or changing access. Permission to
write one document never authorizes writing another. Names follow Code Mode. Methods take `args`; omit it for a
no-argument method or a read accepting `{}`. Success returns typed `structuredContent` and the same JSON as text.

```text
pi__markdown_documents__document__make   {"name":"Plan","input":{"markdown":"Draft"}} → {"thing":"…"}
pi__markdown_documents__document__edit   {"thing":"…","args":{"edits":[{"old":"Draft","new":"Ready"}]}} → {"value":null}
pi__markdown_documents__document__read   {"thing":"…"} → {"value":{"markdown":"Ready"}}
pi__canvas__board__items                 {"thing":"…"} → {"value":{"rows":[],"moreAfter":false}}
```

## Register a kind

Contribute once per kind in its server facet. Reuse a safe subset of the kind's `state` and `methods` declarations:
a built contract exposes names and ticks, not member schemas. For a counter declared with `...members`:

```ts
import { expose, McpThings } from "@earendil-works/pi-roam/v1/server/roam-mcp";

// Inside defineFacet((host, self) => { … }), beside thingServer:
self.contribute(McpThings, [expose(CounterKind, { ...members, make: true, rename: true })]);
```

State tools follow the member for one snapshot. No events or generic setters. Methods default to mutating. Only
put side-effect-free methods in `readOnlyMethods: ["readText"]` (before aliases): **read-only apps can call them**.
`takeSnapshot` becomes `take_snapshot`; override with `verbs: { takeSnapshot: "save" }`. `make` is reserved.
Use self-contained JSON schemas. Nested `bytes()` can't cross JSON and `$ref` would resolve against the wrapper,
so registration rejects both.

Opt into `make`, `rename` and `remove` separately. Check all creation hooks. Never expose wider authority, unrelated
targets or secrets. See the Markdown, canvas and HTML widget adapters in `builtins.ts` and the `roam-counter` test plugin.

## Transport

One authenticated JSON-RPC POST per request, up to 16 MiB. Supports `initialize` (2025-11-25 and 2025-06-18),
`server/discover` (2026-07-28), `ping`, `tools/list` and `tools/call`. Use the negotiated protocol headers. No
sessions, query parameters, batches, push notifications, SSE or GET stream.
