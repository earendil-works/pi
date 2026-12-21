// The machines' numbers (target §7, §14 "Machine picker"): a team below Pi where the person gets answers for 200 things
// (boards linked in the team) beside This device (in Pi) and 3 boxes (another machine kind's, in the team). Measured:
// `Machines { workspace }`'s first value as the person; one role change (the person's Editor row in the team lowered to
// Viewer, below This device's Use, then raised back) until an open picker shows it; the heap an open picker holds (100
// of them, one per person, after full collections, per picker); the work a role change costs (Chord's query runs,
// counted on a host with the recorder: none, the picker is a derive over the World's answers); and on the worker the
// machine part's `env` per call (the held machine found, its kind's entry asked) beside a direct `new
// NodeExecutionEnv`. The keeper of machine connections: a reach of This device on its kept connection, and the heap one
// kept connection holds (boxes on a stand-in connector, each reached once through `reachMachine`: the keeper's entry,
// the stand-in's host and what the reach leaves). This device through pi-env's daemon (`PI_ROAM_LOCAL_PI_ENV=1`): its
// cold start to `hello`, the heap a started connection holds, a command's round trip and a 1 MiB read on Node and
// through the daemon, and a walk of apps/roam (`node_modules` skipped, `.gitignore` not read): `listFiles` through the
// daemon beside a walk on Node with `openDirReader`. It needs this machine's daemon: `npm run build:daemon` in
// packages/env, or `PI_ROAM_PI_ENV_DAEMONS`. Run from apps/roam with Node 26, on an otherwise idle machine:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/environments.ts

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type PluginFacet,
	type Reference,
	type Source,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, Machines, MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	Connection,
	LocalExecutionEnv,
	makeThing,
	OneThing,
	piEnvDaemons,
	RemoteExecutionEnv,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { ids, testPlugin } from "@earendil-works/pi-roam/v1/testing";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import {
	InterfaceHarnessParts,
	type InterfaceHeld,
	type SessionObjects,
} from "@earendil-works/pi-roam/v1/worker/harness";
import environmentsServer from "../plugins/environments/server.ts";
import thingsWorker from "../plugins/harness/thing-parts.ts";
import { ThingsStore } from "../src/things/contract.server.ts";
import { NO_PARENT } from "../src/things/tables.ts";
import { BOXES, BoxConnects, connectedBoxes, TestBox } from "../test/test-machine.ts";
import { Board, TestArea } from "../test/things/kinds.ts";
import { type Recording, type World, world } from "../test/things/world.ts";
import { benchResults } from "./support/result.ts";

const results = benchResults("environments");
const ROUNDS = results.runs(20, 3);
const PICKERS = results.runs(100, 10);
const ENV_CALLS = results.runs(10_000, 1_000);
const REACHES = results.runs(10_000, 1_000);
const CONNECTIONS = results.runs(20, 4);
const KEPT = results.runs(1_000, 100);
/** The entries a walk reads per `next`. */
const WALK_PAGE = 256;
const BOARDS = 200;
const BY: Source = { kind: "plugin", plugin: ids.plugin("bench") };
const ENVIRONMENTS: PluginFacet<PiRoamPrincipal> = { name: "pi.environments", facet: environmentsServer };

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
	readonly persons: PiRoamPrincipal[];
};

/** Seeds a world recording as `recording`, with `persons` people in the team. */
async function seeded(recording: Recording, persons: number): Promise<Seeded> {
	const w = await world(context, [ENVIRONMENTS, BOXES], { recording });
	const store = await w.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const team = await store.makeWorkspace(
		{ kind: TestArea.name, workspace: pi, name: "Team", input: {}, by: BY },
		context,
	);
	for (let i = 0; i < BOARDS; i++)
		await store.make({ kind: Board.name, workspace: team, name: `board ${i}`, input: {}, by: BY }, context);
	for (let i = 0; i < 3; i++)
		await store.make({ kind: TestBox.name, workspace: team, name: `box ${i}`, input: {}, by: BY }, context);
	const people: PiRoamPrincipal[] = [];
	for (let i = 0; i < persons; i++) {
		const name = `person ${i}`;
		const id = await store.createPerson({ name, madeBy: BY }, context);
		await store.setRole(
			{ workspace: team, party: { kind: "person", person: id }, role: "editor", source: BY, by: BY },
			context,
		);
		people.push({ kind: "person", person: id, name });
	}
	const one = await w.host.get(OneThing, { kind: ThisDevice.name }, context);
	const device = await until(one.thing, (thing) => thing !== "", context);
	one.release();
	return { w, team, device, persons: people };
}

