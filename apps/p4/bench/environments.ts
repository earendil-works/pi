// The machines' numbers (ERNDL-1261; target §7, §14 "Machine picker"): a team below Pi where the person gets answers
// for 200 things (boards linked in the team) beside This device (in Pi) and 3 boxes (another machine kind's, in the
// team). Measured: `Machines { workspace }`'s first value as the person; one tick change (the Agents' Work on This
// device withheld, then given back) until an open picker shows it; the heap an open picker holds (100 of them, one per
// person, after full collections, per picker); the work a tick change costs (Chord's query runs, counted on a host with
// the recorder: none, the picker is a derive over the World's answers); and on the worker the machine part's `env` per
// call (the held machine found, its kind's entry asked) beside a direct `new NodeExecutionEnv`. Run from apps/p4 with
// Node 26, through heavy.sh bench: node --conditions=source --disable-warning=ExperimentalWarning bench/environments.ts

import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	Machines,
	MachineV1,
	type P4Principal,
	type PluginFacet,
	type Reference,
	type ThingId,
	ThisDevice,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ids, testPlugin } from "@earendil-works/p4/v1/testing";
import { type HarnessSession, type InterfaceHeld, NodeExecutionEnv } from "@earendil-works/p4/v1/worker";
import environmentsServer from "../plugins/environments/server.ts";
import { BOXES, TestBox } from "../plugins/environments/test/test-machine.ts";
import { ThingsStore } from "../plugins/things/contract.server.ts";
import type { Party, Source } from "../plugins/things/contract.ts";
import { NO_PARENT } from "../plugins/things/tables.ts";
import { Board } from "../plugins/things/test/kinds.ts";
import { type Recording, type World, world } from "../plugins/things/test/world.ts";
import { InterfaceHarnessParts } from "../plugins/things/thing-harness.ts";
import thingsWorker from "../plugins/things/worker.ts";
import { benchResults } from "./support/result.ts";

const results = benchResults("environments");
const ROUNDS = results.runs(20, 3);
const PICKERS = results.runs(100, 10);
const ENV_CALLS = results.runs(10_000, 1_000);
const BOARDS = 200;
const BY: Source = { kind: "plugin", plugin: ids.plugin("bench") };
const AGENTS: Party = { kind: "agents" };
const ENVIRONMENTS: PluginFacet<P4Principal> = { name: "@earendil-works/p4-environments", facet: environmentsServer };

// The pickers' heap is read after full collections, as `bench:compare` runs the bench without flags.
setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

/** The heap in bytes once settled: full collections, a turn of the event loop after each. */
async function heap(): Promise<number> {
	for (let i = 0; i < 6; i++) {
		gc();
		await new Promise((resolve) => setImmediate(resolve));
	}
	return process.memoryUsage().heapUsed;
}

/** A seeded world: Pi with This device, a team with the boards and boxes, and `persons` put into the team. */
type Seeded = {
	readonly w: World;
	readonly team: WorkspaceId;
	readonly device: ThingId;
	readonly persons: P4Principal[];
};

/** Seeds a world recording as `recording`, with `persons` people in the team. */
async function seeded(recording: Recording, persons: number): Promise<Seeded> {
	const w = await world(context, [ENVIRONMENTS, BOXES], { recording });
	const store = await w.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const team = await store.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: pi, name: "Team", input: {}, by: BY },
		context,
	);
	for (let i = 0; i < BOARDS; i++)
		await store.make({ kind: Board.name, workspace: team, name: `board ${i}`, input: {}, by: BY }, context);
	for (let i = 0; i < 3; i++)
		await store.make({ kind: TestBox.name, workspace: team, name: `box ${i}`, input: {}, by: BY }, context);
	const people: P4Principal[] = [];
	for (let i = 0; i < persons; i++) {
		const name = `person ${i}`;
		const id = await store.createPerson({ name, madeBy: BY }, context);
		await store.putParty({ workspace: team, party: { kind: "person", person: id }, source: BY }, context);
		people.push({ kind: "person", person: id, name });
	}
	const one = await w.host.get(OneThing, { kind: ThisDevice.name }, context);
	const device = await until(one.thing, (thing) => thing !== "", context);
	one.release();
	return { w, team, device, persons: people };
}

/** Withholds (`gives: false`) or clears the Agents' Work on This device in Pi. */
async function agentsWork(s: Seeded, gives: false | undefined): Promise<void> {
	const store = await s.w.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	await store.setTicks(
		{ source: BY, ticks: [{ workspace: pi, thing: s.device, party: AGENTS, tick: "work", gives }] },
		context,
	);
}

