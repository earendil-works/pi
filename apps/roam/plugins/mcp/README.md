# MCP servers

Model Context Protocol servers Pi connects to, their sign-ins and tools, and the servers of mcp.json files. A server
added in Settings, by an agent, or by an `mcp.json` file, gives its tools to the agents at and below its place as
`mcp__<alias>__<tool>`; this doc says how to add one, sign in, name its tools and limit what servers reach.

## What it adds

- **MCP server** (kind `pi.mcp.server`): one server Pi's server reaches, over HTTP at an address (Streamable HTTP) or
  as a program it starts on This device (stdio), with its sign-in (OAuth, kept in Secrets), its connection's status,
  the tools it lists and its alias. Where the service takes no client it doesn't know, it signs in with your own app
  there (its client ID, a secret if it has one). Made by people at Editor of the place and by agents at Admin there; a
  program only by someone who may use This device (a person's Use, the agents' Work there). Agents never sign in: they
  ask a person to (`ask_sign_in`). A configuration thing: its tools reach every session where it applies.
- **mcp.json** (kind `pi.mcp.files`): the switches saying whether the agents' own `mcp.json` files run where they work:
  the machine's file (`~/.config/pi/mcp.json`, on unless set) and the project's (`.pi/mcp.json` in the working folder,
  off unless set: a folder's file starts programs as soon as a session works there). Pi has one at Global, "mcp.json";
  a place overrides it with its own (people at Editor, agents at Admin). It also keeps the sign-ins of the files'
  servers by address.
- **This Pi's mcp.json**: a config file of the server whose entries become MCP servers at Global (Configuration).

## For agents

Each MCP server whose tools you may use (Use, Viewer) is a code-mode namespace of its own, `mcp__<server>`, its tools
named as pi names MCP tools, `mcp__<server>__<tool>`; `api("mcp__<server>")` describes them, with the server's
instructions. A file's server is named the same way, by its name in the file.

- **The name:** `<server>` is the server thing's alias, its name while unset (letters and digits, one `_` between
  words, at most 30 characters). Of several servers with one alias, the nearest keeps the plain name and each other
  one gets a short hash of its id after it (`mcp__github_3fa9c1__list_issues`); a nearer server of the same alias takes
  the plain name over. The things name theirs first: a file's server whose name a thing has gets a short hash of its
  name after it.
- **A file's server** has one namespace at every location the session works at; a call goes to the server at the
  calling conversation's location, never another location's.
- **The answer:** `{ output, isError, structuredOutput }`, the tool's result typed by its output schema. A failing MCP
  tool resolves with `isError: true` rather than rejecting.
- **Tools still coming:** a server still connecting gives its namespace marked pending; a call waits for the tool (a
  minute at most) and fails once the first attempt failed.
- A call is checked again at the server: it runs only while you still have Use and the server still lists the tool.

```ts
// A server whose alias is "docs", listing a tool "search".
const found = await tools.mcp__docs__search({ query: "retention policy" });
if (found.isError) return found.output;
return found.structuredOutput;
```

**The kind's own tools** (`pi__mcp__server`, `api("pi__mcp__server")`):

