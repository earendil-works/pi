# 9 · Families: This device and an SSH host

## The use case

Every session so far ran its commands on **This device**, the machine p4's server runs on. Anna also has a build box at
home, `build-box`, that she reaches over SSH, and she wants it in Pi next to This device, so that it reaches both Family
(the session Weekly shop) and Coding (Deploy fix): Leo may use it for his sessions' files and terminals, the agents
may work there, and only Anna may change its address. The harness, Files, Terminals and the Who may table should treat
both the same way: "a machine". Only connecting differs: This device runs commands right here, build-box needs an SSH
connection. One part is still open: an agent's bash on build-box needs the ssh plugin's worker part, which isn't
designed yet (end of "The code"); until then build-box serves Files and Terminals.

## What you'll learn

- **Families:** a kind with many implementations, its **family members**: `defineThingFamily`, `familyMemberParts`,
  `Family.familyMember(...)`, its typed views per host (`familyMembers.server`, `.worker`, `.page`) over the things
  layer's shared registries, contributed with `familyMembers(self, view, parts)`, and a family's `one`
  thing (This device).
- **Config per family member:** `config` and `writeConfig` in `implement`, `setConfig` behind the machine's Edit tick;
  `familyMember: undefined` when a family member's plugin is gone.
- **The machine's ticks and `env`:** Use (people), Work (agents), Edit; the harness part's `env(location, ctx)` and
  `session.location`.
- **Pickers and Make:** the location picker on `useMachines` (the machine rule), `useFamilyMembers`, Make per family
  member with `makeTick(Kind, FamilyMember)`, and a family member's make step (`Make`, `MakeProps`).

## What Anna sees

*Pi's add dialog after Anna picks "Machine": the family members she may make, then SSH host's own make step.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs"><b>Pi</b></span><span class="who">Anna</span></div>
  <div class="sheet">
    <div class="h">Add · Machine</div>
    <div class="row on"><span class="badge k-machine">S</span> SSH host <span class="muted">· plugin ssh</span></div>
    <div class="h">SSH host</div>
    <div class="row">Name <span class="input">build-box</span></div>
    <div class="row">Host <span class="input">build-box.local</span> User <span class="input">anna</span> Port <span class="input">22</span></div>
    <div class="row"><span class="btn primary">Add</span> <span class="btn">Cancel</span></div>
    <div class="note">No "This device" row: its family member is <code>makers: "plugin"</code>, so no Make offers it.</div>
  </div>
</div>
```

*build-box's Who may table in Pi: people's ticks and the agents' tick sit in different columns.*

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

*The location picker on Leo's page in p3: the machines he may use there, both from Pi.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Coding › <b>p3</b></span><span class="who">Leo</span></div>
  <div class="body">
    <div class="h">Where it works</div>
    <div class="row on"><span class="badge k-machine">T</span> This device <span class="muted">· agents have Work</span></div>
    <div class="row"><span class="badge k-machine">S</span> build-box <span class="muted">· agents have Work</span></div>
    <div class="row">Folder <span class="input">~/p3-things</span></div>
  </div>
</div>
```

## The concept: one kind, many family members

**Problem.** A session needs "a machine", but machines differ. This device runs commands with Node, here. An SSH host
connects elsewhere, with code of its own. If each were its own kind, the harness, Files, Terminals and the Who may
table would need a case per kind, and Use ("may run my sessions here") would be declared twice with the risk of
meaning two things.

**Example.** The environments plugin declares one kind, the **family** `environments.machine`: its ticks Use, Work and
Edit, its default grants, its view and its harness part, once. It contributes the **family member**
`environments.this-device`, with a `connect` on the server and an `env` on the worker. The ssh plugin, written by
someone else, contributes `ssh.host` with a server `connect` and a page `Make` step; its worker `env` is still
undecided (end of "The code"). Nothing else of the family changes, and the Who may table of build-box looks exactly like
This device's.

**Rule.** Ticks, views, default grants and the harness part exist once, on the family; consumers see only the family.
Each family member brings a shared declaration (data: name, version, `makers`, `config` schema, make input) and one
part per host. Every thing stores its kind and its family member, so the family finds the right code for each thing.

