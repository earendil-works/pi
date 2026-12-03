# 9 · Interfaces: This device and an SSH host

## The use case

Every session so far ran its commands on **This device**, the machine p4's server runs on. Anna also has a build box at
home, `build-box`, that she reaches over SSH, and she wants it in Pi next to This device, so that it reaches both Family
(the session Weekly shop) and Coding (Deploy fix): Leo may use it for his sessions' files and terminals, the agents
may work there, and only Anna may change its address. The harness, Files, Terminals and the Who may table should treat
both the same way: "a machine". Only connecting differs: This device runs commands right here, build-box needs an SSH
connection. One part is still open: an agent's bash on build-box needs the ssh plugin's worker side, which isn't
designed yet (end of "The code"); until then build-box serves Files and Terminals.

## What you'll learn

- **Interfaces:** a contract many kinds implement, each from its own plugin: `defineInterface`, its owner
  (`thingInterface`), and kinds that implement it (`defineThing(name, { implements, ... })`), each an ordinary kind with
  its own store, views, Settings, Make and ticks.
- **Consumers that never name a kind:** an interface-wide harness part (`thingHarness(self, MachineV1, part)`), the add
  dialog's group heading (`interfaceHeading`) and views for every machine (`interfaceViews`), holding a thing through
  the interface (`thingAs`, `useThingAs`), and the owner's registries keyed by kind (`MachineEnvs` on the worker;
  `MachineHosts` on the server: built with the backup's folder target, ERNDL-1269; Files and Terminals add their parts
  with [ERNDL-1262](https://linear.app/earendil/issue/ERNDL-1262), planned).
- **The machine's ticks and `env`:** Use (people), Work (agents); the harness part's `env(location, ctx)` and
  `session.location`.
- **Pickers and Make:** the location picker on `useMachines` (the machine rule), Make for every machine kind with
  `makeTick(MachineV1)` or one kind with `makeTick(SshHost)`, and a kind's make step (`Make`, `MakeProps`).
- **Versions:** how an interface moves on (`evolveInterface`), and what only kinds write.

## What Anna sees

*Pi's add dialog: the Machines group (its heading from the interface's owner), then SSH host's own make step.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs"><b>Pi</b></span><span class="who">Anna</span></div>
  <div class="sheet">
    <div class="h">Add · Machines</div>
    <div class="row on"><span class="badge k-machine">S</span> SSH host <span class="muted">· plugin ssh</span></div>
    <div class="h">SSH host</div>
    <div class="row">Name <span class="input">build-box</span></div>
    <div class="row">Host <span class="input">build-box.local</span> User <span class="input">anna</span> Port <span class="input">22</span></div>
    <div class="row"><span class="btn primary">Add</span> <span class="btn">Cancel</span></div>
    <div class="note">No "This device" row: its kind is <code>makers: "plugin"</code>, so no Make offers it.</div>
  </div>
</div>
```

*build-box's Who may table in Pi: the interface's ticks (Use, Work) and the SSH host's own (Edit).*

```mock
<div class="win">
  <div class="sheet">
    <div class="h">Share · build-box</div>
    <table class="ticks">
      <tr><th></th><th>Use</th><th>Edit</th><th>Work</th></tr>
      <tr><td>Everyone here</td><td><span class="c given"></span></td><td><span class="c empty"></span></td><td></td></tr>
      <tr><td>Anna <span class="muted">· maker</span></td><td><span class="c given"></span></td><td><span class="c given"></span></td><td></td></tr>
      <tr><td>Agents</td><td></td><td></td><td><span class="c given"></span></td></tr>
    </table>
    <div class="note">Use and Edit are for people, Work for agents: an agent row never shows Use.</div>
  </div>
</div>
```

*The location picker on Leo's page in p3: the machines he may use there, both from Pi, whatever their kind.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Coding › <b>p3</b></span><span class="who">Leo</span></div>
  <div class="body">
    <div class="h">Where it works</div>
    <div class="row on"><span class="badge k-machine">T</span> This device <span class="muted">· agents have Work</span></div>
    <div class="row"><span class="badge k-machine">S</span> build-box <span class="muted">· agents have Work</span></div>
    <div class="row">Folder <span class="input">/home/anna/p3-things</span></div>
  </div>
</div>
```

## The concept: one interface, many kinds

**Problem.** A session needs "a machine", but machines differ. This device runs commands with Node, here. An SSH host
connects elsewhere, with code and settings of its own. If the harness, Files, Terminals and the Who may table had a
case per kind, every new machine plugin would change them, and Use ("may run my sessions here") would be declared per
kind with the risk of meaning two things.

**Example.** The environments plugin declares the **interface** `environments.machine` (`MachineV1`): a `status`, and
the ticks Use and Work with their default ticks, once. Its kind `environments.this-device` implements it. The ssh
plugin, written by someone else, brings the kind `ssh.host`, which implements the same interface and adds its own
address and its own Edit tick. The machine harness part, Files and Terminals hold machines through the interface and
never name a kind. The Who may table of build-box shows the interface's ticks and the SSH host's Edit.