- `make({ workspace?, name, transport })`: a server in the session or a place (Admin there); `transport` is
  `{ kind: "http", url, oauth? }` (`oauth: { clientId, callbackPort? }`: a person's own app, below) or `{ kind: "stdio",
  command, args, folder? }` (a program on This device: the agents need Work there). Its client secret is a person's to
  enter in the server's Settings: no tool takes or shows one. Answers `{ server }`; the agents get no role of their own
  on what they make: their role at its place decides.
- `config({ server })`: its name, alias, status (`connecting`, `connected`, `signIn`, `failed`), last problem in words,
  its tools' names, how it is reached (with Configure) and whether a sign-in source keeps it. A server on its first
  connect is waited for up to 10 s (a server the agents hold nowhere connects only while a call holds it).
- `configure({ server, transport?, alias? })` and `reconnect({ server })`: Configure (people at Editor, agents at
  Admin). Another address or client ID (also `oauth` left out) drops the sign-in and the app's secret; a server kept
  from an mcp.json file or signed in through a sign-in source refuses one.
- `ask_sign_in({ server, why })`: only while the status is `signIn` (a first connect waited for as `config` does).
  Raises `pi.mcp.sign-in` in the session (`sign-in-request.ts`). The card in the asking conversation and the Inbox
  of the session's Editors shows the server's Sign in row (`sign-in-form.tsx`). It uses the person's Edit on the
  server. Someone without Edit there sees "You can't sign in to this server here."
  The agent gets a status notice when the request settles. A `resolved` notice only means someone acknowledged
  the request. Call `pi__mcp__server__config({ server })` with the same server ID and check for `connected` before
  reporting success or using its tools.

**The mcp.json switches' tools** (`pi__mcp__files`, `files-agent-tools.ts`; `make` and `configure` at Admin of the
place, `config` with Read):
`make({ workspace?, switches? })` (one per place: Override here, starting from the one in effect), `config({ files })`,
`configure({ files, switches })` (only the switches given change: `machineFile`, `projectFile`; it answers `{}`). Signing in
to a file's server by URL stays people's.

```ts
// Make a server, wait for it to ask for a sign-in, ask a person.
const transport = { kind: "http", url: "https://mcp.example.com/mcp" };
const { server } = await tools.pi__mcp__server__make({ name: "Example", transport });
const { status } = await tools.pi__mcp__server__config({ server });
if (status === "signIn") await tools.pi__mcp__server__ask_sign_in({ server, why: "To read the issues for the report." });
```

## For people

- **+ New → MCP server** in a place's Settings: "Connects through" a Web address (`https://example.com/mcp`) or a
  Program on This device (a command such as `npx -y @modelcontextprotocol/server-everything`, and a full folder path,
  the home folder without one). Pi starts the program on This device, as the account Pi runs as, and talks to it over
  its input and output. The command is split as a shell reads it (quotes, backslashes), with no variables or globs.
- **Sign-in app** (a Web address): **Automatic**, Pi identifies itself to the service, or **Your own app**, for a
  service that only signs in apps registered beforehand (it offers no dynamic client registration; a sign-in with
  Automatic there says so). Make an app on the service's site, add the return address the form shows
  (`http://127.0.0.1:3118/callback` with Return port 3118), and enter its **Client ID**, its **Client secret** if it
  has one, and the **Return port**. Without a port Pi listens on any free one, which only services that ignore the port
  of a local address accept. Pi keeps the secret in Secrets and never shows it again, only that one is set; without one
  the app signs in as a public client (PKCE).
- **Slack** is a choice in "Connects through" (its address, `https://mcp.slack.com/mcp`, typed does the same; only over
  `https://`). Slack only lets Pi in through an app made in your Slack workspace, so the form and the server's Settings
  walk through it, on top:
  1. **Create the Slack app** opens Slack with the whole app filled in: pick your Slack workspace, press Create. **Copy
     the link** hands that to someone else, who sends back the app's Client ID. One app is enough for everyone in that
     Slack workspace, and works in that one only: if a colleague already made it, ask for its Client ID and skip this
     step.
  2. On the app's **Basic Information** page copy the **Client ID** into the form. The secret isn't needed: the app is a
     public client (PKCE, which only Slack can turn off again).
  3. Make or save the server, then **Sign in** in its Settings, in the Slack workspace the app was made in. Slack asks
     you to approve; where your Slack workspace requires app approval, an admin approves the app first.

  Pi asks Slack only for permission to read (search, channels, private channels, direct messages, people), whatever the
  app or Slack offers. What the app may do beyond that is up to the Slack workspace's admins and the person who
  approved it: Slack adds up what you approved for one app, so one you let write elsewhere keeps that here. Everyone
  whose agents use the server reads Slack as the person who signed in, private channels and direct messages included:
  mind where the server is made. An app of your own made another way needs PKCE and the MCP server turned on, and
  `http://localhost` as a redirect URL. A Slack server in a config `mcp.json` without a client ID shows the same steps,
  ending in the lines for that file.