*One family, two family members, three hosts: the family's code calls the family member's part on each host.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    ADD["AddThing<br/><small>offers family members</small>"]
    SPG["SshHost.page<br/><small>title, icon, Make</small>"]
  end
  subgraph WORKER["Worker · Deploy fix"]
    HP["machine harness part<br/><small>env(location, ctx)</small>"]
    TDW["ThisDevice.worker<br/><small>Node env in a folder</small>"]
  end
  subgraph SERVER["Server"]
    FAM["environments.machine<br/><small>ticks Use, Work, Edit</small>"]
    TDS["ThisDevice.server<br/><small>connect: here</small>"]
    SSS["SshHost.server<br/><small>connect: over SSH</small>"]
    TS[("things store<br/><small>kind, family member, config</small>")]
  end
  ADD -- "draws Make" --> SPG
  SPG -- "make(MachineKind, { familyMember, input })" --> FAM
  HP == "held.familyMemberPart" ==> TDW
  FAM -. "held list: machines with Work" .-> HP
  FAM == "familyMember.connect(thing, ctx)" ==> SSS
  FAM -- "connect" --> TDS
  FAM -- "config" --> TS
  class FAM,HP focus;
  class ADD,SPG,TDW,TDS,SSS plugin;
  class TS store;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

Four rules come with families:

- **The server decides what is installed.** A family member is installed when the server's registry has it. Pages and
  workers follow the server. On a duplicate name the first by plugin name wins and the second is reported. Without a
  page part a family member gets a generic look; without a worker part it gives the agent nothing.
- **Config belongs to the thing.** Each family member has its own config schema (This device: nothing; an SSH host: its
  address). The things layer stores a thing's config with it, under its family member's name and version. The family
  shows it under its people tick for it (a machine's Edit). No secret ever goes into config, state or input: SSH keys
  stay the server's, logins use the vault (p4's sealed store for secrets, [chapter 10](10-logins-and-secrets.md)).
- **A removed family member's things stay,** shown unavailable, with their rows and config. Nothing runs for them and
  no Make offers the family member. Reinstalling the plugin restores them.
- **A family member that needs ticks of its own is its own kind.** Family members differ in code and config, never in
  ticks.

**Make per family member.** "May add machines" is sometimes too coarse. `makeTick(MachineKind)`
(`@make:environments.machine`) covers every family member; `makeTick(MachineKind, SshHost)`
(`@make:environments.machine/ssh.host`) only SSH hosts. A family member's `makers` caps it below the family's: This
device is `makers: "plugin"`, so no Make ever offers it, and `ssh.host` is `makers: "people"`, so no agent adds an
SSH host whatever Make it holds. (Workspaces are a family too; their family members also say where they may be made,
with `madeIn`. That comes with the coding app in [chapter 12](12-an-app.md).)

**A family's `one` thing.** The machine family declares `one: { familyMember: "environments.this-device", name: "This
device", input: {} }`. The things layer makes that thing in Pi when the family registers, finds it again after a
rename, and makes it again if it is deleted. Server code finds it with `OneThing { kind }`.

## The code

The environments plugin gains a family; a new plugin, ssh, adds a family member. File by file.

### `environments/contract.ts`: the family and This device

The family lives in the plugin's `contract.ts`: data only, imported by every facet of the plugin; plugins that
contribute family members get it through `/v1`, where p4 promises every built-in kind. Next to it, one type per host
says what a family member supplies there.

