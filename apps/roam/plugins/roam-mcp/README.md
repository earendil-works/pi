# Roam MCP

Connect an external MCP client to a workspace on this Pi. Off by default. Each client acts on behalf of
the person who connected it, with a separate, revocable limit on its access. The **MCP servers** plugin (`pi.mcp`)
does the reverse: it lets Pi connect to external servers.

## Connect an app

1. An owner turns on **Roam MCP** in Plugins (`pi-roam plugin on pi.roam-mcp`). No new port or process. Only
   owners can connect apps by default. To let other people connect their own apps, an owner can switch on
   **Let guests connect apps** in **Your settings → Sign-ins and security → Connected apps**.
2. In your own **Connected apps**, choose **Connect an app…**. Pick a name you will recognize, the workspace,
   and the maximum role. Start with **Viewer**, **Read only** on, and **Include workspaces below this one** off.
3. Copy the server URL and save the **app token** in your client's secret store before closing. You won't see
   the token again. Never put it in a URL, command line, prompt, log or checked-in file.
4. In the client, add a **Streamable HTTP** server named `pi-roam` at that URL. Set its `Authorization` header to
   `Bearer <app token>`. Use direct localhost or trusted HTTPS, not a relay. No OAuth flow is required or provided.

```text
http://127.0.0.1:8799/x/pi.roam-mcp/mcp/<workspace-id>
```

Use the address of **your** Pi. Omitting `/<workspace-id>` selects the app's authorized workspace, not Global.
When descendants are included, `pi__things__workspace__workspaces` lists them. Replace the last id to select one.
Changing the URL never widens access. Roam device sign-ins and invitation links aren't MCP credentials.

### Command-line clients

Where supported, use a bearer-token environment variable. Supply `ROAM_MCP_TOKEN` through a secret manager to the
client process and save only its variable name in the client's configuration. For example, in clients using TOML:

```toml
[mcp_servers.pi-roam]
url = "http://127.0.0.1:8799/x/pi.roam-mcp/mcp"
bearer_token_env_var = "ROAM_MCP_TOKEN"
```

Try “Use pi-roam to list the documents in this workspace.” A `401` means to check the app token, `403` the owner
policy, scope or origin. Client approval prompts are separate. Roam marks reads with `readOnlyHint` so clients can
allow them without prompting while still asking about writes. For noninteractive edits, prefer a one-run approval
for just the required tool. This may allow **any** edit call on that server for the run, not only the edit in the
prompt. Roam still checks every target.

## What the grant means

- The app gets the intersection of your current Roam permissions, the grant and the explicitly registered tools.
  The maximum role cannot exceed yours when you connect. Lowering your role in **Share** takes effect on the next
  call, even for cached tools. Raising it never takes an app past its maximum. A grant doesn't add a role row.
- For a child, you need a role all the way from the authorized workspace to that child. The lowest role on the
  path caps the app. If you lose access, or the child moves outside the grant, access stops. Restoring access can
  make an existing grant usable again. Descendants include future children, not just today's.
- The app works with registered things **living in** the selected workspace, not things inherited from above.
  Each thing still has its own admission, ticks and device policies. No extra plugin roles are delegated.
- **Read only** blocks changes even where a Viewer could make them. For example, widget Viewers can normally change
  shared widget state. A read-only app cannot. A board Participant can draw but cannot clear the board (Admin).
- Only connect clients you trust. They can copy content to a model provider or act on instructions embedded in
  untrusted content. A token is a bearer credential: anyone with a copy can use the grant. Revoking it cannot undo
  changes already made or recall data. Give each client its own token.

## Inspect or revoke access

**Connected apps** lists only apps you authorized. Check the workspace, role limit, read-only setting and last use.
To change a grant or replace a lost token, revoke it and connect again. Revocation blocks subsequent requests from
that app, not other apps or browser sign-ins. A call already underway can finish. Signing out of a browser doesn't
revoke apps. Tokens expire after 400 days without use; up to 100 apps per person.

**Recent activity** shows the last 200 dispatched tool calls for your apps, including revoked ones. Each entry names
the app, tool, workspace, time and outcome. It doesn't store arguments, results or credentials. The ordinary Roam edit
still runs as you. The log distinguishes app calls from your direct work, not who held a copy of the token. Discovery,
authentication failures and unavailable tools aren't dispatched. An interrupted call can remain marked Started.

