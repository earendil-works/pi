// The things layer's numbers (ERNDL-1244, performance.md and the access index) at main's scenario
// S2: Pi > Org > 5 teams > 20 projects > 2,000 sessions; 30 things in Pi, 3 per team, 2 per project, 3 per session; 50
// persons, 10 groups, two put into each team; each session's agent put into it. 100 sessions' agents hold every board
// their session gives them, 30 persons 15 each, every hold over an in-memory link from a client host of its own, as a
// worker's and a page's do. Sides, each in a process of its own, alternated over 20 rounds (10 in a quick run):
// - `p4`: p4's things layer (`admitThing` over `Gives` and the index);
// - `p4-baseline`: the same holds of a bare kind (the board's members and ticks under another name) admitted by a
//   derive over one shared local per thing, granted Read as every p4 holder of the seed is (each side asserts every
//   hold's grant): Chord's own cost of an admitted hold with the same granted members, no access model; what "over
//   Chord's own" is measured against.
// Heap and times run with no-op telemetry (the in-memory recorder keeps a record per add, a false leak); counted work
// (reads, the write's wait, commit and adopt) runs once more per side with the recorder, apart. After the seed the
// things plugin is reloaded, so the holds start cold. Measured: the heap per held thing; the holds' start and the
// index's reads for them; one worker's holds starting (its first question cold); a change at the root reaching the last
// of its agent holders, and one at a leaf; a plain workspace made by server code; a removal's first commit; a source's
// cleanup with 50 persons it made; a rename reaching 1,000 holders (reads and time), a link elsewhere (the
// linked workspace read again, its join bringing the new `linkCount`: no keyed read, only that workspace's views
// asked); the picker of a person in Pi holding Manage people there and the owner's (its list held and read to its end:
// the offer computed whole), a leaf commit while that person holds 15 groups (their views asked by it), and a leaf
// commit asking 30 group views that all look at it; a kind implementing an interface (ERNDL-1346): the heap
// per holder of a remote device (1,000 session agents holding one) beside the same holds of a plain kind with the
// device's merged members and ticks (`bench.device-twin`), and the remote device's plugin uninstalled and reinstalled
// with 100 holders of a remote device and 100 of the local one (another kind of the interface): the time to the last
// holder, the re-admissions (100 and none each way), and the heap over 100 such rounds (after 100 to warm up) beside
// 100 pairs of plain reloads of the plugin (installed throughout); and the workspace kinds' rows (ERNDL-1246,
// ERNDL-1346, ERNDL-1249): a new session with its fixed board and one without fixed things, each to its commit, a team
// with 400 sessions below archived and restored with 100 `Workspace` holders below, `Things.archivedOf` over the 2,000
// sessions, the own answer per call at each depth, a workspace kind installed and removed with those 100 holders
// offered it.
// Every number is recorded in the result format (`support/result.ts`, performance.md):
// a run's samples (a measure repeated within a run) and each run's single readings make a metric's samples; counted
// work comes from the one recorded run. Run from apps/p4 with Node 26, through heavy.sh bench (or `bench:compare`):
//   node --conditions=source --disable-warning=ExperimentalWarning bench/things.ts

import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	allow,
	type CallerKey,
	type Contract,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type GroupId,
	type Host,
	memoryLinkPair,
	method,
	obj,
	oneOf,
	openStore,
	type P4Principal,
	type ParamsOf,
	type PersonId,
	PickerList,
	type PluginName,
	plugin,
	type Reference,
	Server,
	type SessionId,
	sqliteBackend,
	str,
	ThingId,
	type ThingOrWorkspaceId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { InMemoryTelemetryContext, NOOP_TELEMETRY_CONTEXT, type TelemetryContext } from "@earendil-works/pi-telemetry";
import { Gives, OneThing, Things, ThingsStore, type TickInput } from "../plugins/things/contract.server.ts";
import type { Caller, CleanupSource, ManagedBy, Party, Source } from "../plugins/things/contract.ts";
import { callerKeyOf, sessionOf } from "../plugins/things/contract.ts";
import { Group } from "../plugins/things/group.ts";
import { MAKE_ANY, mayMake } from "../plugins/things/makes.ts";
import { thingsPlugin } from "../plugins/things/plugin.ts";
import thingsServer from "../plugins/things/server.ts";
import { NO_PARENT } from "../plugins/things/tables.ts";
import {
	Address,
	DEVICE_BUILDS,
	DEVICES,
	Local,
	NO_REMOTE,
	REMOTE,
	Remote,
	RemoteStore,
} from "../plugins/things/test/devices.ts";
import { BOARD, BOARD_PLUGIN, Board } from "../plugins/things/test/kinds.ts";
import { RUNTIME, signOutsStub } from "../plugins/things/test/world.ts";
import { thingServer, workspaceServer } from "../plugins/things/thing-server.ts";
import { Workspace } from "../plugins/things/workspace.ts";
import { benchResults, type Threshold } from "./support/result.ts";

const benchPlugin = plugin("bench");

/** A tick's label in the bench. */
const LABEL = { namespace: "bench", key: "tick", params: [] };