**Rule.** An interface declares the members and ticks every implementing kind has; each implementing kind is an
ordinary kind (chapters 1 to 8): its contract is the interface's members merged with its own, served by its own
plugin, its data in its own store, its look, Settings, Make and harness part its own. Consumers hold a thing through the
interface. Native code (an SSH connection, a Node environment) never enters the interface: it goes through the owner's
registries, keyed by kind.

*One interface, two kinds, three hosts: consumers go through the interface; each kind brings its own code.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    ADD["AddThing<br/><small>the Machines group</small>"]
    SPG["ssh.host page entry<br/><small>title, icon, Settings, Make</small>"]
  end
  subgraph WORKER["Worker · Deploy fix"]
    HP["machine part (MachineV1)<br/><small>env(location, ctx)</small>"]
    ENV["MachineEnvs<br/><small>keyed by kind</small>"]
  end
  subgraph SERVER["Server"]
    IF["environments.machine<br/><small>the owner: its history</small>"]
    TDS["environments.this-device<br/><small>its object; connector: here</small>"]
    SSS["ssh.host<br/><small>its object, its store; connector: SSH</small>"]
    MH["MachineHosts<br/><small>keyed by kind</small>"]
  end
  ADD -- "draws Make" --> SPG
  SPG -- "makeIn(pi, SshHost, { name, input })" --> SSS
  HP == "held machines of every kind" ==> ENV
  TDS -- "connector" --> MH
  SSS -- "connector" --> MH
  IF -. "history: ThingKindsView" .-> HP
  class IF,HP focus;
  class ADD,SPG,TDS,SSS plugin;
  class MH,ENV store;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

The rules that come with interfaces:

- **The merge.** The interface's names are reserved: no kind member or tick reuses one. A plain interface member stays
  plain (no kind tick names `status`, or it would vanish from every caller without that tick). A kind adds no members
  of its own to an interface tick (`work` also giving `address`): it declares its own tick, as SSH host's Edit. A kind
  tick may include an interface tick (Edit including Use). A kind's own edits never touch the interface's part.
- **One owner per interface.** `thingInterface(host, MachineV1)` registers its history; a second owner, or a kind of
  the interface's name, fails to load. Kinds work on their own copy of the interface, so they don't need the owner
  installed; when it is, a kind whose copy the owner declares otherwise is reported and not listed as implementing it.
- **Each kind is served by its own plugin,** and registers on every host that holds its things through the interface:
  `thingServer` on the server, `thingHarness(self, Kind)` on the worker and `thingPage(self, Kind, ...)` on the page,
  with or without parts.
- **A kind's own data lives in its own store,** and its Settings view shows some or all of it (an SSH host's address).
  No secret ever goes into state or input: SSH keys stay the server's, logins use the vault (p4's sealed store for
  secrets, [chapter 10](10-logins-and-secrets.md)).
- **An uninstalled kind's things stay,** with their rows, ticks and the plugin's store data. They drop out of interface
  lists (a machine picker, Files' machines: they can't be used) and stay as unavailable rows in plain lists; holders
  through the interface are told `uninstalled`. A deleted one's cleanup (its `deleted` hook) waits until the plugin is
  back. Reinstalling brings them back.

**Make per kind or per interface.** `makeTick(MachineV1)` (`@make:environments.machine`) covers every machine kind,
also kinds installed later; `makeTick(SshHost)` (`@make:ssh.host`) only SSH hosts. A kind's `makers` caps it: This
device is `makers: "plugin"`, so no Make ever offers it, and `ssh.host` is `makers: "people"`, so no agent adds an SSH
host whatever Make it holds. (Workspaces have kinds too, workspace kinds, which also say where they may be made, with
`madeIn`. That comes with the coding app in [chapter 12](12-an-app.md).)

**A kind's `one` thing.** This device declares `one: { name: "This device", input: {} }`. The things layer makes that
thing in Pi when the kind registers, finds it again after a rename, and keeps it there as a fixed thing: nobody
deletes, moves or links it elsewhere. Server code finds it with `OneThing { kind }`.

## The code

The environments plugin gains the interface and This device's kind; a new plugin, ssh, adds a second kind. File by
file.

### `environments/contract.ts`: the interface and This device

The interface lives in the plugin's `contract.ts`: data only, imported by every facet of the plugin; plugins that
implement it get it through `/v1`, where p4 promises every built-in kind and interface.

```ts
// environments/contract.ts: what every machine is (the interface), and this device's kind.

import { arr, bool, defineInterface, defineThing, obj, oneOf, remote, Server, str } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

/** Whether a machine can be used. */
export const MachineStatus = oneOf("ready", "unavailable");

/** What every machine is: its status, and the people's and agents' ticks on it. */
export const MachineV1 = defineInterface("environments.machine", {
  version: 1,
  state: { status: MachineStatus },                                  // plain: everyone let in sees it
  ticks: {
    use: { label: messages.message("tickUse"), for: "people" },      // may run my sessions and files here (gives no member)
    work: { label: messages.message("tickWork"), for: "agents" },    // the agents run commands there
  },
  defaultTicks: { everyone: ["use"], agents: ["work"] },
});

/** This device: the machine p4 runs on; one per Pi, made by this plugin. */
export const ThisDevice = defineThing("environments.this-device", {
  implements: MachineV1,
  version: 1,
  makers: "plugin",
  one: { name: "This device", input: {} },
  input: obj({}),
  ticks: {},                                                         // none of its own: the interface's Use and Work
});

/** A machine as the picker shows it: whether the machine rule lets the caller use it, whether the agents may work. */
export const MachineRow = obj({ id: str(), name: str(), usable: bool(), agentsWork: bool() });

/** The machines a caller is let in on in `workspace`, of every machine kind, whole and live (see the picker below). */
export const Machines = remote("environments.machines", {
  version: 1,
  params: { workspace: str() },
  hostAddress: () => Server(),
  admission: obj({}),                                                // a person or an agent present in `workspace`
  state: { machines: arr(MachineRow) },
});
```

