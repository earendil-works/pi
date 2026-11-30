// The things layer's numbers (ERNDL-1244, performance.md "A kind's numbers" and the access index) at main's scenario
// S2: Pi > Org > 5 teams > 20 projects > 2,000 sessions; 30 things in Pi, 3 per team, 2 per project, 3 per session; 50
// persons, 10 groups, two put into each team; each session's agent put into it. 100 sessions' agents hold every board
// their session gives them, 30 persons 15 each, every hold over an in-memory link from a client host of its own, as a
// worker's and a page's do. Sides, each in a process of its own, alternated over 3 rounds:
// - `p4`: p4's things layer (`admitThing` over `Gives` and the index);
// - `p4-baseline`: the same holds of a bare kind (the board's members and ticks under another name) admitted by a
//   derive over one shared local per thing, granted Read as every p4 holder of the seed is (each side asserts every
//   hold's grant): Chord's own cost of an admitted hold with the same granted members, no access model; what "over
//   Chord's own" is measured against;
// - `p3`: main's things plugin (`things-p3-side.ts`), driven, not edited.
// Heap and times run with no-op telemetry (the in-memory recorder keeps a record per add, a false leak); counted
// work (reads, the write's wait, commit and adopt) runs once more per side with the recorder, apart. After the seed the
// things plugin is reloaded, so the holds start cold. Measured: the heap per held thing; the holds' start and the
// index's reads for them; one worker's holds starting (its first question cold); a change at the root reaching the last
// of its agent holders, and one at a leaf; a plain workspace made by server code; a removal's first commit; a source's
// cleanup with 50 persons it made; on p4 also a rename reaching 1,000 holders (reads and time), a link elsewhere
// (the linked workspace read again, its join bringing the new `linkCount`: no keyed read, only that workspace's views
// asked), and the facts map's memory per thing; the picker of a person in Pi and the owner's, a leaf commit while that
// person holds 15 groups (their views asked by it), and a leaf commit asking 30 group views that all look at it; and on
// p4 the families' (ERNDL-1245): the heap per holder of a family's thing (1,000 session agents holding a remote device)
// beside the same holds of a plain kind with the family's members and ticks (`bench.device-twin`), and a family member
// uninstalled and reinstalled with 100 holders of one of its things and 100 of another member's: the time to the last
// holder, the re-admissions (100 and none each way), and the heap over 100 such rounds (after 100 to warm up) beside
// 100 pairs of plain reloads of the member's plugin (installed throughout).
// Run from apps/p4 with Node 26, through heavy.sh bench:
//   node --expose-gc --conditions=source --disable-warning=ExperimentalWarning bench/things.ts

import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	allow,
	type Contract,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	defineThing,
	type Host,
	local,
	memoryLinkPair,
	method,
	obj,
	oneOf,
	openStore,
	type P4Principal,
	type ParamsOf,
	type Reference,
	Server,
	sqliteBackend,
	str,
	unknown,
	until,
} from "@earendil-works/p4/v1";
import { InMemoryTelemetryContext, NOOP_TELEMETRY_CONTEXT, type TelemetryContext } from "@earendil-works/pi-telemetry";
import { Gives, ThingsStore, type TickInput } from "../plugins/things/contract.server.ts";
import type { Caller, CleanupSource, ManagedBy, Party, Source } from "../plugins/things/contract.ts";
import { FactsMap } from "../plugins/things/facts.ts";
import { Group } from "../plugins/things/group.ts";
import thingsServer from "../plugins/things/server.ts";
import { DEVICE_BUILDS, DEVICES, Device, NO_REMOTE, REMOTE } from "../plugins/things/test/devices.ts";
import { BOARD, BOARD_PLUGIN, Board } from "../plugins/things/test/kinds.ts";
import { RUNTIME, signOutsStub } from "../plugins/things/test/world.ts";
import { thingServer } from "../plugins/things/thing-server.ts";
import { summary } from "./support/result.ts";
import { p3Side } from "./things-p3-side.ts";

/** A tick's label in the bench. */
const LABEL = { namespace: "bench", key: "tick", params: [] };

/** What the bench drives on a side: its host, its board, and its store's writes. */
export type BenchSide = {
	readonly name: string;
	readonly host: Host<P4Principal>;
	readonly contract: Contract;
	readonly boardPlugin: string;
	readonly pi: string;
	space(name: string, parent: string, by: Source): Promise<string>;
	board(workspace: string, by: Source): Promise<string>;
	person(name: string, madeBy: Source): Promise<string>;
	group(name: string, managedBy: ManagedBy, outside: boolean): Promise<string>;
	addToGroup(group: string, person: string, source: Source): Promise<unknown>;
	putParty(workspace: string, party: Party, source: Source): Promise<unknown>;
	setTicks(source: Source, grants: TickInput[]): Promise<unknown>;
	removeWorkspace(workspace: string): Promise<unknown>;
	deleteEverythingFrom(source: CleanupSource): Promise<unknown>;
	parentOf(workspace: string): Promise<string>;
	/** The boards `workspace` gives `caller` (a caller key) now. */
	boards(workspace: string, caller: string): Promise<string[]>;
	/** The machine owner's person. */
	owner(): Promise<string>;
	/** How many parties the picker offers person `person` in `workspace`. */
	picker(workspace: string, person: string): Promise<number>;
	/** The side's `Group` contract (params `{ group }`). */
	readonly groupContract: Contract;
	reloadThings(): Promise<void>;
	/** p4 only: a rename, and a link. */
	rename: ((thing: string, name: string) => Promise<unknown>) | undefined;
	/** A link by server code, or by `caller` (then linking's check runs). */
	link: ((workspace: string, thing: string, caller?: Caller) => Promise<unknown>) | undefined;
	/**
	 * p4 only: the device family's plugins and its plain twin loaded, after the seed's measures: the remote device
	 * `installed`, `uninstalled`, or `renewed` (its plugin reloaded, installed as before).
	 */
	devices: ((remote: "installed" | "uninstalled" | "renewed") => Promise<void>) | undefined;
	close(): Promise<void>;
};