- **Its Settings:** the status and **Tools** come first, followed by **Sign in** or **Sign out** where available and
  **Reconnect**. Connection failures show a notice with expandable details while Pi retries. Under **Configuration**,
  **Save** applies edits to the connection and alias, and is disabled until a value changes. An alias edit updates how
  the tools are named. Sign in runs in the browser. A local return address is offered when a server refuses HTTPS
  registration, and pasting the return address works either way. With your own app the browser always returns to the
  local address registered with it: on another device than Pi's, paste that address to finish. Changing the address or
  the client ID needs signing in again, and entering the client secret again; changing the port or the secret doesn't.
  A secret the service refuses (mistyped, or replaced there) is said so: the right one connects again. Sign out shows
  whenever a sign-in is kept, whatever the status.
- **mcp.json** in a place's Settings: two switches, "The machine's file (~/.config/pi/mcp.json)" and "The project's file
  (.pi/mcp.json)". Seen from a session it also lists each location's files and servers with their status and tools,
  the entries left out ("Not loaded", with why), and a file's server by address with its own Sign in. It never starts
  a session's worker: a session not running says so.
- **An agent's ask to sign in** ("Sign in to <server>"): a card in the agent's conversation and a row in Waiting for
  me. Signing in here answers the request once the server connects. A failed connection leaves the request open.
  An already connected server offers Done. Decline refuses the request.
- Share an MCP server as any thing to narrow or widen who uses its tools.

## Rules

- **Ticks of an MCP server:** Read (Viewer) shows its status, tools, sign-in source and alias; Use (agents, Viewer)
  calls its tools; Configure (people at Editor, agents at Admin) changes how it is reached and its alias, reconnects;
  Edit (people, Editor) gives Configure, signs in and out, sets the client secret and sees whether one is set.
- **Ticks of mcp.json:** Read (Viewer) shows the switches and which sign-ins are kept; Edit (people at Editor, agents at
  Admin) sets the switches; signing in is people's only.
- **mcp.json is an override:** one per place, the nearest in effect applies; Disable here: "no mcp.json servers run here
  and below".
- **A client secret is for one address and client ID:** it is kept in Secrets for the two it was entered for and goes
  with either (`sameApp`), so it never reaches another server; a sign-in and its refreshes use the server's own client
  and its secret as set now. A make hands it over by the one-time handle its person's form staged it under
  (`staged-secrets.ts`), never in its input.
- **Services that need an app of your own** are data in `services.ts` (host, address, the link creating the app, scopes,
  return host, its refusals' codes, the steps' texts): the page's walkthrough (`service-setup.tsx`)
  and the sign-in (`client-settings.ts`) read it. A service's sign-in asks for its scopes alone, also when a tool or the
  server asks for more.
- **A refresh the service refuses for good** (its client, its sign-in, its scopes) waits for a person; only failures
  that may pass (a server error, too many requests) are tried again.
- **The alias names tools only:** the sign-in stays the thing's.
- **Which server is which:** a server's key is its alias's namespace and its address (pi's `<namespace>|<url>`), so one
  address can be several servers. A loopback address (`localhost`, `127.0.0.0/8`, `::1`) is another server on every
  machine, so its key also names the machine it is reached from.
- **A file's server by address that an MCP server thing on the session's path has** (by key, not disabled there)
  doesn't run: the Settings server is used, for the agents it gives its tools to ("Uses the MCP server added in
  Settings for <url>").
- **A file's servers by address** sign in to the mcp.json thing in effect, under the server's key: Global's serves every
  project, a nearer one has its own; one kept for a public address is shared by every machine the sessions reach it
  from. Their requests, token requests and refreshes included, leave from the location's machine (no port forwarding),
  so TLS ends there; the refresh token stays on the server. A sign-in kept or dropped starts the server over.
- **A file's server** restarts when its entry changes; stops when it goes, the location is left, the thing stops being
  held or the agents lose Work on the machine; starts again after a pause when its program ends or its connection
  fails (1 s, doubling to 60 s).
- **Signed in through a sign-in source** (the Radius MCP server, made by the Radius plugin): its address and sign-in
  come from that source, refused here; it offers Reconnect alone.
- **Device policy:** an administrator's `pi.json` may restrict what MCP servers reach (`allow`, `deny` under
  `kinds["pi.mcp.server"]`). A server's address or program is a fact of its thing, judged at every make and every
  change: a change is marked first (the server closed for everyone while it is made), written only if the policy at
  its commit lets it, then settled with what its document holds (`store.ts`). A server the policy holds back gives no
  answer, its connection runs no attempt and no sign-in is selected for it; once the policy relaxes it connects again.
  Servers signed in through a sign-in source follow it outside their connections (`sign-ins.ts`), also when the policy
  changes, so one kept at its old address moves once the new one is let in; a move skipped while its thing wasn't live
  (its workspace archived, its make under way) is made once it is, and a connection waiting for a move the policy
  refused says why.