/** Sets `person`'s role in the team: Viewer is below This device's Use (it comes down from Pi), Editor reaches it. */
async function roleOf(s: Seeded, person: PiRoamPrincipal, role: "viewer" | "editor"): Promise<void> {
	if (person.kind !== "person") throw new Error("a person's role");
	const store = await s.w.host.get(ThingsStore, {}, context);
	await store.setRole(
		{ workspace: s.team, party: { kind: "person", person: person.person }, role, source: BY, by: BY },
		context,
	);
}

/** Runs `fn` with `principal` holding the team's `Machines`, watched. */
function picking<T>(
	s: Seeded,
	principal: PiRoamPrincipal,
	fn: (picker: Reference<typeof Machines>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return s.w.host.root(async (ctx) => fn(await holdMachines(ctx, s.team), ctx), context, { principal });
}

/** `Machines { workspace }` held in `ctx`, its rows watched, once they have a value. */
async function holdMachines(ctx: Ctx<PiRoamPrincipal>, workspace: WorkspaceId): Promise<Reference<typeof Machines>> {
	const picker = await ctx.get(Machines, { workspace });
	(await picker.machines.watch(ctx)).start(async () => {});
	await until(picker.machines, ({ rows }) => rows.length > 0, ctx);
	return picker;
}

// The picker's first value and a tick change reaching it, on a host without the recorder.
const timed = await seeded("none", PICKERS);
const firsts: number[] = [];
const changes: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	const started = performance.now();
	const person = timed.persons[round % PICKERS]!;
	await picking(timed, person, async (picker, ctx) => {
		firsts.push(performance.now() - started);
		const changed = performance.now();
		await roleOf(timed, person, "viewer");
		await until(
			picker.machines,
			({ rows }) => rows.some(({ machine, access }) => machine === timed.device && access !== "use"),
			ctx,
		);
		changes.push(performance.now() - changed);
		await roleOf(timed, person, "editor");
		await until(
			picker.machines,
			({ rows }) => rows.some(({ machine, access }) => machine === timed.device && access === "use"),
			ctx,
		);
		picker.release();
	});
}
results.time("Machines: its first value, 200 things given beside 4 machines", firsts);
results.time("Machines: a person's role lowered below a machine's Use, until their open picker shows it", changes);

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

// The work a role change costs an open picker, counted on a host with the recorder.
const counted = await seeded("recorded", 1);
const runs = await picking(counted, counted.persons[0]!, async (picker, ctx) => {
	const runsBefore = counted.w.count("chord.query.runs");
	await roleOf(counted, counted.persons[0]!, "viewer");
	await until(
		picker.machines,
		({ rows }) => rows.some(({ machine, access }) => machine === counted.device && access !== "use"),
		ctx,
	);
	picker.release();
	return counted.w.count("chord.query.runs") - runsBefore;
});
results.count("Machines: Chord's query runs for a role change reaching an open picker", [runs]);
await counted.w.close(context);

// The machine part's `env` per call on a worker, beside a direct `new NodeExecutionEnv`.
const worker = await testPlugin(
	new URL("../plugins/environments/", import.meta.url).pathname,
	{ kind: "worker", session: ids.session("s1"), stubs: [{ name: "pi.things", facet: thingsWorker }] },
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
// The machine part reads no object of the session: its environments come from its things.
const objects = {} as SessionObjects;
const env = machinePart([held1], objects).env!;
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

// The keeper: a reach of This device on its kept connection (`reachMachine`: the server's answer, then the keeper's
// map), on a host without the recorder.
const kept = await seeded("none", 0);
const things = await kept.w.host.get(Things, {}, context);
const pi = await things.pi({}, context);
const keep = (await kept.w.host.registry(MachineConnections, context)).value;
await reachMachine(things, keep, pi, kept.device, context);
const reaches: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	const started = performance.now();
	for (let i = 0; i < REACHES; i++) await reachMachine(things, keep, pi, kept.device, context);
	reaches.push((performance.now() - started) / REACHES);
}
results.time("a reach of This device on its kept connection, per call", reaches);
await kept.w.close(context);

// The heap one kept connection holds in the keeper: boxes in Pi on the stand-in connector (a host of two small objects),
// each reached once, against the heap before.
const boxed = await world(context, [ENVIRONMENTS, connectedBoxes(new BoxConnects())]);
const boxThings = await boxed.host.get(Things, {}, context);
const boxPi = await boxThings.pi({}, context);
const boxKeep = (await boxed.host.registry(MachineConnections, context)).value;
const keptBoxes: MachineId[] = [];
for (let i = 0; i < KEPT; i++) {
	const made = await makeThing(boxThings, TestBox, { workspace: boxPi, name: `box ${i}`, input: {}, by: BY }, context);
	keptBoxes.push(ids.thing(made.thing, MachineV1));
}
const keptBefore = await heap();
for (const machine of keptBoxes) await reachMachine(boxThings, boxKeep, boxPi, machine, context);
results.perOperation("the keeper: the heap one kept connection holds", [((await heap()) - keptBefore) / KEPT]);
await boxed.close(context);