```ts
// environments/contract.ts: the machine family. One kind for every machine, whatever connects it: its ticks, default
// grants and one thing (this device's machine) are declared here once; family members (this file's ThisDevice, other
// plugins' own) supply the code per host.

import type { ComponentType } from "react";
import {
  type Context,
  type Ctx,
  defineThingFamily,
  familyMemberParts,
  type Location,
  type MessageData,
  method,
  obj,
  oneOf,
  unknown,
} from "@earendil-works/p4/v1";
import type { MakeProps } from "@earendil-works/p4/v1/web";
import type { ExecutionEnv } from "@earendil-works/p4/v1/worker";
import type { MachineHost } from "./host.ts";
import { messages } from "./messages.ts";

/** Whether a machine can be used: `unavailable` while its family member's plugin is not installed. */
export const MachineStatus = oneOf("ready", "unavailable");

/** What a family member supplies on the server: the connected host of one of its machines. */
export type MachineServer = { connect(thing: string, ctx: Ctx): Promise<MachineHost> };

/** What a family member supplies on a session's worker: the execution environment at a location on its machine. */
export type MachineWorker = { env(thing: string, location: Location, ctx: Context): Promise<ExecutionEnv> };

/** What a family member supplies on the page: how it is named and shown, and its make step if it asks for input. */
export type MachinePage = { title: MessageData; Icon: ComponentType; Make?: ComponentType<MakeProps<unknown>> };

export const MachineKind = defineThingFamily("environments.machine", {
  version: 1,
  makers: "people",
  // status: for everyone let in; config: the family member's readable part, under Edit.
  state: { status: MachineStatus, config: unknown() },
  // Checked against the family member's config schema.
  methods: { setConfig: method(obj({ config: unknown() })) },
  ticks: {
    use: { label: messages.message("tickUse"), for: "people" },     // gives no member: may run my sessions and files here
    work: { label: messages.message("tickWork"), for: "agents" },   // gives no member: the agents run commands there
    edit: { label: messages.message("tickEdit"), for: "people", gives: ["config", "setConfig"] },
  },
  defaultGrants: { everyone: ["use"], agents: ["work"] },
  one: { familyMember: "environments.this-device", name: "This device", input: {} },
  familyMembers: familyMemberParts<{ server: MachineServer; worker: MachineWorker; page: MachinePage }>(),
});

/** This device: the machine the server runs on. Made only by its plugin (the family's one thing), with no config. */
export const ThisDevice = MachineKind.familyMember("environments.this-device", {
  version: 1,
  makers: "plugin",
  config: obj({}),
  input: obj({}),
});
```

What is new over `defineThing`:
- **`familyMembers: familyMemberParts<{ server; worker; page }>()`** gives the family a typed view per host,
  `MachineKind.familyMembers.server`, `.worker` and `.page`, each typed by that host's part, over the three registries the
  things plugin serves (`things.family-members.server`, `.worker`, `.page`), shared by every family (D46).
- **`MachineKind.familyMember(name, {...})`** is a family member's shared declaration. Its helpers `server(part)`,
  `worker(part)` and `page(part)` turn each host's part into that registry's entry; no part casts.
- **`config: unknown()` on the family.** Each family member brings its own schema; the family stores and shows it, and
  the family member's schema checks it when it is written.
- **Use (for people) and Work (for agents) give no member;** the family reads them with `granted.has`. Machines are
  the kind where people's tick and agents' tick differ in meaning: Leo with Use may start his sessions there; the
  agents with Work run commands there.

### `environments/server.ts`: the family's object and This device's `connect`

```ts
// environments/server.ts: the machine family's object for one caller, and This device's server part.

import { constant, defineFacet, familyMembers, Translations } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { MachineKind, ThisDevice } from "./contract.ts";
import { messages } from "./messages.ts";
import { localHost } from "./this-device.ts";

export default defineFacet((host, self) => {
  thingServer(host, MachineKind, {
    // `familyMember`: the thing's family member's server part, undefined while its plugin is not installed.
    // `config`: the stored config; `writeConfig` checks a new one against the family member's schema and stores it.
    implement: ({ familyMember, config, writeConfig }) => ({
      status: constant(familyMember === undefined ? "unavailable" : "ready"),
      config: () => config,                                   // Edit's: a builder
      setConfig: ({ config: next }, ctx) => writeConfig(next, ctx),
    }),
  });
  familyMembers(self, MachineKind.familyMembers.server, [
    ThisDevice.server({ connect: (_config, thing, ctx) => localHost(thing, ctx) }),
  ]);
  self.contribute(Translations, messages.translations);
});
```

- **`server(part)` gets the stored config as first argument.** The family calls `connect(thing, ctx)`; the helper reads
  the thing's config, typed by the family member's schema, and hands it on. This device's config is `{}`.
- **`localHost`** is the plugin's own code (Node here, Pi's data folder hidden), not p4 API. The `MachineHosts`
  registry, through which Files and Terminals reach a machine, is fed by the family members' `connect`.
- **`familyMembers(self, view, parts)` collects:** a facet may call it for several families and hosts; each shared
  registry gets one contribution of the facet, an array of every family member it brings (D243).

### `environments/worker.ts`: `env`, and where tools run

The family's harness part gives the session's agent its execution environment. Bash asks the harness for the
environment at the conversation's location (a **conversation** is one agent's thread of messages: a session has a
main one, and one per subagent); the part finds the held machine there, checks Work, and asks that
machine's family member.

