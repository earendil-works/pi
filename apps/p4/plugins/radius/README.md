# Radius

The Pi's sign-in to Radius: its models, its MCP server, its machines and remote access through Radius. One owner signs
the Pi in once, at Global → Radius; switches there decide what uses that sign-in. This doc says what each switch
gives people and agents, who may turn it, and how `pi.json` may set and lock it.

## What it adds

- **Radius** (kind `pi.radius.account`, named "Radius"): the one fixed thing at Global, seeded, holding the Pi's
  sign-in to Radius (OAuth by browser or code, kept in Secrets) and its switches. Nobody makes another. Manage (people,
  Admin) shows it; only an owner signs in, signs out, turns a switch, adds or enrolls a machine and names the Pi.
- **Radius models** (kind `pi.radius.models`, a model provider named "Radius"): made by the plugin at Global while the
  Pi is signed in and "Add Radius models to Pi" is on; it lists the models Radius's gateway offers the sign-in's
  organization and uses the Pi's sign-in, with no sign-in of its own. It can be moved and shared as any model provider.
- **The radius MCP server** (the MCP plugin's kind `pi.mcp.server`, named "radius", at the gateway's `/mcp`): made by
  the plugin at Global while signed in and "Add Radius tools to Pi" is on, signed in through the Pi's sign-in.
- **Radius machine** (kind `pi.radius.machine`, a machine): one of the owner's machines at Radius (running Radius's
  agent, pi-env), made at Global by the plugin only: by its sync while "Show my Radius machines in Pi" is on, or when
  an owner adds it; it goes when it leaves Radius. Edit (people, Editor) shows its Radius id and last problem; an
  owner also sees its state at Radius and Remove from Radius.
- **Remote access**: the Pi registered with Radius's relay, so it opens at its own address at Radius from any browser,
  and invite links work from anywhere.
- **The organization's people and groups**, synced into Pi while signed in: each member a person with their Radius
  identity, so giving one a role shares the Pi with them through Radius.
- **Home's Radius card** for the owner (sign in, then turn on remote access, then "Open in Radius"), and the invite
  sheet's offer to turn on remote access when a link would work only on this device.
- **Server commands** for `p4` and the desktop apps, the owner's, over the data directory's socket: `radius-status`,
  `radius-login` (by device code; `{ "way": "browser" }` by the system browser), `radius-logout`, and `radius-pis` and
  `radius-open`, which list and open the owner's other Pis through this Pi's sign-in (the bearer never leaves the Pi).

## For agents

The plugin gives agents no tools of its own; its sign-in reaches them through things:

- **Models:** the "Radius" model provider's models, in `pi__providers__model_provider__models`, wherever its Use
  reaches (Global: every session by default).
- **Tools:** the radius MCP server's tools, `mcp__radius__<tool>` in the namespace `mcp__radius`, through Use where it
  lives (Global, so every session there by default); its Share narrows it.
- **Machines:** a Radius machine is a location like any machine: a session works on it where its agents hold Work,
  through the server's relay; the worker never gets the Radius bearer.

```ts
return await api("mcp__radius"); // what Radius's tools are and how to call them
```

## For people