const SIDES = ["p4", "p4-baseline", "p3"] as const;
type SideName = (typeof SIDES)[number];

const BY: Source = { kind: "plugin", plugin: "bench" };

/** Runs the sides alternated (heap and times), then once each recorded (counted work); prints medians. */
function drive(): void {
	const run = (side: SideName, telemetry: "none" | "recorded") => {
		const child = spawnSync(
			process.execPath,
			[...process.execArgv, import.meta.filename, "--side", side, "--telemetry", telemetry],
			{ encoding: "utf8", timeout: 900_000 },
		);
		if (child.status !== 0) throw new Error(`${side}: ${child.stderr}`);
		return JSON.parse(child.stdout.trim().split("\n").at(-1)!) as Record<string, number>;
	};
	const runs = new Map<SideName, Record<string, number>[]>();
	for (let round = 0; round < 3; round++) {
		for (const side of SIDES) runs.set(side, [...(runs.get(side) ?? []), run(side, "none")]);
	}
	const counted = { p4: run("p4", "recorded"), p3: run("p3", "recorded") };
	const of = (side: SideName, key: string) => {
		const values = runs
			.get(side)!
			.map((each) => each[key])
			.filter((value) => value !== undefined);
		return values.length === 0 ? undefined : summary(values as number[]).median;
	};
	const show = (value: number | undefined) => (value === undefined ? "-" : value.toFixed(2));
	console.log(
		`Node ${process.versions.node}; medians of 3 runs (no-op telemetry); counted work from one recorded run`,
	);
	console.log(`${"".padEnd(44)}${"p4".padStart(12)}${"p3".padStart(12)}`);
	const keys = new Set([...Object.keys(runs.get("p4")![0]!), ...Object.keys(runs.get("p3")![0]!)]);
	for (const key of keys)
		console.log(`${key.padEnd(44)}${show(of("p4", key)).padStart(12)}${show(of("p3", key)).padStart(12)}`);
	console.log(
		`${"perHold over Chord's own (p4 - baseline)".padEnd(44)}${show(of("p4", "perHoldKiB")! - of("p4-baseline", "perHoldKiB")!).padStart(12)}`,
	);
	// Each run's numbers too: a median of three hides which runs made it.
	for (const side of SIDES) console.log(`runs ${side}: ${JSON.stringify(runs.get(side))}`);
	console.log("counted (recorded run):");
	for (const key of new Set([...Object.keys(counted.p4), ...Object.keys(counted.p3)])) {
		if (!/Reads|Rows|Wait|Commit|Adopt|Asked/.test(key)) continue;
		console.log(`${key.padEnd(44)}${show(counted.p4[key]).padStart(12)}${show(counted.p3[key]).padStart(12)}`);
	}
}

/** The baseline's bare kind: the board's members and ticks under another name (the same reference to hold). */
const Bare = defineThing("bench.bare", {
	version: 1,
	state: { title: str(), notes: obj({ text: str() }) },
	methods: {
		doRead: method(undefined, str()),
		doWrite: method(),
		doDraw: method(),
		doModerate: method(),
		doBash: method(),
		doLook: method(),
	},
	ticks: {
		read: { label: LABEL, gives: ["doRead"] },
		write: { label: LABEL, gives: ["doWrite"] },
		draw: { label: LABEL, gives: ["doDraw"] },
		moderate: { label: LABEL, gives: ["doModerate", "notes"] },
		bash: { label: LABEL, gives: ["doBash"] },
		look: { label: LABEL, gives: ["doLook"] },
	},
});

/** The baseline's shared object per thing. */
const Shared = local("bench.shared", { version: 1, params: { thing: str() }, members: { title: str() } });

/**
 * The baseline's admission: Read, what every p4 holder of the seed gets (the board's default ticks; each side asserts
 * it before measuring), so both sides hold the same granted members.
 */
const READ = allow({ granted: ["read"], caller: { kind: "server" }, name: "" });

/** What every hold of the seed is granted, on each side: Read and the member it gives (compared like with like). */
const GRANTED = ["doRead", "read"];

const bareFacet = defineFacet((host) => {
	host.serve(Shared, ({ thing }) => ({ title: constant(thing) }));
	host.serve(
		Bare.contract,
		({ thing }) => ({
			title: constant(thing),
			notes: () => constant({ text: "" }),
			name: constant(""),
			doRead: async () => "",
			doWrite: async () => null,
			doDraw: async () => null,
			doModerate: async () => null,
			doBash: async () => null,
			doLook: async () => null,
		}),
		{ admit: ({ thing }, _principal, self) => self.derive([self.get(Shared, { thing }).title], () => READ) },
	);
});

/**
 * The device family's ticks and members as a plain kind: the family holder's like-for-like control (the same granted
 * members, built the same way; no family member, no config).
 */