```ts
// environments/worker.ts: the machine family's harness part. It gives the execution environment at a location on a
// machine the agent holds with Work (from that machine's family member), and a prompt section saying where tools run.
// This device's worker part: Node, in the folder.

import { defineFacet, familyMembers } from "@earendil-works/p4/v1";
import {
  type HarnessSession,
  type HeldThing,
  NodeExecutionEnv,
  type PromptSection,
  thingHarness,
} from "@earendil-works/p4/v1/worker";
import { MachineKind, ThisDevice } from "./contract.ts";

/** A machine the agent holds. */
type Machine = HeldThing<typeof MachineKind>;

export default defineFacet((_host, self) => {
  familyMembers(self, MachineKind.familyMembers.worker, [
    ThisDevice.worker({ env: async (_thing, location) => new NodeExecutionEnv({ cwd: location.folder }) }),
  ]);
  thingHarness(self, MachineKind, (things, session) => {
    if (things.length === 0) return {};
    const working = (machine: string) =>
      things.find((held) => held.thing === machine && held.granted.has("work") && held.ref.status.value === "ready");
    return {
      prompt: whereSection(session, working),
      env: async (location, ctx) => {
        const held = working(location.machine);
        if (held === undefined) return undefined;                        // no Work there: no environment
        return held.familyMemberPart?.env(held.thing, location, ctx);         // its family member's worker part (D38)
      },
    };
  });
});

/** The section that tells the agent where its tools run, read at each prompt. */
function whereSection(session: HarnessSession, working: (machine: string) => Machine | undefined): PromptSection {
  return {
    key: "machine",
    render: async ({ conversationId, env }, ctx) => {
      if (env === undefined) return "No machine is available here: commands cannot run.";
      const location = await session.location(conversationId, ctx);
      const held = location === undefined ? undefined : working(location.machine);
      return held === undefined ? undefined : `Tools run on ${held.ref.name.value}, in ${env.cwd}.`;
    },
  };
}
```

- **`env(location, ctx)`** answers the environment at a location, or `undefined` when this part gives none there.
  Only the machine family returns one.
- **`session.location(conversation, ctx)`** says where a conversation works: its own location once moved, else its
  owner's, else the session's. Moving a conversation goes through the session's agent thing, which
  [chapter 11](11-sessions.md) introduces together with the `location_move` tool.
- **Finding the family member:** a `HeldThing` carries `familyMember`, the name stored with the thing; each host's
  registry value is a map by that name.
- **Why Node only for This device.** The worker runs on the same device as the server. Running a remote machine's
  commands here would run them on the wrong machine.

### `environments/web.tsx`: the family's look, This device's title

```tsx
// environments/web.tsx: the machine family's page side: its title, icon and view once, This device's look, and the
// plugin's heading in the add dialog.

import { defineFacet, familyMembers, Translations } from "@earendil-works/p4/v1";
import { BuildIcon, ComputerIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { MachineKind, ThisDevice } from "./contract.ts";
import { MachineView } from "./machine-view.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  pluginTitle(self, { title: messages.message("plugin"), Icon: BuildIcon });
  thingPage(self, MachineKind, {
    title: messages.message("kind"),
    Icon: BuildIcon,
    views: [{ view: "environments.machine", title: messages.message("view"), area: "main", View: MachineView }],
  });
  familyMembers(self, MachineKind.familyMembers.page, [ThisDevice.page({ title: messages.message("thisDevice"), Icon: ComputerIcon })]);
  self.contribute(Translations, messages.translations);
});
```

The view is the family's: one machine view (status, Files, Terminals) for every machine, whichever family member.

### The ssh plugin: a second family member

The ssh plugin imports the family through `/v1`, where the machine family is promised. Its config is the address; it
connects with the server's own SSH keys, so it stores no secret.

```ts
// ssh/contract.ts: the SSH host, a family member of the machine family. People make one with its address; it connects
// with the server's own SSH keys, so no secret is stored.

import { int, MachineKind, obj, opt, str } from "@earendil-works/p4/v1";

/** An SSH host's address: the readable config, and what the make step asks for. */
export const SshAddress = obj({
  host: str({ min: 1, max: 253 }),
  user: str({ min: 1, max: 64 }),
  port: opt(int({ min: 1, max: 65_535 })),
});

export const SshHost = MachineKind.familyMember("ssh.host", {
  version: 1,
  makers: "people",
  config: SshAddress,
  input: obj({ config: SshAddress }),        // the things layer stores `config` as the first config
});
```