// This device through pi-env's daemon (`PI_ROAM_LOCAL_PI_ENV=1`), against Node: the daemon's cold start to its `hello`
// (what a connect under the flag waits for), the heap a started connection holds on the server, and the agent's tools'
// and Files' common operations either way.
const daemon = piEnvDaemons().local;
if (daemon === undefined)
	throw new Error("bench: no pi-env daemon: set PI_ROAM_PI_ENV_DAEMONS, or run npm run build:daemon");
const colds: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	const connection = new Connection({ command: [daemon] });
	const started = performance.now();
	await connection.info();
	colds.push(performance.now() - started);
	connection.close();
}
results.time("This device's daemon: a cold start to its hello", colds);
const connectionsBefore = await heap();
const connections = Array.from({ length: CONNECTIONS }, () => new Connection({ command: [daemon] }));
await Promise.all(connections.map((connection) => connection.info()));
results.perOperation("This device's daemon: the heap one started connection holds", [
	((await heap()) - connectionsBefore) / CONNECTIONS,
]);
for (const connection of connections) connection.close();
const folder = await mkdtemp(join(tmpdir(), "pi-roam-bench-environments-"));
await writeFile(join(folder, "one-mib"), Buffer.alloc(1024 * 1024, 7));
const connection = new Connection({ command: [daemon] });
const node = new NodeExecutionEnv({ cwd: folder });
const remote = new RemoteExecutionEnv({ connection, id: "node:local", cwd: folder });
const listingEnv = new LocalExecutionEnv({ cwd: folder, connection });
await remote.exec("true", {}, context);
for (const [name, env] of [
	["Node", node],
	["the daemon", remote],
] as const) {
	const commands: number[] = [];
	const reads: number[] = [];
	for (let round = 0; round < ROUNDS; round++) {
		let started = performance.now();
		const ran = await env.exec("true", {}, context);
		if (!ran.ok) throw ran.error;
		commands.push(performance.now() - started);
		started = performance.now();
		const read = await env.readBinaryFile("one-mib", context);
		if (!read.ok) throw read.error;
		reads.push(performance.now() - started);
	}
	results.time(`This device on ${name}: a command's round trip (bash's true)`, commands);
	results.time(`This device on ${name}: a 1 MiB file read`, reads);
}
// A walk of apps/roam both ways, over the same entries: `node_modules` skipped, `.gitignore` not read.
const tree = fileURLToPath(new URL("../", import.meta.url));
const lists: number[] = [];
const walks: number[] = [];
let listed = 0;
let walked = 0;
for (let round = 0; round < ROUNDS; round++) {
	let started = performance.now();
	const listing = await listingEnv.listFiles(tree, { exclude: ["node_modules"], gitignore: false }, context);
	if (!listing.ok) throw listing.error;
	lists.push(performance.now() - started);
	listed = listing.value.entries.length;
	started = performance.now();
	walked = await walk(node, tree);
	walks.push(performance.now() - started);
}
results.time("This device's walk of apps/roam: listFiles through the daemon", lists);
results.time("This device's walk of apps/roam: openDirReader on Node", walks);
console.log(`apps/roam's walk: ${listed} entries listed, ${walked} walked`);
connection.close();
await rm(folder, { recursive: true, force: true });
await results.write();

/**
 * The entries below `directory` on `env`, walked with `openDirReader` as a client without `listFiles` would:
 * `node_modules` and `.git` skipped, links not followed.
 */
async function walk(env: NodeExecutionEnv, directory: string): Promise<number> {
	const opened = await env.openDirReader(directory, context);
	if (!opened.ok) throw opened.error;
	const reader = opened.value;
	let count = 0;
	const below: string[] = [];
	try {
		for (;;) {
			const page = await reader.next(WALK_PAGE, context);
			if (!page.ok) throw page.error;
			for (const entry of page.value.entries) {
				if (entry.name === "node_modules" || entry.name === ".git") continue;
				count++;
				if (entry.kind === "directory") below.push(entry.path);
			}
			if (page.value.done) break;
		}
	} finally {
		await reader.close(context);
	}
	for (const path of below) count += await walk(env, path);
	return count;
}