const DeviceTwin = defineThing("bench.device-twin", {
	version: 1,
	makers: "people",
	state: { status: oneOf("ready", "unavailable"), config: unknown() },
	methods: { setConfig: method(obj({ config: unknown() })), doUse: method(undefined, str()) },
	ticks: {
		use: { label: LABEL, for: "people", gives: ["doUse"] },
		work: { label: LABEL, for: "agents" },
		edit: { label: LABEL, for: "people", gives: ["config", "setConfig"] },
	},
	defaultTicks: { everyone: ["use"], agents: ["work"] },
});

/** The twin's plugin: `implement` as the device family's (`serveDevices`), without a member. */
const TWIN = {
	name: "bench-twin",
	facet: defineFacet((host) =>
		thingServer(host, DeviceTwin, {
			implement: (args) => ({
				status: constant("ready"),
				config: () => args.config,
				setConfig: ({ config }, ctx) => args.writeConfig(config, ctx),
				doUse: async () => args.thing,
			}),
		}),
	),
};

/** p4's things layer with its test board (and the baseline's bare kind) on a host of its own. */
async function p4Side(telemetry: TelemetryContext): Promise<BenchSide> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		store,
		telemetry,
		readyTimeout: 60_000,
		onError: (error) => console.error(error),
	});
	const things = { name: "@earendil-works/p4-things", facet: thingsServer };
	const plugins = [things, RUNTIME, BOARD, signOutsStub().plugin, { name: "bench", facet: bareFacet }];
	await host.load(plugins, context);
	let s = await host.get(ThingsStore, {}, context);
	const pi = (await s.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	return {
		name: "p4",
		host,
		contract: Board.contract,
		boardPlugin: BOARD_PLUGIN,
		pi,
		space: (name, parent, by) =>
			s.make(
				{ kind: "things.workspace", familyMember: "things.plain", workspace: parent, name, input: {}, by },
				context,
			),
		board: (workspace, by) => s.make({ kind: Board.name, name: "t", workspace, input: {}, by }, context),
		person: (name, madeBy) => s.createPerson({ name, madeBy }, context),
		group: (name, managedBy, outside) => s.makeGroup({ name, managedBy, outside }, context),
		addToGroup: (group, person, source) => s.addToGroup({ group, person, source }, context),
		putParty: (workspace, party, source) => s.putParty({ workspace, party, source }, context),
		setTicks: (source, grants) => s.setTicks({ source, ticks: grants }, context),
		removeWorkspace: (workspace) => s.removeWorkspace({ workspace }, context),
		deleteEverythingFrom: (source) => s.deleteEverythingFrom({ source }, context),
		parentOf: async (workspace) => (await s.workspaces.one.page({ workspace }, 1, context)).items[0]!.parent,
		boards: async (workspace, caller) => {
			const gives = await host.get(Gives, { workspace, caller }, context);
			const boards = Object.entries(gives.answers.value)
				.filter(([, answer]) => answer.kind === Board.name)
				.map(([thing]) => thing);
			gives.release();
			return boards;
		},
		owner: async () => (await s.machineOwner({}, context)).person,
		picker: async (workspace, person) =>
			(await s.picker({ workspace, caller: { kind: "person", person }, query: "" }, context)).length,
		groupContract: Group,
		reloadThings: async () => {
			const report = await host.reload(
				plugins.map((plugin) => (plugin === things ? { ...plugin, facet: { ...plugin.facet } } : plugin)),
				context,
			);
			if (report.failed.length > 0) throw new Error("the reload failed", { cause: report.failed[0]!.error });
			s = await host.get(ThingsStore, {}, context);
		},
		rename: (thing, name) => s.rename({ thing, name }, context),
		link: (workspace, thing, caller) =>
			s.link({ workspace, thing, ...(caller === undefined ? {} : { caller }) }, context),
		devices: async (remote) => {
			const facet = { installed: REMOTE.facet, uninstalled: NO_REMOTE, renewed: { ...REMOTE.facet } }[remote];
			const devices = [...plugins, DEVICES, { ...REMOTE, facet }, TWIN];
			const report = await host.reload(devices, context);
			// The things plugin stays: its store's reference `s` too (a new one per reload would be kept by the bench).
			if (report.failed.length > 0) throw new Error("the reload failed", { cause: report.failed[0]!.error });
		},
		close: async () => {
			await host.close(context);
			await store.close(context);
		},
	};
}

/** A holder of S2: its principal, where it holds, what. */
type Holder = { readonly principal: P4Principal; readonly workspace: string; readonly things: string[] };

/** S2 written through the side's store; who holds what. */
async function seed(side: BenchSide) {
	const { pi } = side;
	const piThings: string[] = [];
	for (let i = 0; i < 30; i++) piThings.push(await side.board(pi, BY));
	const persons: string[] = [];
	for (let i = 0; i < 50; i++) persons.push(await side.person(`p${i}`, BY));
	const groups: string[] = [];
	for (let i = 0; i < 10; i++) {
		const group = await side.group(`g${i}`, { kind: "people" }, false);
		groups.push(group);
		for (let j = 0; j < 10; j++) await side.addToGroup(group, persons[(i * 5 + j) % 50]!, BY);
	}
	const org = await side.space("Org", pi, BY);
	const sessions: { id: string; team: number; things: string[] }[] = [];
	for (let team = 0; team < 5; team++) {
		const t = await side.space(`team${team}`, org, BY);
		for (let i = 0; i < 3; i++) await side.board(t, BY);
		for (const group of [groups[2 * team]!, groups[2 * team + 1]!])
			await side.putParty(t, { kind: "group", group }, BY);
		for (let project = 0; project < 4; project++) {
			const p = await side.space(`project${project}`, t, BY);
			for (let i = 0; i < 2; i++) await side.board(p, BY);
			for (let n = 0; n < 100; n++) {
				const id = await side.space(`s${n}`, p, BY);
				await side.putParty(id, { kind: "agent", session: id }, BY);
				sessions.push({
					id,
					team,
					things: [await side.board(id, BY), await side.board(id, BY), await side.board(id, BY)],
				});
			}
		}
	}
	const holders: Holder[] = [];
	for (const session of sessions.filter((_, i) => i % 20 === 0)) {
		holders.push({
			principal: { kind: "worker", session: session.id },
			workspace: session.id,
			things: await side.boards(session.id, `worker:${session.id}`),
		});
	}
	for (let i = 0; i < 30; i++) {
		const session = sessions[(i * 67) % sessions.length]!;
		const person = persons[(session.team * 10 + (i % 10)) % 50]!;
		holders.push({
			principal: { kind: "person", id: person, name: "p" },
			workspace: session.id,
			things: [...piThings.slice(0, 12), ...session.things],
		});
	}
	return { holders, piThings, sessions, persons, groups };
}