What is new:
- **`defineInterface(name, {...})`** declares members, ticks and default ticks as `defineThing` does, but it is data:
  nothing serves it. Its identity is its name, version and a fingerprint of its members and ticks with whom each tick
  is for; each plugin that imports it bundles its own copy, and copies are compared by that identity.
- **`implements: MachineV1`** merges the interface into This device's contract: `ThisDevice.contract` has `status`,
  Use and Work, their labels and the default ticks. This device has no data of its own, so it declares no tick of its
  own: the owner gets Use, the agents Work.
- **Where a conversation works** is the harness's shared `Location` (`/v1`): a machine thing's id and a full folder
  path on it (`folder` must start with `/`), checked by its schema wherever a location is written.
- **Use (for people) and Work (for agents) give no member;** consumers read them with `granted.has`. Machines are the
  kind where people's tick and agents' tick differ in meaning: Leo with Use may start his sessions there; the agents
  with Work run commands there.

### `environments/server.ts`: the owner, This device's object, and its connector

```ts
// environments/server.ts: the machine interface's owner, This device's object, the machine picker's projection, and
// the machine kinds' hosts with This device's connector.

import { constant, contribute, defineFacet } from "@earendil-works/p4/v1";
import {
  MachineHosts, NodeExecutionEnv, ServerRuntime, thingInterface, thingServer,
} from "@earendil-works/p4/v1/server";
import { MachineV1, ThisDevice } from "./contract.ts";
import { serveHosts } from "./hosts.ts";
import { serveMachines } from "./machines.ts";

export default defineFacet((host) => {
  thingInterface(host, MachineV1);                                        // the owner: the interface's history
  thingServer(host, ThisDevice, { implement: () => ({ status: constant("ready" as const) }) });   // here while served
  serveMachines(host);                                                    // Machines { workspace }, below
  serveHosts(host);                                                       // MachineHosts, keyed by kind
  contribute(host, "environments.this-device-host", (self) => {
    const runtime = self.registry(ServerRuntime);
    const env = new NodeExecutionEnv({ cwd: "/" });                       // one host for every connect
    self.contribute(MachineHosts, {
      kind: ThisDevice.name,
      connect: async () => ({ env, hidden: [runtime.value.dataDir] }),    // Pi's data folder hidden
    });
  });
});
```

The machine's server host is the owner's registry `MachineHosts`, keyed by kind: each machine kind's server facet
contributes its connector, This device's the server's own file system with Pi's data folder hidden (above). Files and
Terminals add their parts of the host (names, staged uploads, terminals) and `machineGone`, which every machine kind's
`deleted` calls, with Files ([ERNDL-1262](https://linear.app/earendil/issue/ERNDL-1262), planned): there each machine
kind's `thingServer` gets `deleted: async (machine, ctx) => machineGone(machine, ctx)`.

- **`thingInterface`** makes the environments plugin the interface's owner: its history (each version's identity) goes
  to the things layer's `ThingInterfaces`, and pages and workers read it from `ThingKindsView`.
- **`MachineHosts`** (above) is the owner's registry, keyed by kind: each machine kind's server facet contributes its
  connector, and server code reaches a machine's host through it with `reachMachine(things, hosts, workspace,
  machine, ctx)` (its kind from the server's answer there; none for a thing that is no machine). The backup's folder
  target uses it today; Files and Terminals with ERNDL-1262. The connection never enters the interface: a remote
  reference carries data, not handles.
- **Every machine kind's `deleted` calls `machineGone`** (it closes the machine's terminals and its connection): an
  author rule of the machine interface. There is no hook that runs for every kind; each kind calls it.
- **This device's connector** is the plugin's own code (Node's environment over the server's file system, Pi's data
  folder hidden), not p4 API.
- **`serveMachines`** (`environments/machines.ts`) serves the machine picker's projection, below.

### `environments/worker.ts`: `env`, and where tools run

The machine interface's harness part gives the session's agent its execution environment. Bash asks the harness for
the environment at the conversation's location (a **conversation** is one agent's thread of messages: a session has a
main one, and one per subagent); the part finds the held machine there, checks Work, and asks that machine's kind's
`MachineEnvs` entry. The plugin's own file, whole:

```ts
// The environments plugin on a session's worker: the machine kinds' environments (`MachineEnvs`, composed here by
// kind), This device's registration and its entry (a Node environment in the location's folder: the worker runs on
// the device the server runs on), and the owner's interface-wide harness part over the held machines of every kind.
// The part gives the execution environment at a location on a machine the agent holds with Work, from that machine's
// kind's entry (its published grant offers it, its reference decides at the call), and a prompt section saying where
// tools run: the machine and folder of the request's own environment. It never names a kind: a held machine whose kind
// has no entry here (an SSH host until its worker side exists) gives no environment, and the prompt says so. A location
// on a machine not held (deleted, hidden, Work withheld: no tick, not held) has none either, and nothing falls back
// (things-decisions 116).

