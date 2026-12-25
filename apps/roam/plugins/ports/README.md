# Port forwards

Port forwards give a program listening on a port of a machine (a dev server on 5173) an address of its own: private
to the owner signed in, or public for anyone with the link. Agents forward ports of the machine they work on with
their tools; an owner sees, opens, makes public and closes forwards in Settings.

## What it adds
- **Port forwards** (kind `pi.ports.forwards`, configuration, one of the agent tools): one seeded at Global, named
  "Port forwards", holding only the agents' tools' switches (`disabled`, a value per thing); the forwards are their
  machine's carrier's. It decides who sees the forwards of the machines at a place, who opens and closes them, and
  which tools the agents get: one switch per tool (`list`, `open`, `close`) and `manage` (Agents in here can change this).
  An `override` kind: the nearest one in effect at a place applies. People at Editor make one nearer (Override here),
  agents only at Admin.
- **Forward carriers** (server registry `pi.ports.carriers`): what forwards a machine kind's ports. The Radius plugin
  carries This device's and the Radius machine's; a machine kind without a carrier (an SSH host) can't forward.

## For agents
`pi__ports__forwards`, installed while the nearest port forwards thing the session holds grants the agents Use, each
tool only while its switch is on (a call of one switched off since is refused). Each tool acts on the machine the
calling conversation works on (a conversation working on no machine is refused) and needs the agents' Work on it.
- `list()`: the machine's forwards and whether it can forward now: `{ status, forwards }`, `status.kind` being
  `ready` or `unavailable` (with `problem`, the reason: signed out, remote access off, the machine offline). On a
  machine whose kind can't forward (an SSH host) every tool is refused.
- `open({ port, name?, public? })`: forwards `port` and answers the forward. One forward per port: a port already
  forwarded gets the name and `public` given. `name` is at most 40 characters; `public` is false by default.
- `close({ port })`: closes the port's forward, its addresses stop working; answers `{ closed }`, `null` when the
  port had none.

A forward is `{ forward, port, name, public, opened, url, publicUrl }`: `url` opens it for the owner signed in (`null`
while not known yet), `publicUrl` for anyone (only while public); `opened` says whether a person or a session's agents
opened it (`null`: not this Pi). Open and close are safe to run again after a restart: a rerun answers the first run's.

```ts
const forward = await tools.pi__ports__forwards__open({ port: 5173, name: "Shop preview" });
return forward.url ?? "address not known yet";
```

While `manage` is on, the kind's own tools are there too: `make({ workspace?, disabled? })` (Admin only: one nearer
with the switches given), `config({ thing })` (the switches off) and `switch({ thing, tool, on })` (one switch, `manage`
too; Edit only). With `manage` off where the thing is in effect they are withheld and a call of one is refused.

The transcript shows a forward the agents opened as a card. Its title and **Open in new tab** icon open the owner's
address. The copy icon copies that address. When the forward is public, **Copy public link** copies the address anyone
can use. A closed forward shows **Closed** without links.

## For people
- **Global Settings → Agent tools → Port forwards** lists each supported machine, its forwards (name, port, who
  opened it, Public) and why it can't forward now. If the Pi needs a Radius sign-in or Remote access is off,
  readers with access to Global's Radius connection can open its Settings directly. Expand a failure for details.
- Under a machine, **Forward a port** submits the port, optional name and **Anyone with the link** checkbox together.
  Open an existing forward to open or copy its links, change access immediately or close it.
- **Session settings → Port forwards** lists only the forwards that session's agents opened. On a phone, expand
  **Details** in the same drawer. An inherited setting is read-only here.
- Under **Agent tools** in the same part: a switch per tool ("List forwards", "Open forwards", "Close forwards") and
  "Agents in here can change this"; a flip changes its own setting at once. Override here starts its checkboxes from the
  switches of the one it overrides and submits the selection with Make.
- Opening, making public and closing are an owner's only: the forwards go out under the owner's account. Others with
  Read see the list.

## Rules
- Ticks: Read ("See port forwards and which tools are on", Viewer) lets a person see the forwards and the switches;
  Use ("Forward ports", Viewer, agents only) gives the tools switched on; Manage ("Open and close port forwards",
  people) is an Admin's, and the methods also require an owner; Edit ("Switch the port forward tools on and off",
  people at Editor, agents at Admin) flips the switches. Every call also passes the machine rule: a person needs Use on
  the machine, the agents Work.
- To keep agents from forwarding, switch the tools off, take the agents' Use away on the port forwards thing, or
  Disable here: "nobody here and below sees port forwards, and agents here and below get no port forward tools".
- One forward per port per machine; reopening a port keeps how it was first opened.
- This device forwards only while the Pi is signed in to Radius and remote access is on (Global → Radius connection); otherwise
  its forwards are still listed, closed or made private, but none opens. While remote access is off, an owner turns it
  on right there (Radius's offer, `RemoteAccessOffer`); anyone else, and everyone while signed out, gets the link to
  Global → Radius connection. This Pi's own port is never forwarded, and
  This device holds at most 50 forwards.
- A forward's id is its carrier's (lowercase letters and digits, at most 24: Radius puts it in a DNS label). A public
  address needs no sign-in; the private one only lets the owner in.

## More
`pi:plugins` (the `override` kind: Override here and Disable here), `pi:harness` ("Tools on a kind (acting)"). The
carriers' registry is `ForwardCarriers` (`@earendil-works/pi-roam/v1/server/ports`). Related plugins: `pi.radius` (the
carriers, remote access), `pi.environments` (machines and the machine rule).