/** A client host linked to `server` as `principal`. */
async function clientOf(server: Host<P4Principal>, principal: P4Principal): Promise<Host<P4Principal>> {
	const [toServer, fromClient] = memoryLinkPair();
	const client = createHost<P4Principal>({ readyTimeout: 60_000, onError: (error) => console.error(error) });
	server.accept(fromClient, { principal }, context);
	client.connect(toServer, { principal: { kind: "server" } }, context);
	await client.load([], context);
	return client;
}

/** The settled heap in KiB. */
async function heap(): Promise<number> {
	const gc = (globalThis as { gc?: () => void }).gc;
	if (gc === undefined) throw new Error("run with --expose-gc");
	for (let i = 0; i < 6; i++) {
		gc();
		await new Promise((resolve) => setImmediate(resolve));
	}
	return process.memoryUsage().heapUsed / 1024;
}

/** One side's run (`which`), recording as `telemetry` says; prints one JSON line. */
async function measure(which: SideName, recording: "none" | "recorded"): Promise<void> {
	const recorder = recording === "recorded" ? new InMemoryTelemetryContext() : undefined;
	const telemetry = recorder ?? NOOP_TELEMETRY_CONTEXT;
	const counted = (name: string) =>
		recorder === undefined
			? Number.NaN
			: recorder
					.getMetrics()
					.filter((metric) => metric.name === name)
					.reduce((sum, metric) => sum + metric.value, 0);
	// The facts map's own cost first, on a fresh heap (nothing of a side closing in it).
	const factsBytesPerThing = which === "p4" ? await factsBytes() : Number.NaN;
	const side = which === "p3" ? await p3Side(telemetry) : await p4Side(telemetry);
	const { holders, piThings, sessions, persons, groups } = await seed(side);
	await side.reloadThings();
	const server = side.host;
	const clients: Host<P4Principal>[] = [];
	for (const { principal } of holders) clients.push(await clientOf(server, principal));
	const contract = which === "p4-baseline" ? Bare.contract : side.contract;
	const result: Record<string, number> = {};
	const before = await heap();
	const reads = counted("things.access.reads");
	const t0 = performance.now();
	const held: { principal: P4Principal; thing: string; ref: Reference<typeof Board.contract> }[] = [];
	for (const [i, { principal, workspace, things }] of holders.entries()) {
		for (const thing of things) {
			held.push({
				principal,
				thing,
				ref: clients[i]!.hold(contract, { workspace, thing } as never, context) as never,
			});
		}
	}
	for (const { ref } of held) await until(ref.state, (state) => state.kind === "live", context);
	result.holdsMs = performance.now() - t0;
	result.holds = held.length;
	result.perHoldKiB = ((await heap()) - before) / held.length;
	// Every compared hold has the same grant on every side, or the heap per hold compares different members.
	for (const { ref } of held) {
		const granted = [...ref.granted].sort();
		if (granted.join() !== GRANTED.join()) throw new Error(`a hold granted ${granted.join()}, not ${GRANTED.join()}`);
	}
	if (recorder !== undefined) result.coldReads = counted("things.access.reads") - reads;
	if (which !== "p4-baseline")
		Object.assign(result, await changes(side, contract, held, piThings, sessions, persons, counted));
	if (which !== "p4-baseline") Object.assign(result, await people(side, groups, sessions, held, counted));
	for (const { ref } of held) ref.release();
	for (const client of clients) await client.close(context);
	await side.close();
	result.factsBytesPerThing = factsBytesPerThing;
	// Counted work exists only in a recorded run: a no-op run prints none of it.
	console.log(JSON.stringify(Object.fromEntries(Object.entries(result).filter(([, value]) => !Number.isNaN(value)))));
}

/** The facts map's heap per thing: 2,004 entries (S2's links in P's index), against nothing. */
async function factsBytes(): Promise<number> {
	const before = await heap();
	const facts = new FactsMap();
	// As a workspace's read hands them over: a fresh map of new facts objects, garbage once adopted.
	facts.adopt(
		new Map(
			Array.from({ length: 2004 }, (_, i) => [
				`${i}`.padStart(36, "0"),
				{
					name: `thing ${i}`,
					familyMember: Board.name,
					memberVersion: 1,
					memberFingerprint: Board.contract.fingerprint,
					linkCount: 1,
				},
			]),
		),
	);
	const after = await heap();
	return ((after - before) * 1024) / facts.size;
}