import { type ComposeContext, type Context, contribute, defineFacet, type RegistryTable } from "@earendil-works/p4/v1";
import {
  type ExecutionEnv,
  type HarnessLocation,
  type HarnessPart,
  type InterfaceHeld,
  NodeExecutionEnv,
  type PromptSection,
  thingHarness,
} from "@earendil-works/p4/v1/worker";
import { MachineV1, ThisDevice } from "./contract.ts";
import { type MachineEnvironment, MachineEnvs } from "./contract.worker.ts";

/** A machine the agent holds, of any kind. */
type Machine = InterfaceHeld<typeof MachineV1>;

export default defineFacet((host, self) => {
  host.serve(MachineEnvs, { compose: envsByKind });
  thingHarness(self, ThisDevice);
  self.contribute(MachineEnvs, [
    { kind: ThisDevice.name, env: async (_thing, { folder }) => new NodeExecutionEnv({ cwd: folder }) },
  ]);
  // The part reads `MachineEnvs`: a registry is read from an object's `self` (a facet's setup only contributes), so the
  // part comes from a host-lifetime object of its own.
  contribute(host, "environments.machine-part", (part) => {
    const envs = part.registry(MachineEnvs);
    // Each environment the part gave, with the name of the machine it is on: the prompt names the machine of the
    // request's own environment (Durable resolves it before the sections), never a location read again.
    const given = new WeakMap<ExecutionEnv, string>();
    thingHarness(part, MachineV1, (things) => machinePart(things, envs, given));
  });
});

/**
 * The part over `things`: the prompt section always (with no machine it says commands cannot run), and with a machine
 * held, `env`. A held machine works for a location when its grant as published has Work and its kind has an entry in
 * `envs` now (what the part offers); its reference decides at the call (live, with Work now: a grant taken back since,
 * or the reference withdrawn, gives none; a call already running finishes).
 */
function machinePart(
  things: readonly Machine[],
  envs: { readonly value: ReadonlyMap<string, MachineEnvironment> },
  given: WeakMap<ExecutionEnv, string>,
): HarnessPart {
  const prompt = whereSection(given);
  if (things.length === 0) return { prompt };
  const working = (machine: string) =>
    things.find((held) => held.thing === machine && held.granted.has("work") && envs.value.has(held.kind));
  return {
    prompt,
    env: async (location: HarnessLocation, context: Context) => {
      const held = working(location.machine);
      if (held === undefined || held.ref.state.value.kind !== "live" || !held.ref.granted.has("work"))
        return undefined;
      const env = await envs.value.get(held.kind)!.env(held.thing, location, context);
      given.set(env, held.ref.name.value);
      return env;
    },
  };
}

/** What the agent reads when no machine gives it an environment. */
const NO_MACHINE = "No machine is available here: commands cannot run.";

/**
 * The section telling the agent where its tools run, read at each request: the machine and folder of the request's
 * environment when this part gave it, that no machine is available when there is none, nothing for another part's.
 */
function whereSection(given: WeakMap<ExecutionEnv, string>): PromptSection {
  return {
    key: "machine",
    render: ({ env }) => {
      if (env === undefined) return NO_MACHINE;
      const machine = given.get(env);
      return machine === undefined ? undefined : `Tools run on ${machine}, in ${env.cwd}.`;
    },
  };
}

