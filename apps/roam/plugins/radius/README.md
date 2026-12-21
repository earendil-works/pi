# Radius

The Pi's sign-in to Radius: its models, its MCP server, its machines and remote access through Radius. One owner signs
the Pi in once, at Global → Radius; switches there decide what uses that sign-in. This doc says what each switch
gives people and agents, who may turn it, and how `pi.json` may set and lock it.

## What it adds

- **Radius connection** (kind `pi.radius.account`, titled "Connection", named "Radius", Radius's symbol its icon): the one fixed thing at Global, seeded, holding the Pi's
  sign-in to Radius (OAuth by browser or code, kept in Secrets) and its switches. Nobody makes another. Manage (people,
  Admin) shows it; only an owner signs in, signs out, turns a switch, adds or enrolls a machine and names the Pi.
- **Radius models** (kind `pi.radius.models`, titled "Models", a model provider named "Radius"): made by the plugin at Global while the
  Pi is signed in and "Add Radius models to Pi" is on; it lists the models Radius's gateway offers the sign-in's
  organization and uses the Pi's sign-in, with no sign-in of its own. It can be moved and shared as any model provider.
- **The radius MCP server** (the MCP plugin's kind `pi.mcp.server`, named "radius", at the gateway's `/mcp`): made by
  the plugin at Global while signed in and "Add Radius tools to Pi" is on, signed in through the Pi's sign-in.
- **Radius machine** (kind `pi.radius.machine`, a machine): one of the owner's machines at Radius (running Radius's
  agent, pi-env), made at Global by the plugin only: by its sync while "Show my Radius machines in Pi" is on, or when
  an owner adds it; it goes when it leaves Radius. Edit (people, Editor) shows its Radius id and last problem; an
  owner also sees its state at Radius and Remove from Radius.
- **This device at Radius**: This device made one of the owner's machines at Radius through its own Radius agent
  (pi-env's `pi-env agent`, the one of the computer's user), so the owner's other Pis reach it. An owner turns it on or
  off at Global → Radius or on This device's Settings; the plugin drives the agent through this Pi's pi-env daemon
  (`pi-env status`, `install`, `uninstall`). This device's agent is never a Radius machine as well: it shows as This
  device in the machines Radius lists.
- **Remote access**: the Pi registered with Radius's relay, so it opens at its own address at Radius from any browser,
  and invite links work from anywhere.
- **The organization's people and groups**, synced into Pi while signed in: each member a person with their Radius
  identity, so giving one a role shares the Pi with them through Radius.
- **Where a link would work only on this device** (`PublicAddressParts`), for owners: under an invite link, the offer
  to turn on remote access; in **Sign in another device**, while the Pi has no host name, its page in Radius (Open in
  Radius) to open on the other device and sign in with Radius there (a one-time link can't go through the relay), or
  the same offer while remote access isn't online.
- **Server commands** for `pi-roam` and the desktop apps, the owner's, over the data directory's socket:
  `radius-status`, `radius-login` (by device code; `{ "way": "browser" }` by the system browser), `radius-logout`, and
  `radius-pis` and `radius-open`, which list and open the owner's other Pis and the Pis shared with the owner through
  this Pi's sign-in (the bearer never leaves the Pi).
- **Which Pi a Radius server id names**, for the desktop apps' `pi-look-up` (the host bridge's command, asked for a
  deep link `<bundle id>://open/<server id>/<route>`): the Pi the sign-in lists with that id, the owner's own or one
  shared with the owner, named as `radius-pis` names it; `signedOut` while the Pi isn't signed
  in, `unreachable` while Radius can't be asked for the listing. An id the listing doesn't have, or that is no UUID,
  is not the plugin's: another relay may know it.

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

- **Global → Radius** (Settings): Sign in to Radius (browser or code; an API key can't be used
  here), who it is signed in as, Sign out of Radius. Then:
  - **Models and tools:** "Add Radius models to Pi" and "Add Radius tools to Pi", each on by default.
  - **Remote access:** the switch (off until an owner turns it on), the status (Off, Connecting…, Online with Open in
    Radius, Offline and trying again, with why), and **Name**: what Radius calls this Pi (one line, at most 63
    characters; empty: this device's name). Press Enter or Save to store the name. **Port forwards** opens the Global
    list for anyone who can read it, even while signed out or with remote access off.
  - **Your machines at Radius:** "Show my Radius machines in Pi" (on by default), each machine with its status, last
    seen and whether it is in Pi (Add to Pi, Add it back for one deleted in Pi; This device for this device's own
    agent), **Add a machine**: a one-time code with the commands that install Radius's agent on it (macOS and Linux;
    Windows PowerShell, experimental), and **Add this device to Radius**: the switch, how its agent stands (online,
    who manages it when that isn't this Pi, its version) and the notes of its last install (on Linux, whether the agent
    keeps running after you log out). An agent connected to another Radius account offers **Replace it with this Pi's
    account**; in the macOS app, one another manager runs offers **Let <app> run the agent**, and one the app runs
    whose background item is off says so, with a link to Login Items & Extensions.