/**
 * The changes, timed (medians of 10 or 20): root, leaf, a made workspace, a cut, a cleanup; on p4 a rename and a link.
 */
async function changes(
	side: BenchSide,
	contract: Contract,
	held: readonly { principal: P4Principal; thing: string; ref: Reference<typeof Board.contract> }[],
	piThings: readonly string[],
	sessions: readonly { id: string; things: string[] }[],
	persons: readonly string[],
	counted: (name: string) => number,
): Promise<Record<string, number>> {
	const plugin: Source = { kind: "plugin", plugin: side.boardPlugin };
	const { pi } = side;
	const timed = async (
		source: Source,
		grant: TickInput,
		holders: readonly Reference<typeof Board.contract>[],
		done: (ref: Reference<typeof Board.contract>) => boolean,
	) => {
		const marks = ["things.store.wait", "things.store.commit", "things.access.adopt"].map(counted);
		const start = performance.now();
		await side.setTicks(source, [grant]);
		const write = performance.now() - start;
		for (const ref of holders) await until(ref.state, (state) => state.kind === "live" && done(ref), context);
		const last = performance.now() - start;
		const [wait, commit, adopt] = ["things.store.wait", "things.store.commit", "things.access.adopt"].map(
			(name, i) => counted(name) - marks[i]!,
		);
		return { write, last, wait: wait!, commit: commit!, adopt: adopt! };
	};
	const medians = (prefix: string, runs: readonly Record<string, number>[]) =>
		Object.fromEntries(
			Object.keys(runs[0]!).map((key) => [
				`${prefix}${key[0]!.toUpperCase()}${key.slice(1)}Ms`,
				summary(runs.map((run) => run[key]!)).median,
			]),
		);
	const target = piThings[0]!;
	const affected = held
		.filter(({ principal, thing }) => principal.kind === "worker" && thing === target)
		.map(({ ref }) => ref);
	const roots: Record<string, number>[] = [];
	for (let round = 0; round < 10; round++) {
		const wanted = round % 2 === 0;
		const grant = {
			workspace: pi,
			thing: target,
			party: { kind: "agents" } as const,
			tick: "draw",
			...(wanted ? { gives: true } : {}),
		};
		roots.push(await timed(plugin, grant, affected, (ref) => (ref.doDraw !== undefined) === wanted));
	}
	const leaf = sessions[0]!;
	const leafHolder = held.find(({ principal, thing }) => principal.kind === "worker" && thing === leaf.things[0])?.ref;
	const leaves: Record<string, number>[] = [];
	for (let round = 0; round < 10; round++) {
		const wanted = round % 2 === 0;
		const grant = {
			workspace: leaf.id,
			thing: leaf.things[0]!,
			party: { kind: "agents" } as const,
			tick: "draw",
			...(wanted ? { gives: true } : {}),
		};
		leaves.push(
			await timed(
				plugin,
				grant,
				leafHolder === undefined ? [] : [leafHolder],
				(ref) => (ref.doDraw !== undefined) === wanted,
			),
		);
	}
	// One worker's start: its first question cold for its workspace, then its holds together over its own link.
	const questions: number[] = [];
	const starts: number[] = [];
	for (const session of sessions.filter((_, i) => i % 20 === 10).slice(0, 10)) {
		const q0 = performance.now();
		const mine = await side.boards(session.id, `worker:${session.id}`);
		questions.push(performance.now() - q0);
		const client = await clientOf(side.host, { kind: "worker", session: session.id });
		const s0 = performance.now();
		const refs = mine.map(
			(thing) =>
				// The sides' boards and the bare kind are read only for their state here.
				client.hold(contract, { workspace: session.id, thing } as never, context) as unknown as Reference<
					typeof Board.contract
				>,
		);
		for (const ref of refs) await until(ref.state, (state) => state.kind === "live", context);
		starts.push(performance.now() - s0);
		for (const ref of refs) ref.release();
		await client.close(context);
	}
	const project = await side.parentOf(leaf.id);
	const made: number[] = [];
	const cuts: number[] = [];
	for (let round = 0; round < 20; round++) {
		const m0 = performance.now();
		const id = await side.space("made", project, { kind: "person", person: persons[0]! });
		made.push(performance.now() - m0);
		const c0 = performance.now();
		await side.removeWorkspace(id);
		cuts.push(performance.now() - c0);
	}
	const cleanups: number[] = [];
	for (let round = 0; round < 10; round++) {
		const share: CleanupSource = { kind: "thing", thing: `share-${round}` };
		const group = await side.group("guests", { kind: "thing", thing: `share-${round}` }, true);
		await side.putParty(project, { kind: "group", group }, share);
		for (let i = 0; i < 50; i++) await side.addToGroup(group, await side.person(`guest ${i}`, share), share);
		const d0 = performance.now();
		await side.deleteEverythingFrom(share);
		cleanups.push(performance.now() - d0);
	}
	const result: Record<string, number> = {
		rootHolders: affected.length,
		...medians("root", roots),
		...medians("leaf", leaves),
		workerQuestionMs: summary(questions).median,
		workerHoldsMs: summary(starts).median,
		madeWorkspaceMs: summary(made).median,
		removalCutMs: summary(cuts).median,
		cleanup50Ms: summary(cleanups).median,
	};
	if (side.rename !== undefined && side.link !== undefined)
		Object.assign(result, await renameAndLink(side, contract, sessions, counted));
	if (side.devices !== undefined) {
		Object.assign(result, await familyHolds(side, side.devices, sessions));
		Object.assign(result, await memberReinstall(side, side.devices, sessions));
	}
	return result;
}