```ts
// ssh/server.ts: the SSH host's server part: connect with the stored address; refuse a host that can't be reached
// when someone makes one.

import { defineFacet, familyMembers, invalid, MachineKind, Translations } from "@earendil-works/p4/v1";
import { probe, sshHost } from "./connection.ts";
import { SshHost } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  familyMembers(self, MachineKind.familyMembers.server, [
    SshHost.server({
      connect: (config, _thing, ctx) => sshHost(config, ctx),
      // Before the commit that makes the machine: a throw makes nothing.
      making: async ({ input }, ctx) => {
        const reached = await probe(input.config, ctx);
        if (reached.kind === "failed") {
          throw invalid("args", `ssh: ${input.config.host} is not reachable: ${reached.error}`, {
            message: messages.message("unreachable"),
          });
        }
      },
    }),
  ]);
  self.contribute(Translations, messages.translations);
});
```

- **A family member's server part takes `thingServer`'s hooks too** (`making`, `made`, `deleted`, ...). The family's
  hook runs first, then the family member's.
- **`probe` and `sshHost`** (`ssh/connection.ts`) are the plugin's SSH transport, not p4 API.

```tsx
// ssh/web.tsx: the SSH host's page part: its look and its make step, a form for the address.

import { useState } from "react";
import { defineFacet, familyMembers, MachineKind, type Static, Translations } from "@earendil-works/p4/v1";
import { CloudIcon, type MakeProps, useMessages } from "@earendil-works/p4/v1/web";
import { SshAddress, SshHost } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  familyMembers(self, MachineKind.familyMembers.page, [SshHost.page({ title: messages.message("sshHost"), Icon: CloudIcon, Make: SshMake })]);
  self.contribute(Translations, messages.translations);
});

/** The make step: host, user and an optional port; the server checks the input against `SshAddress`. */
function SshMake({ onReady }: MakeProps<{ config: Static<typeof SshAddress> }>) {
  const { t } = useMessages(messages);
  const [host, setHost] = useState("");
  const [user, setUser] = useState("");
  const [port, setPort] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onReady({ config: port === "" ? { host, user } : { host, user, port: Number(port) } });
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

`AddThing` (chapter 4) needs nothing new: limited to the machine family, it lists the family members `makes` offers
(`useFamilyMembers(MachineKind)` filtered with `mayMake`), then draws the chosen one's `Make`. The name comes from
the add dialog, beside the input.

**Not designed yet: the SSH host's worker part.** A worker part gets no config (an agent holding a machine with Work
only isn't granted it), so a remote machine's environment on the worker has to reach the server's SSH connection some
other way. That is designed with the ssh plugin
([ERNDL-731 pi-env and devices](https://linear.app/earendil/issue/ERNDL-731)). Until then build-box serves Files and
Terminals through `connect`, and an agent's bash runs only where a family member answers `env`.

### The location picker: the machine rule on the page

A new session and a project ask where they work: a machine and a folder on it. The picker lists the machines the
person may use there with `useMachines(workspace)`: rows `{ machine, name, usable, agentsWork }`. Machines the person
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
  const machines = useMachines(workspace);                       // undefined while loading or denied
  const [editing, setEditing] = useState<Editing | undefined>(undefined);
  // A value changed from outside (defaults loaded, a move reported) drops the local edit: the picker shows `value` now.
  if (editing !== undefined && !sameLocation(editing.handed, value)) setEditing(undefined);
  if (machines === undefined) return null;
  const shown = editing ?? { machine: value?.machine ?? machines.find((row) => row.usable)?.machine ?? "", folder: value?.folder ?? "" };
  const hand = (machine: string, folder: string) => {
    const next = machine === "" || folder.trim() === "" ? null : { machine, folder: folder.trim() };
    setEditing({ machine, folder, handed: next });
    onChange(next);
  };
  return (
    <fieldset>
      <select value={shown.machine} onChange={(event) => hand(event.target.value, shown.folder)}>
        {machines.map((row) => (
          <option key={row.machine} value={row.machine} disabled={!row.usable}>
            {row.name} {row.usable ? (row.agentsWork ? t("agentsWorkHere") : "") : t("notUsable")}
          </option>
        ))}
      </select>
      <input value={shown.folder} placeholder="~/project" onChange={(event) => hand(shown.machine, event.target.value)} />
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
- The coding plugin's `messages.ts` gains `agentsWorkHere` and `notUsable`. The new-session form
  ([chapter 11](11-sessions.md)) and the project's make step ([chapter 12](12-an-app.md)) use the picker.

## What happens when Anna adds build-box

*Making an SSH host: the page picks the family member and its Make step hands over the input; the server checks
Make for that exact pair before anything is written.*

```mermaid
sequenceDiagram
  participant P as Anna's page
  participant W as Server: Workspace (Pi)
  participant H as Server: ssh.host part
  participant S as Server: things store
  P->>P: AddThing → Machine → SSH host, draws SshMake
  P->>W: make(MachineKind, { familyMember: SshHost, name: "build-box", input })
  W->>W: Make for SSH hosts? input fits SshAddress?
  W->>H: making({ input })
  H-->>W: reachable
  rect rgb(255,244,229)
  W->>S: commit: thing, link, config, Everyone's Use, Agents' Work, Anna's maker rows
  end
  S-->>P: { thing: build-box }