- **Global → Radius** (Settings): "Your Radius account": Sign in to Radius (browser or code; an API key can't be used
  here), who it is signed in as, Sign out of Radius. Then:
  - **Models and tools:** "Add Radius models to Pi" and "Add Radius tools to Pi", each on by default.
  - **Remote access:** the switch (off until an owner turns it on), the status (Off, Connecting…, Online with Open in
    Radius, Offline and trying again, with why), and **Name**: what Radius calls this Pi (one line, at most 63
    characters; empty: this device's name).
  - **Your machines at Radius:** "Show my Radius machines in Pi" (on by default), each machine with its status, last
    seen and whether it is in Pi (Add to Pi, Add it back for one deleted in Pi), and **Add a machine**: a one-time
    code with the commands that install Radius's agent on it (macOS and Linux, Windows PowerShell).
- Other Admins, and anyone seeing the settings from below, read the same without the controls.
- **Home** shows the owner's Radius card, one step at a time: sign in, then turn on remote access, then the Pi's page
  at Radius ("Open in Radius"). Not now puts a step off on this device.
- **Radius models' Settings:** its models, "Models last refreshed" with Refresh (Manage), its prompt cache settings,
  and "Open Global → Radius" instead of a sign-in.

## Rules

- **Only an owner** signs the Pi in or out and changes a switch, the Pi's name at Radius or the machines in Pi; Manage
  (Admin) reads them.
- **Signing out** stops Radius models, tools, machines and remote access until an owner signs in again; the switches
  stay, and model providers with their own Radius sign-in (+ New → Model provider → Radius) keep working: they are
  independent of this one. No model provider becomes the Pi's sign-in.
- **Sign in again:** the Pi asks for a fresh sign-in when the session ended, the Radius account changed, or the Pi uses
  another gateway.
- **Radius models:** turning the switch off removes only that provider; deleting the provider by hand turns the switch
  off; turning it back on makes it again with the same id, so saved model choices work again. Signed out, it stays but
  offers no models. Its list is checked at sign-in and every four hours while signed in, and at Refresh.
- **Radius tools:** turning the switch off deletes the MCP server; deleting it by hand turns the switch off. Its address
  and sign-in are the sign-in source's: nobody changes them.
- **Machines:** one deleted in Pi stays out until an owner adds it back. A machine made again keeps its id, so sessions
  working on it keep their location. "Remove from Radius" makes Radius forget it and disconnect its agent.
- **Remote access** opens the Pi to its owner through Radius, and to the people the Pi shares with: Radius accounts
  given a role and people who joined by an invite link through Radius. The Pi decides who may reach it and reports that
  set to Radius at every connect and change; taking a role away takes them out. Turning it off, signing out or signing
  in with another account closes the link (Radius drops a Pi offline for 30 days; it has no removal). A new account or
  gateway gives the Pi a new server id, so a new address.
- **Port forwards** of This device through Radius need the Pi signed in and remote access on (the ports plugin); a
  Radius machine's forwards are its agent's.
- **The organization's groups** lose their access while the connection to Radius is lost.
- **A restore** carries the Pi's sign-in over; `p4 restore --radius` signs a new Pi in to restore from the owner's
  Radius account.
- **Locks.** The Radius account's switches (`sync`, `models`, `tools`, `remote`) may come from `pi.json`, and a layer
  may lock them (`kinds["pi.radius.account"]`; `account-lock.ts` checks every switch write at its commit). Their
  effects follow `effectsOpen`: while a lock on the account is being applied or held closed, the sync makes, renames
  and deletes nothing (`sync.ts`), the kept MCP server and models are neither made nor deleted (`kept-thing.ts`),
  remote access holds no link (`remote.ts`), Radius's models refuse to authorize (also while `models` is off,
  `radius-models.ts`) and the MCP sign-in source gives no address or token (also while `tools` is off, `mcp-sync.ts`);
  each acts again once the lock is in force or gone. A locked switch shows read only, with the lock's words, for
  everyone.

## Configuration

- **`pi.json`** (the Pi's own or the device policy's): `kinds["pi.radius.account"]` with `value` (`sync`, `models`,
  `tools`, `remote`) and `lock`:

  ```jsonc
  { "kinds": { "pi.radius.account": { "value": { "remote": false }, "lock": true } } }
  ```

- **`P4_RADIUS_GATEWAY`**: the Radius gateway the Pi signs in to (its origin, `https:` or a loopback `http:`; Radius's
  own otherwise). A sign-in is bound to the gateway that issued it.
- **`P4_RADIUS_SHELL`**: the Radius shell's origin for a gateway other than Radius's own.

## More

`pi:target-api` ("15. Secrets: the vault" for the sign-in, models, tools and remote access; "Device policy: a seeded
kind's values and locks"). Related: `pi.providers`, `pi.mcp`, `pi.environments` (machines), `pi.ports` (port
forwards), `pi.backup` (backups at Radius), `pi.secrets`.