/**
 * The people rows: the picker of a person put into Pi and the owner's (medians of 10, with how many they offer), and a
 * leaf commit reaching its holder while that person holds 15 groups (the 10 put into the teams, 5 put nowhere), each a
 * group view the commit may ask.
 */
async function people(
	side: BenchSide,
	groups: readonly string[],
	sessions: readonly { id: string; things: string[] }[],
	held: readonly { principal: P4Principal; thing: string; ref: Reference<typeof Board.contract> }[],
	counted: (name: string) => number,
): Promise<Record<string, number>> {
	const { pi } = side;
	const pia = await side.person("Pia", BY);
	await side.putParty(pi, { kind: "person", person: pia }, BY);
	const owner = await side.owner();
	const pickers = async (person: string) => {
		const times: number[] = [];
		let offered = 0;
		for (let round = 0; round < 10; round++) {
			const t0 = performance.now();
			offered = await side.picker(pi, person);
			times.push(performance.now() - t0);
		}
		return { ms: summary(times).median, offered };
	};
	const person = await pickers(pia);
	const owners = await pickers(owner);
	// Pia holds 15 groups: the 10 put into the teams (she sees them, present in Pi) and 5 put nowhere (denied).
	const nowhere: string[] = [];
	for (let i = 0; i < 5; i++) nowhere.push(await side.group(`nowhere${i}`, { kind: "people" }, false));
	const client = await clientOf(side.host, { kind: "person", id: pia, name: "Pia" });
	const attachReads = counted("things.access.reads");
	const attachRows = counted("things.access.rows");
	const a0 = performance.now();
	const refs = [...groups, ...nowhere].map((group) => client.hold(side.groupContract, { group } as never, context));
	for (const ref of refs) await until(ref.state, (state) => state.kind !== "loading", context);
	const groupsAttach = {
		ms: performance.now() - a0,
		reads: counted("things.access.reads") - attachReads,
		rows: counted("things.access.rows") - attachRows,
	};
	// Pia joins a group: each of her 15 views is looked at anew.
	const joined = await side.group("joined", { kind: "people" }, false);
	const joinReads = counted("things.access.reads");
	const joinRows = counted("things.access.rows");
	const j0 = performance.now();
	await side.addToGroup(joined, pia, BY);
	const groupJoin = {
		ms: performance.now() - j0,
		reads: counted("things.access.reads") - joinReads,
		rows: counted("things.access.rows") - joinRows,
	};
	const leafGroupViews = await leafCommits(side, sessions[0]!, held, counted);
	// 30 persons put into a second session hold one group put into its project: 30 group views that look at that
	// session (each sees the group there), all asked by a commit at it.
	const shared = sessions[1]!;
	const project = await side.parentOf(shared.id);
	const g = await side.group("project", { kind: "people" }, false);
	await side.putParty(project, { kind: "group", group: g }, BY);
	const watchers: Host<P4Principal>[] = [];
	const watching: Reference<Contract>[] = [];
	for (let i = 0; i < 30; i++) {
		const id = await side.person(`watcher ${i}`, BY);
		await side.putParty(shared.id, { kind: "person", person: id }, BY);
		const watcher = await clientOf(side.host, { kind: "person", id, name: `watcher ${i}` });
		watchers.push(watcher);
		watching.push(watcher.hold(side.groupContract, { group: g } as never, context));
	}
	for (const ref of watching) await until(ref.state, (state) => state.kind !== "loading", context);
	const overlapping = await leafCommits(side, shared, held, counted);
	const result = {
		pickerPersonMs: person.ms,
		pickerPersonOffered: person.offered,
		pickerOwnerMs: owners.ms,
		pickerOwnerOffered: owners.offered,
		leafGroupViewsLastMs: leafGroupViews.ms,
		leafGroupViewsReads: leafGroupViews.reads,
		leafGroupViewsRows: leafGroupViews.rows,
		groupsAttachMs: groupsAttach.ms,
		groupsAttachReads: groupsAttach.reads,
		groupsAttachRows: groupsAttach.rows,
		groupJoinMs: groupJoin.ms,
		groupJoinReads: groupJoin.reads,
		groupJoinRows: groupJoin.rows,
		...(await bigGroup(side)),
		leafOverlappingViewsLastMs: overlapping.ms,
		leafOverlappingViewsReads: overlapping.reads,
		leafOverlappingViewsRows: overlapping.rows,
	};
	for (const ref of [...refs, ...watching]) ref.release();
	for (const each of [client, ...watchers]) await each.close(context);
	return result;
}

/**
 * A member added to a group of 1,000 while its owner's page has every member loaded: the time until the page has the
 * new row (medians of 10).
 */
async function bigGroup(side: BenchSide): Promise<Record<string, number>> {
	const group = await side.group("big", { kind: "people" }, false);
	for (let i = 0; i < 1000; i++) await side.addToGroup(group, await side.person(`member ${i}`, BY), BY);
	const owner = await side.owner();
	const client = await clientOf(side.host, { kind: "person", id: owner, name: "Owner" });
	const ref = client.hold(side.groupContract, { group } as never, context) as never as Reference<typeof Group>;
	const watch = await ref.members.watch(context);
	watch.start(async () => {});
	await until(ref.members, (members) => members !== undefined && members.rows.length > 0, context);
	while (ref.members.value.moreAfter) await ref.more(context);
	const times: number[] = [];
	for (let i = 0; i < 10; i++) {
		const person = await side.person(`late ${i}`, BY);
		const count = ref.members.value.rows.length;
		const t0 = performance.now();
		await side.addToGroup(group, person, BY);
		await until(ref.members, (members) => members.rows.length > count, context);
		times.push(performance.now() - t0);
	}
	const loaded = ref.members.value.rows.length;
	await watch.stop();
	ref.release();
	await client.close(context);
	return { memberAddedMs: summary(times).median, memberAddedLoaded: loaded };
}

