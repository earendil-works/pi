# Port forwards

Port forwards give a program listening on a port of a machine (a dev server on 5173) an address of its own: private
to the owner signed in, or public for anyone with the link. Agents forward ports of the machine they work on with
their tools; an owner sees, opens, makes public and closes forwards in the Settings of the machine they lead to.

## What it adds
- **Port forward tools** (kind `pi.ports.forwards`, configuration, one of the agent tools): one seeded at Global,
  named "Port forward tools" ("Port forwards" in a Pi older than that name; rename it there), holding only the agents'
  tools' switches (`disabled`, a value per thing): one per tool (`list`, `open`, `close`) and `manage` (Agents in here
  can change this). The agents' alone: what people see and change of a machine's forwards doesn't depend on it. An `override` kind: the nearest one in effect at a place applies. People at Editor make one nearer (Override here),
  agents only at Admin.
- **A machine's port forwards** (a part at the end of every machine's Settings, `MachineSettingsParts`): its forwards,
  which are its carrier's, or why it can't forward now, for whoever sees the machine there (`ForwardsOn`).
- **Forward carriers** (server registry `pi.ports.carriers`): what forwards a machine kind's ports. The Radius plugin
  carries This device's and the Radius machine's; a machine kind without a carrier (an SSH host) can't forward.

## For agents
`pi__ports__forwards`, installed while the nearest port forward tools the session holds grants the agents Use, each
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
- **A machine's Settings → Port forwards** (Global Settings → This device, say) lists its forwards (name, port, who
  opened it, Public) or why it can't forward now. If the Pi needs a Radius sign-in or Remote access is off, readers with
  access to Global's Radius connection can open its Settings directly. Expand a failure for details. A machine whose
  kind can't forward (an SSH host) has no such part.
- **Forward a port** there submits the port, optional name and **Anyone with the link** checkbox together. Open an
  existing forward to open or copy its links, change access immediately or close it. Where the machine comes from above,
  its Settings are read only: change its forwards where it lives.
- **In a session's Settings** a machine from above lists only the forwards that session's agents opened; one that lives
  in the session lists them all. On a phone, expand **Details** in the same drawer.
- **Settings → Things → Agent tools → Port forward tools**: a switch per tool ("List forwards", "Open forwards", "Close
  forwards") and "Agents in here can change this"; a flip changes its own setting at once. Override here starts its
  checkboxes from the switches of the one it overrides and submits the selection with Make.
- Opening, making public and closing are an owner's only: the forwards go out under the owner's account. Others who see
  the machine see the list.

## Rules
- People: the machine rule alone. Use or Read on the machine shows its forwards; an owner with Use on it opens, makes
  public and closes them. Disabling or overriding the tools changes nothing for people: it never hides an open forward,
  nor its public link. To hide them from somebody, take away their access to the machine.
- The tools' ticks: Read ("See which tools are on", Viewer); Use ("Forward ports", Viewer, agents only) gives the tools
  switched on, each call also needing the agents' Work on the machine; Edit ("Switch the port forward tools on and off",
  people at Editor, agents at Admin) flips the switches.
- To keep agents from forwarding, switch the tools off, take the agents' Use away on the port forward tools, or
  Disable here: "agents here and below get no port forward tools". What is open stays open: a forward ends only when it
  is closed.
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