/** What the bench drives on a side: its host, its board, and its store's writes. */
type BenchSide = {
	readonly name: string;
	readonly host: Host<P4Principal>;
	readonly contract: Contract;
	readonly boardPlugin: PluginName;
	readonly pi: WorkspaceId;
	space(name: string, parent: WorkspaceId, by: Source): Promise<WorkspaceId>;
	board(workspace: WorkspaceId, by: Source): Promise<ThingId>;
	person(name: string, madeBy: Source): Promise<PersonId>;
	group(name: string, managedBy: ManagedBy, outside: boolean): Promise<GroupId>;
	addToGroup(group: GroupId, person: PersonId, source: Source): Promise<unknown>;
	putParty(workspace: WorkspaceId, party: Party, source: Source): Promise<unknown>;
	setTicks(source: Source, grants: TickInput[]): Promise<unknown>;
	removeWorkspace(workspace: WorkspaceId): Promise<unknown>;
	deleteEverythingFrom(source: CleanupSource): Promise<unknown>;
	parentOf(workspace: WorkspaceId): Promise<WorkspaceId>;
	/** The boards `workspace` gives `caller` (a caller key) now. */
	boards(workspace: WorkspaceId, caller: CallerKey): Promise<ThingId[]>;
	/** The machine owner's person. */
	owner(): Promise<PersonId>;
	/**
	 * How many parties the picker offers person `person` (holding Manage people there) in `workspace`: its list held
	 * (the offer computed whole) and read to its end.
	 */
	picker(workspace: WorkspaceId, person: PersonId): Promise<number>;
	/** The side's `Group` contract (params `{ group }`). */
	readonly groupContract: Contract;
	reloadThings(): Promise<void>;
	/** A rename. */
	rename(thing: ThingOrWorkspaceId, name: string): Promise<unknown>;
	/** A link by server code, or by `caller` (then linking's check runs). */
	link(workspace: WorkspaceId, thing: ThingId, caller?: Caller): Promise<unknown>;
	/**
	 * The device interface's plugins and the remote device's plain twin loaded, after the seed's measures: the remote
	 * device's plugin `installed`, `uninstalled`, or `renewed` (reloaded, installed as before).
	 */
	devices(remote: "installed" | "uninstalled" | "renewed"): Promise<void>;
	/** The plugin of a further workspace kind (`BenchArea`) loaded or not (ERNDL-1246). */
	area(installed: boolean): Promise<void>;
	close(): Promise<void>;
};

/** What one side's run measured, by key: one value, or the samples of a measure repeated within the run. */
type Samples = Record<string, number | readonly number[]>;

const SIDES = ["p4", "p4-baseline"] as const;
type SideName = (typeof SIDES)[number];

const BY: Source = { kind: "plugin", plugin: ids.plugin("bench") };

/** How a run's key is recorded: its metric's name, what it counts, and from which run it comes. */
type MetricOf = {
	readonly key: string;
	readonly name: string;
	/** `ms`: times; `KiB`, `bytes`: heap per operation (recorded in bytes); `count`: counted work. */
	readonly unit: "ms" | "KiB" | "bytes" | "count";
	/** Measured with the in-memory recorder (counted work, the write's phases): the one recorded run's. */
	readonly recorded?: true;
	readonly threshold?: Threshold;
};

/**
 * The heap per held thing moves by about 20 bytes between runs of the same code (15.71, 15.73 and 15.73 KiB over three
 * bench runs, ERNDL-1245 round 2 and ERNDL-1246): a change counts from 64 bytes a holder.
 */
const PER_HOLD = { kind: "absolute", amount: 64 } as const;

/**
 * The heap per uninstall and reinstall round or per two plain reloads read 3.4, 10.9 and 11.2 KiB (and 1.0, 9.9 and
 * 10.0) on the same code: V8's optimized code landing in the measured rounds or not. A change counts from 16 KiB a
 * round.
 */
const PER_ROUND = { kind: "absolute", amount: 16_384 } as const;