/**
 * Ten commits at session `leaf` (a tick of its first thing given to agents and taken back), each timed until that
 * thing's agent holder has the change: the median time, and the index's reads and rows per commit.
 */
async function leafCommits(
	side: BenchSide,
	leaf: { id: string; things: string[] },
	held: readonly { principal: P4Principal; thing: string; ref: Reference<typeof Board.contract> }[],
	counted: (name: string) => number,
): Promise<{ ms: number; reads: number; rows: number }> {
	const holder = held.find(({ principal, thing }) => principal.kind === "worker" && thing === leaf.things[0])?.ref;
	const plugin: Source = { kind: "plugin", plugin: side.boardPlugin };
	const lasts: number[] = [];
	const reads = counted("things.access.reads");
	const rows = counted("things.access.rows");
	for (let round = 0; round < 10; round++) {
		const wanted = round % 2 === 0;
		const t0 = performance.now();
		await side.setTicks(plugin, [
			{
				workspace: leaf.id,
				thing: leaf.things[0]!,
				party: { kind: "agents" },
				tick: "draw",
				...(wanted ? { gives: true } : {}),
			},
		]);
		if (holder !== undefined)
			await until(
				holder.state,
				(state) => state.kind === "live" && (holder.doDraw !== undefined) === wanted,
				context,
			);
		lasts.push(performance.now() - t0);
	}
	return {
		ms: summary(lasts).median,
		reads: (counted("things.access.reads") - reads) / 10,
		rows: (counted("things.access.rows") - rows) / 10,
	};
}

/**
 * The heap per holder of a family's thing (p4, ERNDL-1245): 1,000 session agents hold one remote device (Work: its
 * status and name), then, released, the same of the device family's plain twin; each against the heap before it, after
 * a round of each to warm up.
 */
async function familyHolds(
	side: BenchSide,
	devices: NonNullable<BenchSide["devices"]>,
	sessions: readonly { id: string }[],
): Promise<Record<string, number>> {
	await devices("installed");
	const store = await side.host.get(ThingsStore, {}, context);
	const box = await store.make(
		{
			kind: Device.name,
			familyMember: "test.remote",
			name: "box",
			workspace: side.pi,
			input: { config: { host: "box" } },
			by: BY,
		},
		context,
	);
	const twin = await store.make(
		{ kind: DeviceTwin.name, name: "twin", workspace: side.pi, input: {}, by: BY },
		context,
	);
	store.release();
	/** The heap per holder of `thing` of `contract`, 1,000 session agents each holding it live. */
	const perHolder = async (contract: Contract, thing: string) => {
		const release = Promise.withResolvers<void>();
		const roots: Promise<unknown>[] = [];
		// The test family records each build (`DEVICE_BUILDS`), the twin nothing: neither endpoint counts the record.
		DEVICE_BUILDS.length = 0;
		const before = await heap();
		for (const { id } of sessions.slice(0, 1000)) {
			const ready = Promise.withResolvers<void>();
			roots.push(
				side.host.root(
					async (ctx) => {
						const ref: Reference<typeof Device.contract> = (await ctx.get(contract, {
							workspace: id,
							thing,
						} as ParamsOf<Contract>)) as never;
						await until(ref.status, (status) => status === "ready", ctx);
						if (ref.config !== undefined) throw new Error("a Work holder built the config");
						ready.resolve();
						await release.promise;
					},
					context,
					{ principal: { kind: "worker", session: id } },
				),
			);
			await ready.promise;
		}
		DEVICE_BUILDS.length = 0;
		const kib = ((await heap()) - before) / 1000;
		release.resolve();
		await Promise.all(roots);
		return kib;
	};
	// Warmed first, each kind once: a process's first holds of a kind compile and size what later holds reuse, so the
	// kind measured first would pay for both.
	await perHolder(Device.contract, box);
	await perHolder(DeviceTwin.contract, twin);
	const familyHoldKiB = await perHolder(Device.contract, box);
	const twinHoldKiB = await perHolder(DeviceTwin.contract, twin);
	return { familyHoldKiB, twinHoldKiB, familyHoldOverTwinKiB: familyHoldKiB - twinHoldKiB };
}

/**
 * A family member uninstalled and reinstalled (p4, ERNDL-1245): 100 session agents hold a remote device (the member
 * that goes) and 100 the local one (another member): the time until the last remote holder sees it unavailable, then
 * ready again; the re-admissions each way (each remote holder once, no local one); the heap over 100 more rounds
 * (after 100 to warm up), beside 100 pairs of plain reloads of the member's plugin (installed throughout).
 */