/** Runs `fn` with `principal` holding the team's `Machines`, watched. */
function picking<T>(
	s: Seeded,
	principal: P4Principal,
	fn: (picker: Reference<typeof Machines>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return s.w.host.root(async (ctx) => fn(await holdMachines(ctx, s.team), ctx), context, { principal });
}

/** `Machines { workspace }` held in `ctx`, its rows watched, once they have a value. */
async function holdMachines(ctx: Ctx<P4Principal>, workspace: WorkspaceId): Promise<Reference<typeof Machines>> {
	const picker = await ctx.get(Machines, { workspace });
	(await picker.machines.watch(ctx)).start(async () => {});
	await until(picker.machines, (rows) => rows.length > 0, ctx);
	return picker;
}

// The picker's first value and a tick change reaching it, on a host without the recorder.
const timed = await seeded("none", PICKERS);
const firsts: number[] = [];
const changes: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	const started = performance.now();
	await picking(timed, timed.persons[round % PICKERS]!, async (picker, ctx) => {
		firsts.push(performance.now() - started);
		const changed = performance.now();
		await agentsWork(timed, false);
		await until(
			picker.machines,
			(rows) => rows.some(({ machine, agentsWork }) => machine === timed.device && !agentsWork),
			ctx,
		);
		changes.push(performance.now() - changed);
		await agentsWork(timed, undefined);
		await until(
			picker.machines,
			(rows) => rows.some(({ machine, agentsWork }) => machine === timed.device && agentsWork),
			ctx,
		);
		picker.release();
	});
}
results.time("Machines: its first value, 200 things given beside 4 machines", firsts);
results.time("Machines: the Agents' Work withheld on a machine, until an open picker shows it", changes);

// The heap open pickers hold, per picker: each person holds one while all are open.
const before = await heap();
let closeAll!: () => void;
const closing = new Promise<void>((resolve) => {
	closeAll = resolve;
});
const opened: Promise<void>[] = [];
const done: Promise<void>[] = [];
for (const person of timed.persons) {
	let open!: () => void;
	opened.push(
		new Promise<void>((resolve) => {
			open = resolve;
		}),
	);
	done.push(
		picking(timed, person, async (picker) => {
			open();
			await closing;
			picker.release();
		}),
	);
}
await Promise.all(opened);
const held = ((await heap()) - before) / PICKERS;
closeAll();
await Promise.all(done);
// A heap reading per picker varies by tens of bytes: a quarter more is a regression.
results.perOperation("Machines: the heap one open picker holds", [held], {
	threshold: { kind: "relative", share: 0.25 },
});
await timed.w.close(context);

// The work a tick change costs an open picker, counted on a host with the recorder.
const counted = await seeded("recorded", 1);
const runs = await picking(counted, counted.persons[0]!, async (picker, ctx) => {
	const runsBefore = counted.w.count("chord.query.runs");
	await agentsWork(counted, false);
	await until(
		picker.machines,
		(rows) => rows.some(({ machine, agentsWork }) => machine === counted.device && !agentsWork),
		ctx,
	);
	picker.release();
	return counted.w.count("chord.query.runs") - runsBefore;
});
results.count("Machines: Chord's query runs for a tick change reaching an open picker", [runs]);
await counted.w.close(context);

// The machine part's `env` per call on a worker, beside a direct `new NodeExecutionEnv`.
const worker = await testPlugin(
	new URL("../plugins/environments/", import.meta.url).pathname,
	{ kind: "worker", session: ids.session("s1"), stubs: [{ name: "@earendil-works/p4-things", facet: thingsWorker }] },
	context,
);
const parts = await until(
	await worker.host.registry(InterfaceHarnessParts, context),
	(table) => table.has(MachineV1.name),
	context,
);
const machinePart = parts.get(MachineV1.name)![0]!.value.part;
// A held This device as the holding gives it: the part reads its thing, kind and grant, and its reference's state,
// grant and name at the call.
const held1 = {
	thing: "device",
	workspace: "s1",
	depth: 0,
	kind: ThisDevice.name,
	implements: MachineV1.name,
	ref: { name: { value: "This device" }, state: { value: { kind: "live" } }, granted: new Set(["work"]) },
	granted: new Set(["work"]),
} as unknown as InterfaceHeld;
const session: HarnessSession = {
	session: ids.session("s1"),
	workspace: ids.workspace("s1"),
	things: () => [],
	hold: () => {
		throw new Error("bench: no session-scoped object");
	},
	location: async () => undefined,
};
const env = machinePart([held1], session).env!;
const location = { machine: ids.thing("device"), folder: ids.folder("/tmp") };
const viaPart: number[] = [];
const direct: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	let started = performance.now();
	for (let i = 0; i < ENV_CALLS; i++) await env(location, context);
	viaPart.push((performance.now() - started) / ENV_CALLS);
	started = performance.now();
	for (let i = 0; i < ENV_CALLS; i++) new NodeExecutionEnv({ cwd: location.folder });
	direct.push((performance.now() - started) / ENV_CALLS);
}
results.time("the machine part's env, per call", viaPart);
results.time("a direct NodeExecutionEnv, per call", direct);
await worker.close(context);
await results.write();