/** `MachineEnvs`' value: every contribution's entries by kind, in plugin order; a kind taken already is reported. */
function envsByKind(
  table: RegistryTable<readonly MachineEnvironment[]>,
  { report }: ComposeContext,
): ReadonlyMap<string, MachineEnvironment> {
  const byKind = new Map<string, MachineEnvironment>();
  const owners = new Map<string, string>();
  for (const { value, plugin } of table) {
    for (const entry of value) {
      const owner = owners.get(entry.kind);
      if (owner !== undefined) {
        report({ message: `the environment of "${entry.kind}" is contributed twice`, plugins: [owner, plugin] });
        continue;
      }
      owners.set(entry.kind, plugin);
      byKind.set(entry.kind, entry);
    }
  }
  return byKind;
}
```

- **`thingHarness(self, MachineV1, part)`** is one part over the held things of every kind implementing the interface,
  each an `InterfaceHeld`: its `kind`, its grant, and its reference typed as the interface. Any plugin may add such a
  part (Files and Terminals each do): one per plugin and interface, all applied.
- **`env(location, ctx)`** answers the environment at a location, or `undefined` when this part gives none there. The
  harness asks it at the conversation's location (`session.location(conversation, ctx)`: its own once moved, else its
  owner's, else the session's; moving goes through the session's agent thing, [chapter 11](11-sessions.md), with the
  `location_move` tool).
- **A grant is checked twice:** the published grant (`held.granted`) decides what the part offers; the machine's
  reference decides at the call (live, with Work now), so Work taken back after the offer gives no environment, while
  a command already running finishes.
- **The prompt names the request's own environment:** Durable resolves a request's environment before it renders the
  prompt, so the section takes the machine and folder of that environment (the part remembers which machine each
  environment it gave is on); it never reads the location a second time, which a move in between could change. With no
  machine held the part gives only the prompt, saying commands cannot run.
- **The part never knows a kind:** This device's Node environment is its kind's `MachineEnvs` entry (the owner's
  worker registry in `environments/contract.worker.ts`, `{ kind, env(thing, location, ctx) }` entries keyed by kind,
  through `/v1/worker` for other machine plugins). A kind without an entry gives no environment, and the prompt says
  so. Two plugins contributing one kind's entry: the first by plugin name keeps it, the second is reported.
- **Why Node only for This device.** The worker runs on the same device as the server. Running a remote machine's
  commands here would run them on the wrong machine.

### `environments/web.tsx`: the group's heading, the machine view, This device's look

```tsx
// environments/web.tsx: the machine interface's page side: the add dialog's group heading for every machine; This
// device's look.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { BuildIcon, ComputerIcon, interfaceHeading, thingPage } from "@earendil-works/p4/v1/web";
import { MachineV1, ThisDevice } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  interfaceHeading(self, MachineV1, { title: messages.message("machines"), Icon: BuildIcon });
  thingPage(self, ThisDevice, { title: messages.message("thisDevice"), Icon: ComputerIcon, views: [] });
  self.contribute(Translations, messages.translations);
});
```

The machine view for every machine (status, and Files and Terminals once they exist) comes later
([ERNDL-1426](https://linear.app/earendil/issue/ERNDL-1426), planned): one more line, `interfaceViews(self, MachineV1,
[{ view: "environments.machine", title: messages.message("view"), area: "main", View: MachineView }])`.

- **`interfaceHeading`** names the Machines group in the add dialog; only the owner's counts.
- **`interfaceViews`** (planned, above) offers the machine view (status, Files, Terminals) for every machine, whichever
  kind, beside the kind's own views. Any plugin may add views for an interface.
- **`MachineView`** (planned with it) holds the thing as the interface, `useThingAs(MachineV1, workspace, thing)`,
  which answers loading, denied, unavailable (with why: its plugin not installed, this page lacking the kind's page
  facet, a version this code doesn't know) or ready with the reference.

### The ssh plugin: a second kind

The ssh plugin imports the interface through `/v1`. Its address is its own data, in its own store, under its own Edit
tick; it connects with the server's own SSH keys, so it stores no secret.

```ts
// ssh/contract.ts: the SSH host, a machine kind. People make one with its address; it connects with the server's own
// SSH keys, so no secret is stored.

import { defineThing, int, MachineV1, method, obj, opt, str } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

/** An SSH host's address: its own data, and what the make step asks for. */
export const SshAddress = obj({
  host: str({ min: 1, max: 253 }),
  user: str({ min: 1, max: 64 }),
  port: opt(int({ min: 1, max: 65_535 })),
});

export const SshHost = defineThing("ssh.host", {
  implements: MachineV1,
  version: 1,
  makers: "people",
  state: { address: SshAddress },
  methods: { setAddress: method(SshAddress) },
  ticks: { edit: { label: messages.message("tickEdit"), for: "people", gives: ["address", "setAddress"] } },
  input: obj({ address: SshAddress }),
});
```

Anna, its maker, gets Edit by the maker rule ([chapter 7](07-who-may.md)); no default needed.

```ts
// ssh/server.ts: the SSH host's object (status, its address under Edit), its store, and its connector; refuse a host
// that can't be reached when someone makes one.

import { defineFacet, invalid, Translations } from "@earendil-works/p4/v1";
import { machineGone, MachineHosts, thingServer } from "@earendil-works/p4/v1/server";
import { probe, sshHost } from "./connection.ts";
import { SshHost } from "./contract.ts";
import { messages } from "./messages.ts";
import { serveSshStore, SshStore } from "./store.ts";