```

1. Anna opens Add in Pi and picks Machine. `AddThing` lists the machine family members `makes` offers her: SSH host.
   This device is `makers: "plugin"`, so it isn't offered.
2. She types `build-box.local` and `anna`. `SshMake` hands `{ config: { host, user } }` to `onReady`.
3. The page calls `Workspace.makeThing({ kind: "environments.machine", familyMember: "ssh.host", name: "build-box", input })`.
   The server checks Make for that pair and the input against `SshAddress`, then runs the family's `making` (none)
   and `SshHost`'s, which probes the host.
4. One commit makes the thing (kind `environments.machine`, family member `ssh.host`) with its config, links it in
   Pi, writes the family's default grants (Everyone's Use, the Agents' Work) and Anna's maker rows (Use, Edit).
5. Leo's location picker in p3 (below Coding, below Pi) now lists build-box as usable, with "agents have Work". Gran sees
   build-box too, but its view has no address form: Edit isn't hers, so `config` and `setConfig` are absent from her
   reference.
6. Deploy fix's worker and Weekly shop's (a session in Family) each get a new held list with build-box (granted `work`).
   The machine part is called again. For a conversation on build-box, `env` finds no worker part for `ssh.host` and
   answers `undefined`, so bash can't run there yet (ERNDL-731); Files and Terminals reach build-box through `connect`
   on the server.

**And when the owner uninstalls the ssh plugin:** the server's registry no longer has `ssh.host`. build-box stays, with
its rows and config. Its `implement` gets `familyMember: undefined`, so `status` reads `unavailable`; the harness part's
`working` skips it, so no environment and no "Tools run on build-box" line. Lists show it with `available: false`.
Reinstalling the plugin brings it back as it was.

## Recap

| API | What it does |
|---|---|
| `defineThingFamily(name, {...})` | declares a family: a kind whose family members come from plugins ([reference](16-reference.md)) |
| `familyMemberParts<{ server; worker; page }>()` | a typed view per host over the shared registries, typed by that host's part |
| `Family.familyMember(name, { version, makers, config, input })` | a family member's shared declaration, with `server()`, `worker()`, `page()` helpers |
| `familyMembers(self, Family.familyMembers.server / .worker / .page, [...])` | contributes a facet's family members: the views are typed views over the shared registries `things.family-members.<host>`; server code reads a family's members through `familyMembersOf`, a worker part reaches its own member as `HeldThing.familyMemberPart` |
| `implement`'s `familyMember`, `config`, `writeConfig` | a thing's family member part (`undefined` when uninstalled), its stored config, the checked write |
| `one: { familyMember, name, input }`, `OneThing { kind }` | the family's single thing (This device), made in Pi; found from server code |
| `env(location, ctx)` | a harness part's execution environment at a location (the machine family) |
| `session.location(conversation, ctx)` | where a conversation works |
| `useMachines(workspace)` | the machines a person may use there: `{ machine, name, usable, agentsWork }` |
| `useFamilyMembers(Kind)`, `familyMembersOf(self, Kind)` | the installed family members: `{ familyMember, title, Icon, installed }` |
| `makeTick(Kind, FamilyMember)` | Make for one family member (`@make:<kind>/<familyMember>`) |

Next: [10 · Logins and secrets](10-logins-and-secrets.md), where Anna signs in to OpenAI and the agent asks for a
login it lacks.