- **The mcp.json switches from `pi.json`:** the switches of Pi's MCP files (`pi.mcp.files`: the machine's and the
  project's `mcp.json`) may come from `pi.json`, and a layer may lock them (every write checked at its commit,
  `files-store.ts`). A switch turned off, or the hold on the switches lost (a lock being applied closes the seed to the
  agents), withdraws a place's servers at once, before any await (`file-servers.ts`): none listed, a waiting call or
  attempt refused, and a place that read under switches that changed while it found its environment starts nothing;
  the reconcile scheduled with the change starts what may run.

## Configuration

**Two kinds of mcp.json:**

- **This Pi's `mcp.json`**, in the Pi's own config folder (`~/.config/pi/server/<name>/mcp.json`), and the machine
  administrator's (`/etc/pi/mcp.json` on Linux): read by the Pi's server. Each entry becomes an MCP server in Pi that
  every session of this Pi uses, kept in step with the file: change the entry and the server changes (another address
  or client ID needs signing in again), remove it and the server goes. People can rename, share and sign in to such a
  server and enter its client secret, but can't delete or move it, nor change its address, client ID or port in
  Settings: edit the file. An administrator's entry wins over the Pi's of the same name. An entry may hold `url`, or
  `command`, `args` and a full `cwd` (run on This device); `"enabled": false` turns it off. An entry with `url` may
  name your own app: `"oauth": { "clientId": "…", "callbackPort": 3118 }` (the port optional). Its secret never goes in
  the file: `oauth.clientSecret` is refused, enter it once in the server's Settings; so are the other `oauth` fields.
  Pi reads the file and never writes it. `headers`, `auth` and `env` aren't supported in this file yet, and Pi expands
  no `${NAME}`. `pi-roam config` shows each server's name only; `pi-roam config check` says, without values, why an
  entry wasn't applied.
- **The agents' `mcp.json`** (`~/.config/pi/mcp.json`, and a project's `.pi/mcp.json` behind its switch): read by a
  session's worker on each machine it works on. Its servers are programs or addresses for that session, not things
  (Settings, "mcp.json"). The files are untrusted: credentials (`auth`, `headers`, or in an address), an OAuth client
  (`oauth`: whoever wrote the file would choose the app you give access to your account; add such a server in
  Settings), placement (`runOn`, `shared`) and `${NAME}` (but `"NAME": "${NAME}"` under `env`, the machine's own
  variable inherited) are refused with their reason. The project's file may turn a server of the machine's on or off,
  never redefine it.

```jsonc
// ~/.config/pi/server/<name>/mcp.json
{ "mcpServers": {
  "docs":       { "url": "https://mcp.acme.internal/docs" },
  "chat":       { "url": "https://mcp.example.com/mcp", "oauth": { "clientId": "YOUR_CLIENT_ID", "callbackPort": 3118 } },
  "everything": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-everything"], "cwd": "/srv/mcp" }
} }
```

**Device policy** (`/etc/pi/pi.json`):

```jsonc
{ "kinds": { "pi.mcp.server": { "allow": [{ "url": "https://mcp.acme.internal/" }], "deny": [{ "command": "npx" }] } } }
```

**The mcp.json switches** (any `pi.json`): `kinds["pi.mcp.files"]` with `value` (`machineFile`, `projectFile`) and
`lock`; a lock withholds Edit.

## More

`pi:target-api` (by section: "The machine kinds and the mcp.json files" for the mcp.json kind and this Pi's mcp.json,
"Device policy: a kind an admin may restrict", "Device policy: a seeded kind's values and locks", "Code mode"),
`pi:names` (an MCP server's tool), `pi:harness`, `pi:pi-roam`. Related: `pi.radius` (Radius's MCP server), `pi.secrets`
(where sign-ins are kept), `pi.environments` (machines, This device, Work).