export default defineFacet((host, self) => {
  serveSshStore(host);
  thingServer(host, SshHost, {
    implement: ({ thing, self }) => {
      const store = self.get(SshStore, {});
      return {
        status: store.statusOf(thing),                                  // ready while the host answers
        address: () => store.addressOf(thing),                          // Edit's: a builder, read only for Edit holders
        setAddress: (address, ctx) => store.setAddress({ thing, address }, ctx),
      };
    },
    // Before the commit that makes the machine: a throw makes nothing.
    making: async ({ thing, input }, ctx) => {
      const reached = await probe(input.address, ctx);
      if (reached.kind === "failed") {
        throw invalid("args", `ssh: ${input.address.host} is not reachable: ${reached.error}`, {
          message: messages.message("unreachable"),
        });
      }
      await (await ctx.get(SshStore, {})).setAddress({ thing, address: input.address }, ctx);
    },
    deleted: async (thing, ctx) => {
      await machineGone(thing, ctx);                                    // the machine interface's author rule
      await (await ctx.get(SshStore, {})).clear({ thing }, ctx);
    },
  });
  self.contribute(MachineHosts, [{ kind: SshHost.name, connect: (thing, ctx) => sshHost(thing, ctx) }]);
  self.contribute(Translations, messages.translations);
});
```

- **An implementing kind's object is the kind's own:** `implement` builds the interface's members (`status`) and the
  kind's own (`address`, `setAddress`), admitted by the kind's ticks, as for any kind. Its hooks are `thingServer`'s
  (`making`, `made`, `deleted`, ...).
- **`SshStore`** (`ssh/store.ts`) is the plugin's own `local` store keyed by thing, as notes has; `probe` and `sshHost`
  (`ssh/connection.ts`) are its SSH transport. None is p4 API.
- **`MachineHosts`** takes the SSH host's connector as it takes This device's; `machineGone` comes with Files
  ([ERNDL-1262](https://linear.app/earendil/issue/ERNDL-1262), planned), as for This device above.

```tsx
// ssh/web.tsx: the SSH host's page entry: its look, its Settings (the address, under Edit) and its make step.

import { useState } from "react";
import { defineFacet, type Static, Translations, withTicks } from "@earendil-works/p4/v1";
import { CloudIcon, type MakeProps, thingPage, useMessages } from "@earendil-works/p4/v1/web";
import { SshAddress, SshHost } from "./contract.ts";
import { messages } from "./messages.ts";
import { AddressForm } from "./address-form.tsx";

export default defineFacet((_host, self) => {
  thingPage(self, SshHost, {
    title: messages.message("sshHost"),
    Icon: CloudIcon,
    views: [],
    Settings: ({ ref }) => {
      const edit = withTicks(ref, "edit");
      return edit === undefined ? null : <AddressForm address={edit.address} save={edit.setAddress} />;
    },
    Make: SshMake,
  });
  self.contribute(Translations, messages.translations);
});

/** The make step: host, user and an optional port; the server checks the input against `SshAddress`. */
function SshMake({ onReady }: MakeProps<{ address: Static<typeof SshAddress> }>) {
  const { t } = useMessages(messages);
  const [host, setHost] = useState("");
  const [user, setUser] = useState("");
  const [port, setPort] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onReady({ address: port === "" ? { host, user } : { host, user, port: Number(port) } });
      }}
    >
      <label>{t("host")} <input value={host} onChange={(event) => setHost(event.target.value)} /></label>
      <label>{t("user")} <input value={user} onChange={(event) => setUser(event.target.value)} /></label>
      <label>{t("port")} <input value={port} inputMode="numeric" onChange={(event) => setPort(event.target.value)} /></label>
      <button type="submit" disabled={host === "" || user === ""}>{t("add")}</button>
    </form>
  );
}
```

`AddThing` (chapter 4) needs nothing new: limited to the machine interface (`of: MachineV1`), it lists the machine
kinds `makes` offers under the owner's heading, then draws the chosen kind's `Make`. The name comes from the add dialog,
beside the input. The machine view comes from the owner (`interfaceViews`); the SSH host's own data is its Settings.

**Not designed yet: the SSH host's worker side.** The address is the kind's own data under Edit, which an agent holding
the machine with Work only isn't granted, so a remote machine's environment on the worker has to reach the server's SSH
connection some other way. That is designed with the ssh plugin
([ERNDL-731 pi-env and devices](https://linear.app/earendil/issue/ERNDL-731)). Until then the ssh plugin registers the
kind on the worker with `thingHarness(self, SshHost)` and contributes no `MachineEnvs` entry: build-box serves Files and
Terminals through its connector, and an agent's bash runs only where a kind answers `env`.

### Holding a thing through the interface on the server

Files' server code holds a machine as the interface, never naming its kind:

```ts
// files/server.ts (shape): in the object's factory, a holder for machines; per call, the machine as the interface.
const asMachine = thingAs(self, MachineV1);
const machine = await asMachine({ workspace, thing }, ctx);          // InterfaceRef<typeof MachineV1>
if (machine.status.value !== "ready") throw unavailable(...);
```

`thingAs` takes the thing's kind from the caller's answer (never from the caller), picks the newest version the server
binds that implements exactly this copy of `MachineV1`, and holds the real object of that kind, admitted by its own
ticks. When it can't, it throws a `PluginError` naming the party to update: `uninstalled` (the kind's plugin is gone),
`interface_version` (the kind implements another version of the interface), `interface_mismatch` (its copy of this
version differs).

### The location picker: the machine rule on the page

A new session and a project ask where they work: a machine and a folder on it. The picker lists the machines the
person may use there with `useMachines(workspace)`: the projection `Machines { workspace }`, whole (a workspace has a
few machines), live, `undefined` while it loads or where the person is not present, each row
`{ id, name, usable, agentsWork }`, by name (`useMachines` sorts the server's id order). Machines the person
may only edit show as not usable. This is **the machine rule**, the same in the picker, in Files, in Terminals and when
a session starts: a person needs Use, an agent Work, server code always may.

```tsx
// coding/location-picker.tsx: picks where something works: a machine the person may use here, and a full folder path
// on it. `null`: no folder chosen (a session then gets a folder of its own, chapter 11).