/** Every metric the bench records, in its table's order. */
const METRICS: readonly MetricOf[] = [
	{ key: "holdsMs", name: "the seed's holds starting, the index cold", unit: "ms" },
	{ key: "perHoldKiB", name: "heap per held thing", unit: "KiB", threshold: PER_HOLD },
	{ key: "coldReads", name: "the seed's holds: index reads", unit: "count", recorded: true },
	{ key: "rootWriteMs", name: "a root change: its write", unit: "ms" },
	{ key: "rootLastMs", name: "a root change: to its last agent holder", unit: "ms" },
	{ key: "rootWaitMs", name: "a root change: the write's wait (recorded)", unit: "ms", recorded: true },
	{ key: "rootCommitMs", name: "a root change: the commit (recorded)", unit: "ms", recorded: true },
	{ key: "rootAdoptMs", name: "a root change: the index's adopt (recorded)", unit: "ms", recorded: true },
	{ key: "leafWriteMs", name: "a leaf change: its write", unit: "ms" },
	{ key: "leafLastMs", name: "a leaf change: to its holder", unit: "ms" },
	{ key: "leafWaitMs", name: "a leaf change: the write's wait (recorded)", unit: "ms", recorded: true },
	{ key: "leafCommitMs", name: "a leaf change: the commit (recorded)", unit: "ms", recorded: true },
	{ key: "leafAdoptMs", name: "a leaf change: the index's adopt (recorded)", unit: "ms", recorded: true },
	{ key: "workerQuestionMs", name: "a worker's first question, cold", unit: "ms" },
	{ key: "workerHoldsMs", name: "a worker's holds starting", unit: "ms" },
	{ key: "madeWorkspaceMs", name: "a plain workspace made by server code", unit: "ms" },
	{ key: "removalCutMs", name: "a removal's first commit", unit: "ms" },
	{ key: "cleanup50Ms", name: "a source's cleanup with the persons it made", unit: "ms" },
	{ key: "renameWriteMs", name: "a rename: its write", unit: "ms" },
	{ key: "renameLastMs", name: "a rename: to its last holder", unit: "ms" },
	{ key: "renameReads", name: "a rename: index reads", unit: "count", recorded: true },
	{ key: "linkElsewhereMs", name: "a link elsewhere", unit: "ms" },
	{ key: "linkElsewhereReads", name: "a link elsewhere: index reads", unit: "count", recorded: true },
	{ key: "linkCheckedMs", name: "a checked link from above", unit: "ms" },
	{ key: "linkCheckedRows", name: "a checked link from above: rows read", unit: "count", recorded: true },
	{ key: "pickerPersonMs", name: "the picker of a person in Pi", unit: "ms" },
	{ key: "pickerPersonOffered", name: "the picker of a person in Pi: rows offered", unit: "count" },
	{ key: "pickerOwnerMs", name: "the owner's picker", unit: "ms" },
	{ key: "pickerOwnerOffered", name: "the owner's picker: rows offered", unit: "count" },
	{ key: "leafGroupViewsLastMs", name: "a leaf commit with a person's group views", unit: "ms" },
	{
		key: "leafGroupViewsReads",
		name: "a leaf commit with a person's group views: reads",
		unit: "count",
		recorded: true,
	},
	{
		key: "leafGroupViewsRows",
		name: "a leaf commit with a person's group views: rows",
		unit: "count",
		recorded: true,
	},
	{ key: "groupsAttachMs", name: "a person's group views attaching", unit: "ms" },
	{ key: "groupsAttachReads", name: "a person's group views attaching: reads", unit: "count", recorded: true },
	{ key: "groupsAttachRows", name: "a person's group views attaching: rows", unit: "count", recorded: true },
	{ key: "groupJoinMs", name: "a group joined", unit: "ms" },
	{ key: "groupJoinReads", name: "a group joined: reads", unit: "count", recorded: true },
	{ key: "groupJoinRows", name: "a group joined: rows", unit: "count", recorded: true },
	{ key: "memberAddedMs", name: "a member added to a big group", unit: "ms" },
	{ key: "memberAddedLoaded", name: "a member added to a big group: loaded", unit: "count" },
	{ key: "leafOverlappingViewsLastMs", name: "a leaf commit asking overlapping group views", unit: "ms" },
	{
		key: "leafOverlappingViewsReads",
		name: "a leaf commit asking overlapping group views: reads",
		unit: "count",
		recorded: true,
	},
	{
		key: "leafOverlappingViewsRows",
		name: "a leaf commit asking overlapping group views: rows",
		unit: "count",
		recorded: true,
	},
	{
		key: "implementingHoldKiB",
		name: "heap per holder of a kind implementing an interface",
		unit: "KiB",
		threshold: PER_HOLD,
	},
	{ key: "twinHoldKiB", name: "heap per holder of its plain twin", unit: "KiB", threshold: PER_HOLD },
	{ key: "kindUninstallLastMs", name: "an implementing kind uninstalled: to its last holder", unit: "ms" },
	{ key: "kindUninstallBuilds", name: "an implementing kind uninstalled: its holders built again", unit: "count" },
	{
		key: "kindUninstallOtherBuilds",
		name: "an implementing kind uninstalled: another kind's holders built again",
		unit: "count",
	},
	{ key: "kindReinstallLastMs", name: "an implementing kind reinstalled: to its last holder", unit: "ms" },
	{ key: "kindReinstallBuilds", name: "an implementing kind reinstalled: its holders built again", unit: "count" },
	{
		key: "kindReinstallOtherBuilds",
		name: "an implementing kind reinstalled: another kind's holders built again",
		unit: "count",
	},
	{ key: "kindRoundHeapKiB", name: "heap per uninstall and reinstall round", unit: "KiB", threshold: PER_ROUND },
	{ key: "kindTwoReloadsHeapKiB", name: "heap per two plain reloads", unit: "KiB", threshold: PER_ROUND },
	{ key: "newSessionCommitMs", name: "a new session with its fixed board: to its commit", unit: "ms" },
	{ key: "newBareSessionCommitMs", name: "a new session without fixed things: to its commit", unit: "ms" },
	{ key: "archiveCommitMs", name: "a team archived or restored: the commit", unit: "ms" },
	{ key: "archiveLastMs", name: "a team archived or restored: to its last Workspace holder", unit: "ms" },
	{ key: "archiveAttempts", name: "a team archived or restored: objects built", unit: "count", recorded: true },
	{ key: "archivedOf2000ColdMs", name: "archivedOf of every session, cold", unit: "ms" },
	{ key: "archivedOf2000WarmMs", name: "archivedOf of every session, warm", unit: "ms" },
	{ key: "ownAnswerDepth1Ms", name: "the own answer at depth 1", unit: "ms" },
	{ key: "ownAnswerDepth2Ms", name: "the own answer at depth 2", unit: "ms" },
	{ key: "ownAnswerDepth3Ms", name: "the own answer at depth 3", unit: "ms" },
	{ key: "ownAnswerDepth4Ms", name: "the own answer at depth 4", unit: "ms" },
	{
		key: "workspaceKindFlipLastMs",
		name: "a workspace kind installed or removed: to its last holder",
		unit: "ms",
	},
	{
		key: "workspaceKindFlipAsked",
		name: "a workspace kind installed or removed: views asked",
		unit: "count",
		recorded: true,
	},
	{
		key: "workspaceKindFlipAttempts",
		name: "a workspace kind installed or removed: objects built",
		unit: "count",
		recorded: true,
	},
];

/**
 * Runs the sides' runs, each in a process of its own: p4's alternated with the baseline's (heap and times, no-op
 * telemetry), then one recorded run of p4's (counted work); records every metric and writes the results.
 */
async function drive(): Promise<void> {
	const results = benchResults("things");
	const runs = new Map<SideName, Samples[]>(SIDES.map((side) => [side, []]));
	for (let round = 0, rounds = results.runs(20, 10); round < rounds; round++) {
		for (const side of SIDES) runs.get(side)!.push(runOf(side, "none"));
	}
	const recorded = runOf("p4", "recorded");
	const valuesOf = (from: readonly Samples[], key: string) =>
		from.flatMap((run) => (run[key] === undefined ? [] : [run[key]].flat()));
	for (const { key, name, unit, recorded: counted, threshold } of METRICS) {
		const values = valuesOf(counted ? [recorded] : runs.get("p4")!, key);
		if (values.length === 0) continue;
		const options = threshold === undefined ? {} : { threshold };
		if (unit === "ms") results.time(name, values, options);
		else if (unit === "count") results.count(name, values, options);
		else results.perOperation(name, unit === "KiB" ? values.map((kib) => kib * 1024) : values, options);
	}
	// Each round's p4 run beside its baseline run: the heap per hold over Chord's own, paired by round.
	const [p4, baseline] = [valuesOf(runs.get("p4")!, "perHoldKiB"), valuesOf(runs.get("p4-baseline")!, "perHoldKiB")];
	const over = p4.map((kib, i) => (kib - baseline[i]!) * 1024);
	results.perOperation("heap per held thing over Chord's own", over, { threshold: PER_HOLD });
	await results.write();
}