async function memberReinstall(
	side: BenchSide,
	devices: NonNullable<BenchSide["devices"]>,
	sessions: readonly { id: string }[],
): Promise<Record<string, number>> {
	await devices("installed");
	const store = await side.host.get(ThingsStore, {}, context);
	const make = (familyMember: string, input: unknown) =>
		store.make({ kind: Device.name, familyMember, name: familyMember, workspace: side.pi, input, by: BY }, context);
	const box = await make("test.remote", { config: { host: "box" } });
	const here = await make("test.local", {});
	store.release();
	const release = Promise.withResolvers<void>();
	const remote: Reference<typeof Device.contract>[] = [];
	const roots: Promise<unknown>[] = [];
	for (const [i, { id }] of sessions.slice(0, 200).entries()) {
		const ready = Promise.withResolvers<void>();
		roots.push(
			side.host.root(
				async (ctx) => {
					const ref = await ctx.get(Device.contract, { workspace: id, thing: i < 100 ? box : here });
					if (i < 100) remote.push(ref);
					ready.resolve();
					await release.promise;
				},
				context,
				{ principal: { kind: "worker", session: id } },
			),
		);
		await ready.promise;
	}
	/** One uninstall or reinstall: its time to the last remote holder, and the builds it made. */
	const flip = async (installed: boolean) => {
		DEVICE_BUILDS.length = 0;
		const t0 = performance.now();
		await devices(installed ? "installed" : "uninstalled");
		const status = installed ? "ready" : "unavailable";
		for (const ref of remote) await until(ref.status, (now) => now === status, context);
		return { ms: performance.now() - t0, builds: [...DEVICE_BUILDS] };
	};
	const uninstall = await flip(false);
	const reinstall = await flip(true);
	const count = (builds: readonly string[], thing: string) => builds.filter((build) => build.startsWith(thing)).length;
	// Warmed first: a process's first rounds compile, optimize and size what every later round reuses (after 20 the
	// optimized code still landed in the measured rounds in some runs, as 9 KiB a round).
	for (let round = 0; round < 100; round++) {
		await flip(false);
		await flip(true);
	}
	// Neither endpoint counts the test family's build record (`flip` starts it anew; the last one is cleared here).
	DEVICE_BUILDS.length = 0;
	const before = await heap();
	for (let round = 0; round < 100; round++) {
		await flip(false);
		await flip(true);
	}
	DEVICE_BUILDS.length = 0;
	const heapPerRoundKiB = ((await heap()) - before) / 100;
	// What two plain reloads of the member's plugin keep by themselves (installed throughout, nobody re-admitted): the
	// round's own cost is the difference.
	const reloads = await heap();
	for (let round = 0; round < 200; round++) await devices("renewed");
	DEVICE_BUILDS.length = 0;
	const heapPerTwoReloadsKiB = ((await heap()) - reloads) / 100;
	release.resolve();
	await Promise.all(roots);
	return {
		memberUninstallLastMs: uninstall.ms,
		memberUninstallRemoteBuilds: count(uninstall.builds, box),
		memberUninstallLocalBuilds: count(uninstall.builds, here),
		memberReinstallLastMs: reinstall.ms,
		memberReinstallRemoteBuilds: count(reinstall.builds, box),
		memberReinstallLocalBuilds: count(reinstall.builds, here),
		memberRoundHeapKiB: heapPerRoundKiB,
		memberTwoReloadsHeapKiB: heapPerTwoReloadsKiB,
	};
}

/** A rename reaching 1,000 holders of one of Pi's things (as session agents), and a link elsewhere (p4). */
async function renameAndLink(
	side: BenchSide,
	contract: Contract,
	sessions: readonly { id: string }[],
	counted: (name: string) => number,
): Promise<Record<string, number>> {
	const thing = await side.board(side.pi, BY);
	const release = Promise.withResolvers<void>();
	const refs: Reference<typeof Board.contract>[] = [];
	const roots: Promise<unknown>[] = [];
	for (const { id } of sessions.slice(0, 1000)) {
		const ready = Promise.withResolvers<void>();
		roots.push(
			side.host.root(
				async (ctx) => {
					refs.push((await ctx.get(contract, { workspace: id, thing } as ParamsOf<Contract>)) as never);
					ready.resolve();
					await release.promise;
				},
				context,
				{ principal: { kind: "worker", session: id } },
			),
		);
		await ready.promise;
	}
	const reads = counted("things.access.reads");
	const r0 = performance.now();
	await side.rename!(thing, "renamed");
	const renameWriteMs = performance.now() - r0;
	for (const ref of refs) await until(ref.name, (name) => name === "renamed", context);
	const renameLastMs = performance.now() - r0;
	const renameReads = counted("things.access.reads") - reads;
	release.resolve();
	await Promise.all(roots);
	const linkReads = counted("things.access.reads");
	const l0 = performance.now();
	await side.link!(sessions[1]!.id, thing);
	const linkElsewhereMs = performance.now() - l0;
	const linkElsewhereReads = counted("things.access.reads") - linkReads;
	// Linked in 1,000 sessions more, then linked by the owner (a person: linking's check runs) into one more.
	for (const { id } of sessions.slice(2, 1002)) await side.link!(id, thing);
	const owner: Caller = { kind: "person", person: await side.owner() };
	const checkedRows = counted("things.access.rows");
	const c0 = performance.now();
	await side.link!(sessions[1002]!.id, thing, owner);
	const linkCheckedMs = performance.now() - c0;
	return {
		renameHolders: refs.length,
		renameWriteMs,
		renameLastMs,
		renameReads,
		linkElsewhereMs,
		linkElsewhereReads,
		linkCheckedMs,
		linkCheckedRows: counted("things.access.rows") - checkedRows,
	};
}

// The entry, last: the declarations above are made before it runs.
const { side, telemetry } = parseArgs({ options: { side: { type: "string" }, telemetry: { type: "string" } } }).values;
if (side === undefined) drive();
else await measure(side as SideName, telemetry === "recorded" ? "recorded" : "none");