import { useState } from "react";
import type { Location } from "@earendil-works/p4/v1";
import { useMachines, useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** A half-typed location (a machine and the folder text) and the value it last handed up. */
type Editing = { machine: string; folder: string; handed: Location | null };

export function LocationPicker({ workspace, value, onChange }: {
  workspace: string;
  value: Location | null;
  onChange: (next: Location | null) => void;
}) {
  const { t } = useMessages(messages);
  const machines = useMachines(workspace);                       // MachineRow[], or undefined while loading or denied
  const [editing, setEditing] = useState<Editing | undefined>(undefined);
  // A value changed from outside (defaults loaded, a move reported) drops the local edit: the picker shows `value` now.
  if (editing !== undefined && !sameLocation(editing.handed, value)) setEditing(undefined);
  if (machines === undefined) return null;
  const shown = editing ?? { machine: value?.machine ?? machines.find((row) => row.usable)?.id ?? "", folder: value?.folder ?? "" };
  const hand = (machine: string, folder: string) => {
    const next = machine === "" || folder.trim() === "" ? null : { machine, folder: folder.trim() };
    setEditing({ machine, folder, handed: next });
    onChange(next);
  };
  return (
    <fieldset>
      <select value={shown.machine} onChange={(event) => hand(event.target.value, shown.folder)}>
        {machines.map((row) => (
          <option key={row.id} value={row.id} disabled={!row.usable}>
            {row.name} {row.usable ? (row.agentsWork ? t("agentsWorkHere") : "") : t("notUsable")}
          </option>
        ))}
      </select>
      <input value={shown.folder} placeholder="/home/leo/project" onChange={(event) => hand(shown.machine, event.target.value)} />
    </fieldset>
  );
}

/** Two locations (or none) are the same: field by field. */
function sameLocation(a: Location | null, b: Location | null): boolean {
  return a === null || b === null ? a === b : a.machine === b.machine && a.folder === b.folder;
}
```

- **The picker follows its value.** It shows `value` as it is now, so a default that loads late or a move reported by
  the worker shows at once. Only while the person types does it keep their half-typed machine and folder, and a change
  from outside drops that edit.
- **The picker is a convenience.** Whatever it hands is checked again on the server where it is used: a session's
  start checks Use (or Work for an agent maker) on the machine in its commit ([chapter 11](11-sessions.md)).
- **`agentsWork`** tells the person whether the agents hold Work there: the permission, not a working environment
  (build-box's bash still waits for its worker part). A machine Leo may use but the agents may not work on would start
  a session whose bash can't run. The label reads "agents have Work" (`agentsWorkHere`).
- **By name:** `useMachines` sorts the rows with `compareNames` (`/v1/web`: the folded names, the id breaking ties), the
  order the page sorts every whole list by.
- The coding plugin's `messages.ts` gains `agentsWorkHere` and `notUsable`. The new-session form
  ([chapter 11](11-sessions.md)) and the project's make step ([chapter 12](12-an-app.md)) use the picker.


## What happens when Anna adds build-box

*Making an SSH host: the page picks the kind under the Machines group and its Make step hands over the input; the
server checks Make for that kind before anything is written.*

```mermaid
sequenceDiagram
  participant P as Anna's page
  participant W as Server: Workspace (Pi)
  participant H as Server: ssh.host hooks
  participant S as Server: things store
  P->>P: AddThing → Machines → SSH host, draws SshMake
  P->>W: makeThing({ kind: "ssh.host", name: "build-box", input })
  W->>W: Make for ssh.host (its own, or the interface's)? input fits?
  W->>H: making({ thing, input })
  H-->>W: reachable; address stored in the ssh store
  rect rgb(255,244,229)
  W->>S: commit: thing, link, Everyone's Use, Agents' Work, Anna's maker rows
  end
  S-->>P: { thing: build-box }
```

1. Anna opens Add in Pi and picks Machines. `AddThing` lists the machine kinds `makes` offers her: SSH host. This
   device is `makers: "plugin"`, so it isn't offered.
2. She types `build-box.local` and `anna`. `SshMake` hands `{ address: { host, user } }` to `onReady`.
3. The page calls `Workspace.makeThing({ kind: "ssh.host", name: "build-box", input })`. The server checks Make for
   `ssh.host` (`@make:ssh.host`, or `@make:environments.machine`, which covers every machine kind) and the input
   against the kind's schema, then runs `ssh.host`'s `making`, which probes the host and stores the address in the ssh
   plugin's store.
4. One commit makes the thing (kind `ssh.host`), links it in Pi, writes the interface's default ticks (Everyone's Use,
   the Agents' Work) and Anna's maker rows (Use, Edit).
5. Leo's location picker in p3 (below Coding, below Pi) now lists build-box as usable, with "agents have Work". Gran sees
   build-box too, but its Settings have no address form: Edit isn't hers, so `address` and `setAddress` are absent from
   her reference.
6. Deploy fix's worker and Weekly shop's (a session in Family) each get a new held list with build-box (granted `work`).
   The machine part is called again. For a conversation on build-box, `env` finds no `MachineEnvs` entry for
   `ssh.host` and answers `undefined`, so bash can't run there yet (ERNDL-731); Files and Terminals reach build-box
   through its connector in `MachineHosts` on the server.

**And when the owner uninstalls the ssh plugin:** the server's registry no longer has `ssh.host`. build-box stays, with
its rows, ticks and the ssh store's address. Holders of build-box wait (Chord's `not_served`), and holding it through
the interface answers `uninstalled`; `MachineHosts` has no connector for `ssh.host`, so Files and Terminals can't reach
it; the machine part no longer gets it, so no environment and no "Tools run on build-box" line. Holders of This device
are not touched. The location picker and other interface lists leave build-box out (it can't be used); plain lists (What
is here) show it unavailable. If Anna deletes build-box meanwhile, its cleanup (`ssh.host`'s `deleted`) waits until the
plugin is back. Reinstalling the plugin brings it back as it was.

## When the interface changes

The environments plugin later adds the machine's operating system to every machine. That is the interface's next
version:

```ts
// environments/contract.ts: version 2 adds `os`, every kind's to fill
export const MachineV2 = evolveInterface(MachineV1, (e) => e.addState("os", oneOf("linux", "macos", "windows")));

// ssh/contract.ts: the SSH host moves to it in its own next version
export const SshHostV2 = SshHost.evolve((e) => e, { implements: MachineV2 });
```

- **An interface step is Chord's edits, with the step's mappings** (the third argument, keyed by the version before,
  in the shape of Chord's `accepts`): what a holder of the older version reads of what changed. Adding `os` needs none:
  older holders just don't see it.
- **A kind moves to the next version in its own `evolve`:** the interface's step is replayed onto its contract first,
  then its own edits, in one version. A kind that hasn't moved keeps working for v1 consumers; a v2 consumer is told
  `interface_version` naming the kind's plugin to update, and the owner reports at load that the kind implements only
  v1.
- **Older holders keep working through `accepts`,** as for every kind (`target-api.md` section 4): the things
  layer composes the interface's step mappings into each implementing kind's `accepts`, and the kind writes only its
  own members' mappings.
- **Only removing an interface method is interface-specific:** a step may supply a shared replacement `call` itself;
  where its owner can't write one for every kind and leaves the removed method unmapped, each implementing kind
  supplies the replacement for older holders in its `accepts` (checked when the kind's plugin loads).
- **Choose an interface's ticks carefully before publishing:** renaming or splitting an interface tick in a later
  version means every kind tick that includes it should be updated by its author (or callers use the new tick name
  with `withTicks`).
- **A shared replacement reads only members later versions keep unchanged:** a step's replacement of a removed method
  (`call(args, ctx, current)`) is written against its step's version, but it gets the object's current members, and
  nothing maps them down for it. So for as long as it is served, later versions keep every member it reads as it was.

## Recap

| API | What it does |
|---|---|
| `defineInterface(name, { version, state?, methods?, events?, ticks, defaultTicks? })` | declares an interface: members and ticks many kinds implement; data, never served ([reference](16-reference.md)) |
| `evolveInterface(prev, edit, mappings?, data?)` | its next version: Chord's edits, the step's mappings for older holders |
| `defineThing(name, { implements, ... })`, `Kind.evolve(edit, { implements })` | a kind implementing an interface, merged into its contract; moving to the interface's next version |
| `thingInterface(host, Interface)` | the interface's owner: its history, for every host (`ThingKindsView`) |
| `thingHarness(self, Kind)`, `thingPage(self, Kind)` | registers a kind on the worker or the page without a part or a look |
| `thingHarness(self, Interface, part)` | one harness part over the held things of every kind implementing the interface (`InterfaceHeld`), one per plugin, all applied |
| `interfaceHeading(self, Interface, { title, Icon })`, `interfaceViews(self, Interface, views)` | the add dialog's group heading (the owner's only); views for every thing implementing the interface |
| `thingAs(self, Interface)`, `useThingAs(Interface, workspace, thing)` | holds a thing through the interface (server, page): the real object of its kind, at the newest version that implements exactly this copy, typed as the interface; `uninstalled`, `interface_version`, `interface_mismatch` otherwise |
| `MachineHosts` with `reachMachine`, `MachineEnvs` | the machine interface's registries keyed by kind: each kind's native host (server; Files' and Terminals' parts with ERNDL-1262, planned) and environment (worker) |
| `one: { name, input }`, `OneThing { kind }` | a kind's single thing (This device), made in Pi; found from server code |
| `env(location, ctx)` | a harness part's execution environment at a location (the machine part) |
| `session.location(conversation, ctx)` | where a conversation works |
| `useMachines(workspace)` | the machines a person is let in on there, of every machine kind, whole: rows `{ id, name, usable, agentsWork }` (`Machines { workspace }`), sorted on the page |
| `machineTick`, `machineAvailable`, `checkMachine` | the machine rule for server code: Use of a person, Work of an agent, the server always |
| `makeTick(Interface)`, `makeTick(Kind)` | Make for every kind implementing the interface (kinds installed later included), or for one kind |

Next: [10 · Logins and secrets](10-logins-and-secrets.md), where Anna signs in to OpenAI and the agent asks for a
login it lacks.