Owners can turn guest access off to pause all non-owner apps, including existing ones. Guests can still review and
revoke them. Turning off **Roam MCP** withdraws the endpoint and the settings section for everyone. It doesn't
revoke grants or disconnect any outbound MCP servers. The plugin stores token hashes, grants, activity and the guest
setting in its own Chord store. Removing a person removes their apps and activity. If the plugin was off at the
time, it checks for removed people and cleans up on reactivation. A missing person can't authenticate.

## Use the tools

`tools/list` is a snapshot. Refresh after creating the first thing of a kind, changing access or switching plugins.
A tool offered because you may edit one document won't edit a different one you may only read.

- `pi__things__workspace__workspaces` lists accessible places with paths relative to here. `things` in the same
  namespace lists registered things here with their ids, kinds and ticks. `make_thing` takes `{kind, name, input}`
  for explicitly registered makers only. Prefer the kind's `make` tool with its own input schema. `rename_thing`
  and `remove_thing` work only on opted-in things. Removal is permanent.
- A state read needs a `thing`. A method's arguments go under `args`; omit it for a no-argument method or a read
  that accepts `{}`. Each success has typed `structuredContent` and the same JSON as text. Members return
  `{value: …}`, even for lists, numbers or `null`. A list snapshot includes `rows` and `moreAfter`.
- Names follow Code Mode conventions. `document__write` wraps `writeText`, not a session agent's script. The shipped
  adapters cover Markdown documents, canvas boards and HTML widgets. They don't expose shells, credentials, live
  viewer presence, outbound servers, arbitrary makers, sharing, workspace deletion, archiving or privacy changes.

```text
pi__markdown_documents__document__make   {"name":"Plan","input":{"markdown":"Draft"}}
                                         → {"thing":"…"}
pi__markdown_documents__document__edit   {"thing":"…","args":{"edits":[{"old":"Draft","new":"Ready"}]}}
                                         → {"value":null}
pi__markdown_documents__document__read   {"thing":"…"}
                                         → {"value":{"markdown":"Ready"}}
pi__canvas__board__items                 {"thing":"…"}
                                         → {"value":{"rows":[],"moreAfter":false}}
```

## Register a kind

In a server facet, contribute to `McpThings` from `@earendil-works/pi-roam/v1/server/roam-mcp`. Reuse the `state`
and `methods` declarations from the kind, or a safe subset. The plugin API exposes member names and ticks, not the
member schemas on a built contract. For a `CounterKind` declared with `plugin.thing("counter", { …, ...members })`:

```ts
import { expose, McpThings } from "@earendil-works/pi-roam/v1/server/roam-mcp";

// Inside defineFacet((host, self) => { … }), beside thingServer:
self.contribute(McpThings, [expose(CounterKind, { ...members, make: true, rename: true })]);
```

State reads are read-only. Methods default to mutating. Put only genuinely side-effect-free methods in
`readOnlyMethods: ["readText"]` (contract name before aliases): **read-only clients can call them**. Never expose
an operation that exercises wider authority, accepts unrelated targets or reveals secrets. State tools follow the
member for one read, then stop. Events aren't state. There is no generic state setter. Use self-contained JSON
schemas for state, method arguments and results, and thing creation inputs. Registration rejects `bytes()` and
`$ref` even when nested: binary data can't travel as JSON, and a reference would resolve against the tool wrapper.

`takeSnapshot` becomes `take_snapshot`; override with `verbs: { takeSnapshot: "save" }`. `make` is reserved. One
registration per kind. Opt into `make`, `rename` and `remove` separately; these also govern the generic workspace
tools. `exposeWorkspace(name, { make: true, rename: true })` enables `make_workspace` (descendants required) and
`set_name` for a reviewed workspace kind. No built-in workspace kind opts in. Consider everything a make can trigger,
including hooks, before opting in. See `builtins.ts` and the `roam-counter` test plugin.

## Transport

JSON-RPC over authenticated POST, up to 16 MiB per request. Supports `initialize` (2025-11-25 and 2025-06-18),
`server/discover` (2026-07-28), `ping`, `tools/list` and `tools/call`. No sessions, batches, push notifications, SSE
or GET stream. Send one request per call with the negotiated protocol headers. No query parameters.