/** One run of `side` in a process of its own (with `--expose-gc`, for the heap readings), its samples. */
function runOf(side: SideName, telemetry: "none" | "recorded"): Samples {
	const child = spawnSync(
		process.execPath,
		[...process.execArgv, "--expose-gc", import.meta.filename, "--side", side, "--telemetry", telemetry],
		{ encoding: "utf8", timeout: 900_000 },
	);
	if (child.status !== 0) throw new Error(`${side}: ${child.stderr}`);
	return JSON.parse(child.stdout.trim().split("\n").at(-1)!) as Samples;
}

/** The baseline's bare kind: the board's members and ticks under another name (the same reference to hold). */
const Bare = benchPlugin.thing("bare", {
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
const Shared = benchPlugin.local("shared", { version: 1, params: { thing: ThingId }, members: { title: str() } });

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
 * The remote device's merged members and ticks as a plain kind: the implementing kind's holder's like-for-like control
 * (the same granted members, built the same way, its address in the same store; no interface).
 */
const DeviceTwin = benchPlugin.thing("device-twin", {
	version: 1,
	makers: "people",
	state: { status: oneOf("ready", "unavailable"), address: str() },
	methods: { setAddress: method(Address), doUse: method(undefined, str()) },
	ticks: {
		use: { label: LABEL, for: "people", gives: ["doUse"] },
		work: { label: LABEL, for: "agents" },
		edit: { label: LABEL, for: "people", gives: ["address", "setAddress"] },
	},
	defaultTicks: { everyone: ["use"], agents: ["work"] },
});

/** The twin's plugin: `implement` as the remote device's (`test/devices.ts`), its address in the remote store. */
const TWIN = {
	name: "bench-twin",
	facet: defineFacet((host) =>
		thingServer(host, DeviceTwin, {
			implement: ({ thing, self }) => {
				const store = self.get(RemoteStore, {});
				const row = self.liveQuery(store.addresses.one, { thing }, { first: 1 });
				const address = self.derive([row], ([{ rows }]) => rows[0]?.host ?? "");
				return {
					status: constant("ready" as const),
					doUse: async () => `twin ${address.value} ${thing}`,
					address: () => address,
					setAddress: async ({ host: at }, ctx) => store.put({ thing, host: at }, ctx),
				};
			},
		}),
	),
};

/**
 * A session's shape (target §8, §9): a leaf with its named agent party, made with one fixed board (as a session with
 * its agent thing), in its own commit.
 */
const BenchSession = benchPlugin.workspace("session", {
	leaf: true,
	agent: true,
	makers: "anyone",
	input: obj({}),
});

/**
 * The same shape, its `making` naming no thing: both sides pay the workspace's `making` and its job, so what the
 * fixed board adds to the commit is the difference.
 */
const BenchBareSession = benchPlugin.workspace("bare-session", {
	leaf: true,
	agent: true,
	makers: "anyone",
	input: obj({}),
});

/** A further workspace kind, installed while the bench measures a workspace kind registering. */
const BenchArea = benchPlugin.workspace("area", {
	leaf: false,
	makers: "anyone",
	input: obj({}),
});

/** The session kinds' server side: a session's `making` names its fixed board; the bare one's names none. */
const sessionFacet = defineFacet((host) => {
	workspaceServer(host, BenchSession, {
		making: async () => ({ things: [{ kind: Board, name: "seed", input: {}, fixed: true }] }),
	});
	workspaceServer(host, BenchBareSession, { making: async () => ({ things: [] }) });
});

/** The further workspace kind's plugin (`installed: false`: as after its removal). */
const areaFacetOf = (installed: boolean) =>
	defineFacet((host) => {
		if (installed) workspaceServer(host, BenchArea, {});
	});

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
	const plugins = [
		things,
		RUNTIME,
		BOARD,
		signOutsStub().plugin,
		{ name: "bench", facet: bareFacet },
		{ name: "bench-sessions", facet: sessionFacet },
	];
	await host.load(plugins, context);
	let s = await host.get(ThingsStore, {}, context);
	const pi = (await s.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	return {
		name: "p4",
		host,
		contract: Board.contract,
		boardPlugin: BOARD_PLUGIN,
		pi,
		space: (name, parent, by) =>
			s.makeWorkspace(
				{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: parent, name, input: {}, by },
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
			const gives = await host.get(Gives, { workspace, callerKey: caller }, context);
			// The answers are keyed by thing id: `Object.entries` gives the keys back as text.
			const boards = Object.entries(gives.answers.value)
				.filter(([, answer]) => answer.kind === Board.name)
				.map(([thing]) => thing as ThingId);
			gives.release();
			return boards;
		},
		owner: async () => (await s.machineOwner({}, context)).person,
		picker: (workspace, person) => pickerOffered(host, workspace, person),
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
		area: async (installed) => {
			const report = await host.reload([...plugins, { name: "bench-area", facet: areaFacetOf(installed) }], context);
			// The things plugin stays, and so does `s` (as for the devices).
			if (report.failed.length > 0) throw new Error("the reload failed", { cause: report.failed[0]!.error });
		},
		close: async () => {
			await host.close(context);
			await store.close(context);
		},
	};
}

/** A holder of S2: its principal, where it holds, what. */
type Holder = { readonly principal: P4Principal; readonly workspace: WorkspaceId; readonly things: ThingId[] };

/** S2 written through the side's store; who holds what. */
async function seed(side: BenchSide) {
	const { pi } = side;
	const piThings: ThingId[] = [];
	for (let i = 0; i < 30; i++) piThings.push(await side.board(pi, BY));
	const persons: PersonId[] = [];
	for (let i = 0; i < 50; i++) persons.push(await side.person(`p${i}`, BY));
	const groups: GroupId[] = [];
	for (let i = 0; i < 10; i++) {
		const group = await side.group(`g${i}`, { kind: "people" }, false);
		groups.push(group);
		for (let j = 0; j < 10; j++) await side.addToGroup(group, persons[(i * 5 + j) % 50]!, BY);
	}
	const org = await side.space("Org", pi, BY);
	const sessions: { id: SessionId; team: number; things: ThingId[] }[] = [];
	for (let team = 0; team < 5; team++) {
		const t = await side.space(`team${team}`, org, BY);
		for (let i = 0; i < 3; i++) await side.board(t, BY);
		for (const group of [groups[2 * team]!, groups[2 * team + 1]!])
			await side.putParty(t, { kind: "group", group }, BY);
		for (let project = 0; project < 4; project++) {
			const p = await side.space(`project${project}`, t, BY);
			for (let i = 0; i < 2; i++) await side.board(p, BY);
			for (let n = 0; n < 100; n++) {
				const id = sessionOf(await side.space(`s${n}`, p, BY));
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
			things: await side.boards(session.id, callerKeyOf({ kind: "agent", session: session.id })),
		});
	}
	for (let i = 0; i < 30; i++) {
		const session = sessions[(i * 67) % sessions.length]!;
		const person = persons[(session.team * 10 + (i % 10)) % 50]!;
		holders.push({
			principal: { kind: "person", person: person, name: "p" },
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

/** How many parties p4's picker (`PickerList`) offers `person` in `workspace`: held from a client, whole. */
async function pickerOffered(server: Host<P4Principal>, workspace: WorkspaceId, person: PersonId): Promise<number> {
	const client = await clientOf(server, { kind: "person", person: person, name: person });
	const ref = client.hold(PickerList, { workspace, purpose: "people" }, context);
	const watch = await ref.list.watch(context);
	watch.start(async () => {});
	await until(ref.list, (list) => list !== undefined, context);
	const offered = ref.list.value.rows.length;
	await watch.stop();
	ref.release();
	await client.close(context);
	return offered;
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
	const side = await p4Side(telemetry);
	const { holders, piThings, sessions, persons, groups } = await seed(side);
	await side.reloadThings();
	const server = side.host;
	const clients: Host<P4Principal>[] = [];
	for (const { principal } of holders) clients.push(await clientOf(server, principal));
	const contract = which === "p4-baseline" ? Bare.contract : side.contract;
	const result: Samples = {};
	const before = await heap();
	const reads = counted("@earendil-works/p4-things.access.reads");
	const t0 = performance.now();
	const held: { principal: P4Principal; thing: ThingId; ref: Reference<typeof Board.contract> }[] = [];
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
	if (recorder !== undefined) result.coldReads = counted("@earendil-works/p4-things.access.reads") - reads;
	if (which !== "p4-baseline")
		Object.assign(result, await changes(side, contract, held, piThings, sessions, persons, counted));
	if (which !== "p4-baseline") Object.assign(result, await people(side, groups, sessions, held, counted));
	// The implementing kind's rows are heap and times only: never with the recorder, which keeps a record per add (the
	// 400 uninstalls and reinstalls rebuild 100 holders each, a false leak of gigabytes there).
	if (recorder === undefined) {
		Object.assign(result, await implementingHolds(side, side.devices, sessions));
		Object.assign(result, await kindReinstall(side, side.devices, sessions));
	}
	for (const { ref } of held) ref.release();
	for (const client of clients) await client.close(context);
	await side.close();
	// Counted work exists only in a recorded run: a no-op run prints none of it.
	console.log(
		JSON.stringify(
			Object.fromEntries(
				Object.entries(result).filter(([, value]) => ![value].flat().some((each) => Number.isNaN(each))),
			),
		),
	);
}

/**
 * The changes, timed (medians of 10 or 20): root, leaf, a made workspace, a cut, a cleanup, a rename and a link.
 */
async function changes(
	side: BenchSide,
	contract: Contract,
	held: readonly { principal: P4Principal; thing: ThingId; ref: Reference<typeof Board.contract> }[],
	piThings: readonly ThingId[],
	sessions: readonly { id: SessionId; things: ThingId[] }[],
	persons: readonly PersonId[],
	counted: (name: string) => number,
): Promise<Samples> {
	const plugin: Source = { kind: "plugin", plugin: side.boardPlugin };
	const { pi } = side;
	const timed = async (
		source: Source,
		grant: TickInput,
		holders: readonly Reference<typeof Board.contract>[],
		done: (ref: Reference<typeof Board.contract>) => boolean,
	) => {
		const marks = [
			"@earendil-works/p4-things.store.wait",
			"@earendil-works/p4-things.store.commit",
			thingsPlugin.id("world-flush"),
		].map(counted);
		const start = performance.now();
		await side.setTicks(source, [grant]);
		const write = performance.now() - start;
		for (const ref of holders) await until(ref.state, (state) => state.kind === "live" && done(ref), context);
		const last = performance.now() - start;
		const [wait, commit, adopt] = [
			"@earendil-works/p4-things.store.wait",
			"@earendil-works/p4-things.store.commit",
			thingsPlugin.id("world-flush"),
		].map((name, i) => counted(name) - marks[i]!);
		return { write, last, wait: wait!, commit: commit!, adopt: adopt! };
	};
	const medians = (prefix: string, runs: readonly Record<string, number>[]) =>
		Object.fromEntries(
			Object.keys(runs[0]!).map((key) => [
				`${prefix}${key[0]!.toUpperCase()}${key.slice(1)}Ms`,
				runs.map((run) => run[key]!),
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
		const mine = await side.boards(session.id, callerKeyOf({ kind: "agent", session: session.id }));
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
		const share: CleanupSource = { kind: "thing", thing: ids.thing(`share-${round}`) };
		const group = await side.group("guests", { kind: "thing", thing: ids.thing(`share-${round}`) }, true);
		await side.putParty(project, { kind: "group", group }, share);
		for (let i = 0; i < 50; i++) await side.addToGroup(group, await side.person(`guest ${i}`, share), share);
		const d0 = performance.now();
		await side.deleteEverythingFrom(share);
		cleanups.push(performance.now() - d0);
	}
	const result: Samples = {
		rootHolders: affected.length,
		...medians("root", roots),
		...medians("leaf", leaves),
		workerQuestionMs: questions,
		workerHoldsMs: starts,
		madeWorkspaceMs: made,
		removalCutMs: cuts,
		cleanup50Ms: cleanups,
	};
	Object.assign(result, await renameAndLink(side, contract, sessions, counted));
	Object.assign(result, await workspaceRows(side, side.area, sessions, persons, counted));
	return result;
}

/**
 * The people rows: the picker of a person put into Pi and the owner's (medians of 10, with how many they offer), and a
 * leaf commit reaching its holder while that person holds 15 groups (the 10 put into the teams, 5 put nowhere), each a
 * group view the commit may ask.
 */
async function people(
	side: BenchSide,
	groups: readonly GroupId[],
	sessions: readonly { id: SessionId; things: ThingId[] }[],
	held: readonly { principal: P4Principal; thing: ThingId; ref: Reference<typeof Board.contract> }[],
	counted: (name: string) => number,
): Promise<Samples> {
	const { pi } = side;
	const pia = await side.person("Pia", BY);
	await side.putParty(pi, { kind: "person", person: pia }, BY);
	// The picker is a Manage people holder's (p4's list admits no one else).
	await side.setTicks(BY, [
		{ workspace: pi, thing: pi, party: { kind: "person", person: pia }, tick: "managePeople", gives: true },
	]);
	const owner = await side.owner();
	const pickers = async (person: PersonId) => {
		const times: number[] = [];
		let offered = 0;
		for (let round = 0; round < 10; round++) {
			const t0 = performance.now();
			offered = await side.picker(pi, person);
			times.push(performance.now() - t0);
		}
		return { ms: times, offered };
	};
	const person = await pickers(pia);
	const owners = await pickers(owner);
	// Pia holds 15 groups: the 10 put into the teams (she sees them, present in Pi) and 5 put nowhere (denied).
	const nowhere: string[] = [];
	for (let i = 0; i < 5; i++) nowhere.push(await side.group(`nowhere${i}`, { kind: "people" }, false));
	const client = await clientOf(side.host, { kind: "person", person: pia, name: "Pia" });
	const attachReads = counted("@earendil-works/p4-things.access.reads");
	const attachRows = counted("@earendil-works/p4-things.access.rows");
	const a0 = performance.now();
	const refs = [...groups, ...nowhere].map((group) => client.hold(side.groupContract, { group } as never, context));
	for (const ref of refs) await until(ref.state, (state) => state.kind !== "loading", context);
	const groupsAttach = {
		ms: performance.now() - a0,
		reads: counted("@earendil-works/p4-things.access.reads") - attachReads,
		rows: counted("@earendil-works/p4-things.access.rows") - attachRows,
	};
	// Pia joins a group: each of her 15 views is looked at anew.
	const joined = await side.group("joined", { kind: "people" }, false);
	const joinReads = counted("@earendil-works/p4-things.access.reads");
	const joinRows = counted("@earendil-works/p4-things.access.rows");
	const j0 = performance.now();
	await side.addToGroup(joined, pia, BY);
	const groupJoin = {
		ms: performance.now() - j0,
		reads: counted("@earendil-works/p4-things.access.reads") - joinReads,
		rows: counted("@earendil-works/p4-things.access.rows") - joinRows,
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
		const watcher = await clientOf(side.host, { kind: "person", person: id, name: `watcher ${i}` });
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
async function bigGroup(side: BenchSide): Promise<Samples> {
	const group = await side.group("big", { kind: "people" }, false);
	for (let i = 0; i < 1000; i++) await side.addToGroup(group, await side.person(`member ${i}`, BY), BY);
	const owner = await side.owner();
	const client = await clientOf(side.host, { kind: "person", person: owner, name: "Owner" });
	const ref = client.hold(side.groupContract, { group } as never, context) as never as Reference<typeof Group>;
	const watch = await ref.members.watch(context);
	watch.start(async () => {});
	await until(ref.members, (members) => members !== undefined && members.rows.length > 0, context);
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
	return { memberAddedMs: times, memberAddedLoaded: loaded };
}

/**
 * Ten commits at session `leaf` (a tick of its first thing given to agents and taken back), each timed until that
 * thing's agent holder has the change: the median time, and the index's reads and rows per commit.
 */
async function leafCommits(
	side: BenchSide,
	leaf: { id: SessionId; things: ThingId[] },
	held: readonly { principal: P4Principal; thing: ThingId; ref: Reference<typeof Board.contract> }[],
	counted: (name: string) => number,
): Promise<{ ms: number[]; reads: number; rows: number }> {
	const holder = held.find(({ principal, thing }) => principal.kind === "worker" && thing === leaf.things[0])?.ref;
	const plugin: Source = { kind: "plugin", plugin: side.boardPlugin };
	const lasts: number[] = [];
	const reads = counted("@earendil-works/p4-things.access.reads");
	const rows = counted("@earendil-works/p4-things.access.rows");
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
		ms: lasts,
		reads: (counted("@earendil-works/p4-things.access.reads") - reads) / 10,
		rows: (counted("@earendil-works/p4-things.access.rows") - rows) / 10,
	};
}

/**
 * The heap per holder of a kind implementing an interface (ERNDL-1346): 1,000 session agents hold one remote
 * device (Work: its status and name), then, released, the same of its plain twin; each against the heap before it,
 * after a round of each to warm up.
 */
async function implementingHolds(
	side: BenchSide,
	devices: BenchSide["devices"],
	sessions: readonly { id: SessionId }[],
): Promise<Samples> {
	await devices("installed");
	const store = await side.host.get(ThingsStore, {}, context);
	const box = await store.make(
		{ kind: Remote.name, name: "box", workspace: side.pi, input: { address: { host: "box" } }, by: BY },
		context,
	);
	const twin = await store.make(
		{ kind: DeviceTwin.name, name: "twin", workspace: side.pi, input: {}, by: BY },
		context,
	);
	store.release();
	/** The heap per holder of `thing` of `contract`, 1,000 session agents each holding it live. */
	const perHolder = async (contract: Contract, thing: ThingId) => {
		const release = Promise.withResolvers<void>();
		const roots: Promise<unknown>[] = [];
		// The remote device records each build (`DEVICE_BUILDS`), the twin nothing: neither endpoint counts the record.
		DEVICE_BUILDS.length = 0;
		const before = await heap();
		for (const { id } of sessions.slice(0, 1000)) {
			const ready = Promise.withResolvers<void>();
			roots.push(
				side.host.root(
					async (ctx) => {
						const ref: Reference<typeof Remote.contract> = (await ctx.get(contract, {
							workspace: id,
							thing,
						} as ParamsOf<Contract>)) as never;
						await until(ref.status, (status) => status === "ready", ctx);
						if (ref.address !== undefined) throw new Error("a Work holder got the address");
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
	await perHolder(Remote.contract, box);
	await perHolder(DeviceTwin.contract, twin);
	const implementingHoldKiB = await perHolder(Remote.contract, box);
	const twinHoldKiB = await perHolder(DeviceTwin.contract, twin);
	return { implementingHoldKiB, twinHoldKiB, implementingHoldOverTwinKiB: implementingHoldKiB - twinHoldKiB };
}

/**
 * The workspace kinds' rows (p4, ERNDL-1246, ERNDL-1249), medians: a new session (a leaf kind with its agent party)
 * with its fixed board and one without fixed things, each to its commit; a team with 400 sessions below archived and
 * restored, to the commit and to the last of 100 session workers' `Workspace` holds denied (archived: no workspace of
 * anyone's) or let in again (restored), with the objects built meanwhile (the holders' again at each restore);
 * `Things.archivedOf` over the 2,000 sessions, cold and warm; the own answer per call at each depth; a workspace kind
 * installed and removed with those 100 holders offered it: to the last holder's `makes`, the views asked and the
 * objects built.
 */
async function workspaceRows(
	side: BenchSide,
	area: (installed: boolean) => Promise<void>,
	sessions: readonly { id: SessionId }[],
	persons: readonly PersonId[],
	counted: (name: string) => number,
): Promise<Samples> {
	const store = await side.host.get(ThingsStore, {}, context);
	const project = await side.parentOf(sessions[0]!.id);
	const team = await side.parentOf(project);
	const org = await side.parentOf(team);
	const by: Source = { kind: "person", person: persons[0]! };
	const commits: number[] = [];
	const bares: number[] = [];
	for (let round = 0; round < 20; round++) {
		for (const [kind, times] of [
			[BenchSession, commits],
			[BenchBareSession, bares],
		] as const) {
			const t0 = performance.now();
			const id = await store.makeWorkspace(
				{ kind: kind.name, workspace: project, name: "s", input: {}, by },
				context,
			);
			times.push(performance.now() - t0);
			await side.removeWorkspace(id);
		}
	}
	// 100 of the team's 400 sessions held by their workers, as `Workspace`, until released.
	const release = Promise.withResolvers<void>();
	const spaces: Reference<typeof Workspace>[] = [];
	const roots: Promise<unknown>[] = [];
	for (const { id } of sessions.slice(0, 400).filter((_, i) => i % 4 === 0)) {
		const ready = Promise.withResolvers<void>();
		roots.push(
			side.host.root(
				async (ctx) => {
					spaces.push(await ctx.get(Workspace, { workspace: id }));
					ready.resolve();
					await release.promise;
				},
				context,
				{ principal: { kind: "worker", session: id } },
			),
		);
		await ready.promise;
	}
	const archiveCommits: number[] = [];
	const archiveLasts: number[] = [];
	const attempts = counted("chord.objects.attempts");
	for (let round = 0; round < 10; round++) {
		const archived = round % 2 === 0;
		const t0 = performance.now();
		await store.setArchived({ parent: org, workspace: team, archived }, context);
		archiveCommits.push(performance.now() - t0);
		// Archived, the subtree is no workspace of anyone's: its holders are denied; restored, let in again.
		const state = archived ? "failed" : "live";
		for (const space of spaces) await until(space.state, (now) => now.kind === state, context);
		archiveLasts.push(performance.now() - t0);
	}
	const archiveAttempts = counted("chord.objects.attempts") - attempts;
	const things = await side.host.get(Things, {}, context);
	const ids = sessions.map(({ id }) => id);
	const c0 = performance.now();
	await things.archivedOf({ workspaces: ids }, context);
	const archivedOfColdMs = performance.now() - c0;
	const warm: number[] = [];
	for (let round = 0; round < 10; round++) {
		const w0 = performance.now();
		await things.archivedOf({ workspaces: ids }, context);
		warm.push(performance.now() - w0);
	}
	things.release();
	// The own answer at each depth (Org 1 to a session 4), warm: the access walk up the loaded path.
	const perDepth: Samples = {};
	for (const [depth, workspace] of [org, team, project, sessions[0]!.id].entries()) {
		await store.answerOf({ workspace, thing: workspace, callerKey: callerKeyOf({ kind: "server" }) }, context);
		const calls: number[] = [];
		for (let round = 0; round < 200; round++) {
			const a0 = performance.now();
			await store.answerOf({ workspace, thing: workspace, callerKey: callerKeyOf({ kind: "server" }) }, context);
			calls.push(performance.now() - a0);
		}
		perDepth[`ownAnswerDepth${depth + 1}Ms`] = calls;
	}
	// The held sessions' agents may make anything there: the workspace kind's install and removal change their `makes`.
	await side.setTicks(
		BY,
		sessions
			.slice(0, 400)
			.filter((_, i) => i % 4 === 0)
			.map(({ id }) => ({ workspace: id, thing: id, party: { kind: "agents" }, tick: MAKE_ANY, gives: true })),
	);
	const flips: number[] = [];
	const asked = counted(thingsPlugin.id("world-asks"));
	const flipAttempts = counted("chord.objects.attempts");
	for (let round = 0; round < 10; round++) {
		const installed = round % 2 === 0;
		const t0 = performance.now();
		await area(installed);
		for (const space of spaces) {
			// Held by a person present there: `present` gives `makes`.
			await until(space.makes!, (makes) => mayMake(makes, BenchArea) === installed, context);
		}
		flips.push(performance.now() - t0);
	}
	release.resolve();
	await Promise.all(roots);
	store.release();
	return {
		newSessionCommitMs: commits,
		newBareSessionCommitMs: bares,
		archiveHolders: spaces.length,
		archiveCommitMs: archiveCommits,
		archiveLastMs: archiveLasts,
		archiveAttempts,
		archivedOf2000ColdMs: archivedOfColdMs,
		archivedOf2000WarmMs: warm,
		...perDepth,
		workspaceKindFlipLastMs: flips,
		workspaceKindFlipAsked: (counted(thingsPlugin.id("world-asks")) - asked) / 10,
		workspaceKindFlipAttempts: (counted("chord.objects.attempts") - flipAttempts) / 10,
	};
}

/**
 * A kind implementing an interface uninstalled and reinstalled (ERNDL-1346): 100 session agents hold a remote
 * device (the kind that goes) and 100 the local one (another kind of the interface): the time until the last remote
 * holder loses it, then has it again; the re-admissions each way (each remote holder once, no local one); the heap
 * over 100 more rounds (after 100 to warm up), beside 100 pairs of plain reloads of the plugin (installed throughout).
 */
async function kindReinstall(
	side: BenchSide,
	devices: BenchSide["devices"],
	sessions: readonly { id: SessionId }[],
): Promise<Samples> {
	await devices("installed");
	const store = await side.host.get(ThingsStore, {}, context);
	const box = await store.make(
		{ kind: Remote.name, name: "box", workspace: side.pi, input: { address: { host: "box" } }, by: BY },
		context,
	);
	store.release();
	const one = await side.host.get(OneThing, { kind: Local.name }, context);
	const here = await until(one.thing, (thing) => thing !== "", context);
	one.release();
	const release = Promise.withResolvers<void>();
	const remote: Reference<typeof Remote.contract>[] = [];
	const roots: Promise<unknown>[] = [];
	for (const [i, { id }] of sessions.slice(0, 200).entries()) {
		const ready = Promise.withResolvers<void>();
		roots.push(
			side.host.root(
				async (ctx) => {
					if (i < 100) remote.push(await ctx.get(Remote.contract, { workspace: id, thing: box }));
					else await ctx.get(Local.contract, { workspace: id, thing: here });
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
		for (const ref of remote) await until(ref.state, (state) => (state.kind === "live") === installed, context);
		return { ms: performance.now() - t0, builds: [...DEVICE_BUILDS] };
	};
	const uninstall = await flip(false);
	const reinstall = await flip(true);
	const count = (builds: readonly string[], thing: string) => builds.filter((build) => build.endsWith(thing)).length;
	// Warmed first: a process's first rounds compile, optimize and size what every later round reuses (after 20 the
	// optimized code still landed in the measured rounds in some runs, as 9 KiB a round).
	for (let round = 0; round < 100; round++) {
		await flip(false);
		await flip(true);
	}
	// Neither endpoint counts the device kinds' build record (`flip` starts it anew; the last one is cleared here).
	DEVICE_BUILDS.length = 0;
	const before = await heap();
	for (let round = 0; round < 100; round++) {
		await flip(false);
		await flip(true);
	}
	DEVICE_BUILDS.length = 0;
	const heapPerRoundKiB = ((await heap()) - before) / 100;
	// What two plain reloads of the plugin keep by themselves (installed throughout, nobody re-admitted): the round's
	// own cost is the difference.
	const reloads = await heap();
	for (let round = 0; round < 200; round++) await devices("renewed");
	DEVICE_BUILDS.length = 0;
	const heapPerTwoReloadsKiB = ((await heap()) - reloads) / 100;
	release.resolve();
	await Promise.all(roots);
	return {
		kindUninstallLastMs: uninstall.ms,
		kindUninstallBuilds: count(uninstall.builds, box),
		kindUninstallOtherBuilds: count(uninstall.builds, here),
		kindReinstallLastMs: reinstall.ms,
		kindReinstallBuilds: count(reinstall.builds, box),
		kindReinstallOtherBuilds: count(reinstall.builds, here),
		kindRoundHeapKiB: heapPerRoundKiB,
		kindTwoReloadsHeapKiB: heapPerTwoReloadsKiB,
	};
}

/** A rename reaching 1,000 holders of one of Pi's things (as session agents), and a link elsewhere. */
async function renameAndLink(
	side: BenchSide,
	contract: Contract,
	sessions: readonly { id: SessionId }[],
	counted: (name: string) => number,
): Promise<Samples> {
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
	const reads = counted("@earendil-works/p4-things.access.reads");
	const r0 = performance.now();
	await side.rename(thing, "renamed");
	const renameWriteMs = performance.now() - r0;
	for (const ref of refs) await until(ref.name, (name) => name === "renamed", context);
	const renameLastMs = performance.now() - r0;
	const renameReads = counted("@earendil-works/p4-things.access.reads") - reads;
	release.resolve();
	await Promise.all(roots);
	const linkReads = counted("@earendil-works/p4-things.access.reads");
	const l0 = performance.now();
	await side.link(sessions[1]!.id, thing);
	const linkElsewhereMs = performance.now() - l0;
	const linkElsewhereReads = counted("@earendil-works/p4-things.access.reads") - linkReads;
	// Linked in 1,000 sessions more, then linked by the owner (a person: linking's check runs) into one more.
	for (const { id } of sessions.slice(2, 1002)) await side.link(id, thing);
	const owner: Caller = { kind: "person", person: await side.owner() };
	const checkedRows = counted("@earendil-works/p4-things.access.rows");
	const c0 = performance.now();
	await side.link(sessions[1002]!.id, thing, owner);
	const linkCheckedMs = performance.now() - c0;
	return {
		renameHolders: refs.length,
		renameWriteMs,
		renameLastMs,
		renameReads,
		linkElsewhereMs,
		linkElsewhereReads,
		linkCheckedMs,
		linkCheckedRows: counted("@earendil-works/p4-things.access.rows") - checkedRows,
	};
}

// The entry, last: the declarations above are made before it runs.
const { side, telemetry } = parseArgs({ options: { side: { type: "string" }, telemetry: { type: "string" } } }).values;
if (side === undefined) await drive();
else await measure(side as SideName, telemetry === "recorded" ? "recorded" : "none");