- **This device's Settings** (owners only): the same switch under "Radius".
- Other Admins, and anyone seeing the settings from below, read the same without the controls.
- **Radius models' Settings:** its models, "Models last refreshed" with "Refresh models" (Manage), its prompt cache settings,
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
- **This device at Radius:**
  - **One agent per user of the computer.** Every Pi of that user, a manual install and the desktop apps share it: Pi
    shows what `pi-env status` reports, never a copy in its store, and never starts a second agent.
  - **On** asks Radius for a fresh code and installs the agent with it under this server's manager (below). **Off**
    unregisters it at Radius with its own grant and uninstalls it; when it can't (offline, already revoked), the Pi's
    sign-in removes it at Radius and it is uninstalled anyway. Sessions other Pis have on it stop.
  - **Managers.** pi-env records who runs the agent's service (`managedBy`): `pi-roam` for a server the command line
    started, `app:<bundle id>` for one the macOS app started (`PI_ROAM_APP_ID`; macOS then asks for access in the app's
    name), none when installed by hand. The server judges who manages the agent; the app's server takes over an agent
    another manager runs only on an owner's click, keeping the enrollment. While the app's service stays unloaded (its
    background item off) longer than an agent gets to connect, the row says so; a new enrollment or manager gets that
    time anew. A relay report of an earlier enrollment is not read as the current one's.
  - **Adopt:** an agent of the Pi's account installed by hand shows on ("Installed by hand"), is updated like a Pi's,
    and Off removes it after a question naming that. An agent of another account or Radius is only replaced, after a
    question.
  - **Updates at the start:** once the agent reads on after the server started (a Pi update starts it anew), an agent
    whose version differs from this Pi's pi-env is installed again; pi-env keeps a newer installed binary.
  - **Removed at Radius:** an agent of this Pi's account that this server's manager runs is uninstalled and shows off;
    another manager's is left to its own server, the row saying which removes it; one installed by hand is left too,
    the row saying it was removed at Radius and offering its uninstall. Another account's agent is never touched.
  - The agent is read at the start, after each change and at every sync pass (about once a minute); its commands run
    one at a time, each with a time limit. Signing out leaves the agent running with its own grant. Windows has no
    switch yet (its service, a scheduled task, is not validated), nor has a Pi without a pi-env daemon for its
    computer.
- **Port forwards** of This device through Radius need the Pi signed in and remote access on (the ports plugin); a
  Radius machine's forwards are its agent's.
- **The organization's groups** lose their access while the connection to Radius is lost.
- **A restore** carries the Pi's sign-in over; `pi-roam restore --radius` signs a new Pi in to restore from the owner's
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

- **`PI_ROAM_RADIUS_GATEWAY`**: the Radius gateway the Pi signs in to (its origin, `https:` or a loopback `http:`;
  Radius's own otherwise). A sign-in is bound to the gateway that issued it.
- **`PI_ROAM_RADIUS_SHELL`**: the Radius shell's origin for a gateway other than Radius's own.
- **`PI_ROAM_APP_ID`**, **`PI_ROAM_APP_NAME`**: the bundle id and display name of the app that started the server,
  set by the macOS app: This device's agent is then the app's (`app:<bundle id>`), the name (else the bundle id) used
  in its wording.

## Open

- **This device's port forwards through its agent.** While This device's agent is on, its forwards could be the
  agent's (as a Radius machine's are: `forwards.json`, the `forwardSet` operations), so they work with remote access off
  and survive a server restart. Needs the ports plugin's carrier for This device to switch to the agent while it is on,
  and a move of existing forwards.
- **Sessions on a deleted duplicate.** A Radius machine the sync made of This device's agent before it knew the agent
  goes; sessions located on it keep that location (same disk, same paths) and could move to This device.
- **Windows:** the switch once pi-env's scheduled task is validated.
- **Two Pis on one computer** (the Mac app and a dev server, say) each run This device's agent commands one at a time,
  but not one at a time with each other: both may run `pi-env install` at their start. pi-env should take a file lock
  around `install` and `uninstall`.

## More

`pi:target-api` ("15. Secrets: the vault" for the sign-in, models, tools and remote access; "Device policy: a seeded
kind's values and locks"). Related: `pi.providers`, `pi.mcp`, `pi.environments` (machines), `pi.ports` (port
forwards), `pi.backup` (backups at Radius), `pi.secrets`.
