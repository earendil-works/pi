// The World alone on the things store's tables, for its own tests: a probe object of its own (no store, no kinds'
// plugins) opens the things tables, caches them and makes a World over them with the test's kinds and marks; the
// tests write rows straight into the tables (one commit each, followed by the World as the store's are), and may make a
// fresh World over the same caches (a view built from scratch: the oracle of the views' upkeep), and archive and restore
// through the store's own archive writes.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type EpochMs,
	foldName,
	type KindName,
	type Mark,
	method,
	NO_TIME,
	openStore,
	type Party,
	type PiRoamPrincipal,
	plugin,
	prefix,
	type Role,
	replacePrefix,
	type Selection,
	Server,
	type StoreSelf,
	type SummaryDeclaration,
	sqliteBackend,
	type TableItem,
	type ThingId,
	type ThingOrWorkspaceId,
	type Tx,
	type WorkspaceId,
	type WorkspaceKind,
	type WorkspacePath,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { ArchiveWrites } from "../../src/things/archive.ts";
import { archivedRows } from "../../src/things/archived-lists.ts";
import { type Caches, openCaches } from "../../src/things/caches.ts";
import { partyKey, sourceKey, THINGS_PLUGIN, WORKSPACE_KIND } from "../../src/things/contract.ts";
import { FormRecorder } from "../../src/things/kind-forms.ts";
import { type KindsOver, lookupOf } from "../../src/things/lookup.ts";
import { catalogOf, type MakeCatalog } from "../../src/things/makes.ts";
import { openPeopleTables } from "../../src/things/people.ts";
import { NO_LOCKS } from "../../src/things/policy-locks.ts";
import { Summaries } from "../../src/things/summaries.ts";
import {
	ArchiveClock,
	ElevationEnds,
	Elevations,
	HomeMark,
	KindForms,
	Marks,
	NO_PARENT,
	NO_REQUEST,
	Places,
	pathOf,
	Roles,
	Switches,
	type Tables,
	ThingRecords,
	Things,
	Workspaces,
} from "../../src/things/tables.ts";
import { WORKSPACE_ITEM } from "../../src/things/workspace.ts";
import { World, type WorldSources } from "../../src/things/world.ts";
import { FakeClock } from "./fake-clock.ts";
import { BOARD_PATH, Board, TestArea } from "./kinds.ts";
import { OPEN_POLICY, withFacts } from "./policies.ts";

const testNames = plugin("test");

/**
 * What a probe World reads: its kinds (over the ticks the store recorded for those it lacks), catalog and marks, and
 * the summaries the kinds declare (judged at its open).
 */
export type ProbeKinds = {
	readonly lookup: KindsOver;
	readonly catalog: MakeCatalog;
	readonly marks: ReadonlyMap<string, TableItem<Mark>>;
	/** The summaries the kinds declare, by kind. */
	readonly declared: ReadonlyMap<KindName, SummaryDeclaration | undefined>;
	/** The registered World views, by name: a test registers and removes them here, then tells the World. */
	readonly selections: Map<string, TableItem<Selection>>;
};

/**
 * The World's sources over probe kinds `read` and the probe's summaries in use; a kind the probe doesn't register is
 * read from its ticks recorded in `caches` (as the store's).
 */
function sourcesOf(
	read: ProbeKinds,
	summaries: Summaries,
	caches: Caches,
	archived: WorldSources["archived"],
	clock: FakeClock,
): WorldSources {
	const lookup = read.lookup((kind) => caches.forms.get({ kind })?.ticks);
	return {
		kinds: () => lookup,
		policy: () => OPEN_POLICY,
		catalog: () => read.catalog,
		marks: () => read.marks,
		summaries,
		selections: () => read.selections,
		verifiedGroupSource: () => false,
		archived,
		clock,
		machineOwner: () => PROBE_MACHINE_OWNER,
	};
}

/** The probe's machine's owner: a person no probe writes (it has no owner mark), so All people marks nobody so. */
const PROBE_MACHINE_OWNER = ids.person("probe-machine-owner");

/** The store's read of an archived list at its turn, over the probe's tables and `world`'s rules (as the store's). */
function readArchived(self: StoreSelf<PiRoamPrincipal>, t: Tables, world: () => World): WorldSources["archived"] {
	return (source, read) =>
		self.tx(async (tx) => {
			read.started();
			const found = await archivedRows(tx, t, world().listReads(), source);
			read.depends(found.depends);
			return found.rows;
		}, context);
}

/**
 * The probe's kinds: the board, the area (what a line is unless it names another) and `more` workspace kinds; `marks`
 * declared.
 */
export function probeKinds(more: readonly WorkspaceKind[] = [], marks: readonly Mark[] = []): ProbeKinds {
	const board = { plugin: BOARD_PATH, value: withFacts(Board.info) };
	return {
		lookup: lookupOf(
			new Map([
				[Board.name, board],
				[WORKSPACE_KIND, WORKSPACE_ITEM],
			]),
			new Map(),
			NO_LOCKS,
		),
		catalog: catalogOf(
			new Map([[Board.name, board]]),
			new Map([TestArea, ...more].map((kind) => [kind.name, { plugin: THINGS_PLUGIN, value: kind.info }] as const)),
			OPEN_POLICY,
		),
		marks: new Map(marks.map((mark) => [mark.name, { plugin: "test", value: mark }] as const)),
		declared: new Map([
			[Board.name, Board.info.summary],
			...[TestArea, ...more].map((kind) => [kind.name, kind.info.summary] as const),
		]),
		selections: new Map(),
	};
}

/** The probe object: its tables' owner (what the reference reads them by). */
const PROBE_OWNER = testNames.id("world-probe");

const Probe = testNames.local("world-probe", { version: 1, params: {}, members: { ready: method() } });

/** What the probe opened (one probe host at a time). */
let probed:
	| {
			readonly self: StoreSelf<PiRoamPrincipal>;
			readonly t: Tables;
			readonly caches: Caches;
			readonly world: World;
			readonly summaries: Summaries;
			readonly forms: FormRecorder;
	  }
	| undefined;

/** The kinds the next probe's World reads. */
let kinds: ProbeKinds = probeKinds();

/** The clock the next probe's World reads (its time windows). */
let clock = new FakeClock(0);

const probeFacet = defineFacet((host) => {
	host.serve(Probe, (_params, self) => {
		const t: Tables = {
			things: self.table(Things),
			workspaces: self.table(Workspaces),
			places: self.table(Places),
			records: self.table(ThingRecords),
			roles: self.table(Roles),
			elevations: self.table(Elevations),
			elevationEnds: self.table(ElevationEnds),
			switches: self.table(Switches),
			marks: self.table(Marks),
			kindForms: self.table(KindForms),
			archiveClock: self.table(ArchiveClock),
			home: self.table(HomeMark),
			...openPeopleTables(self),
		};
		const caches = openCaches(self, t);
		const read = kinds;
		const time = clock;
		const summaries = new Summaries(caches.forms);
		const forms = new FormRecorder(
			caches.forms,
			(kind) => summaries.followed(kind),
			(rows, ctx) =>
				self.tx(async (tx) => {
					for (const row of rows) tx.put(t.kindForms, row);
				}, ctx),
		);
		let opened: World | undefined;
		self.subscribeCommit((commit) => opened?.apply(commit));
		self.open(
			async (ctx) => {
				const declared = new Map<KindName, SummaryDeclaration>();
				for (const [kind, summary] of read.declared) if (summary !== undefined) declared.set(kind, summary);
				summaries.notify(declared, ctx);
				forms.record(new Map(), summaries.followedKinds(), ctx);
				opened = new World(
					caches,
					sourcesOf(
						read,
						summaries,
						caches,
						readArchived(self, t, () => opened!),
						time,
					),
					ctx,
				);
				probed = { self, t, caches, world: opened, summaries, forms };
				return opened;
			},
			(world) => world.close(),
		);
		return { ready: async () => null };
	});
});

/** A row's facts as the tree writes a new one's (made at 0). */
export const NO_FACTS = { touchedAt: ids.epochMs(0), attention: "none", summary: null, summaryVersion: 0 } as const;

/**
 * A probe host with its telemetry recorder: its World, a write helper, row writers, a fresh World's factory, and the
 * clock its Worlds read (at `now` to start with; the test moves it).
 */
export async function probe(t: TestContext, with_: ProbeKinds = probeKinds(), now = 0) {
	kinds = with_;
	clock = new FakeClock(now);
	const time = clock;
	const dir = await mkdtemp(join(tmpdir(), "pi-roam-world-probe-"));
	const file = join(dir, "probe.sqlite");
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(file)), context);
	const recorder = new InMemoryTelemetryContext();
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		store,
		telemetry: recorder,
		onError: (error) => console.error(error),
	});
	t.after(async () => {
		await host.close(context);
		await store.close(context);
		await rm(dir, { recursive: true, force: true });
	});
	const loaded = await host.load([{ name: "test-world-probe", facet: probeFacet }], context);
	assert.deepEqual(loaded.failed, []);
	await (await host.get(Probe, {}, context)).ready(context);
	const { self, t: tables, caches, world, summaries, forms } = probed!;
	const write = (fn: (tx: Tx) => void) => self.tx(async (tx) => fn(tx), context);
	const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
	const paths = new Map<WorkspaceId, readonly WorkspaceId[]>();
	const put = {
		line: (
			tx: Tx,
			workspace: WorkspaceId,
			parent: WorkspaceId = NO_PARENT,
			more: { kind?: KindName; private?: boolean } = {},
		) => {
			// Its parent's path as stored (a move rewrites it), else as put in this same write.
			const stored = caches.workspaces.get({ workspace: parent })?.pathText;
			const above = stored === undefined ? undefined : pathOf(stored);
			const path = [...(above ?? paths.get(parent) ?? []), workspace];
			paths.set(workspace, path);
			tx.put(tables.workspaces, {
				workspace,
				kind: more.kind ?? TestArea.name,
				name: workspace,
				sort: foldName(workspace),
				view: ids.view(""),
				opensApp: false,
				madeBy: by,
				madeByKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
				madeAt: ids.epochMs(0),
				parent,
				showsThings: true,
				private: more.private ?? false,
				archivedAt: ids.epochMs(0),
				// The path text as the tree writes it (its ids, each with a `/`).
				pathText: path.map((id) => `${id}/`).join("") as WorkspacePath,
				...NO_FACTS,
			});
		},
		/** `party`'s row at `at` (a workspace, or a thing), written by the test maker. */
		role: (tx: Tx, at: ThingOrWorkspaceId, party: Party, role: Role, extras: readonly string[] = []) =>
			tx.put(tables.roles, {
				at,
				partyKey: partyKey(party),
				party,
				role,
				extras: [...extras],
				source: by,
				sourceKey: sourceKey(by),
				by,
				byKey: sourceKey(by),
			}),
		/** `party`'s elevation at `at`, given by the test maker, until `until` (`NO_TIME` when left out). */
		elevation: (tx: Tx, at: WorkspaceId, party: Party, until: EpochMs = NO_TIME) =>
			tx.put(tables.elevations, {
				at,
				partyKey: partyKey(party),
				party,
				by,
				grantedAt: ids.epochMs(0),
				until,
				request: NO_REQUEST,
			}),
		board: (tx: Tx, thing: ThingId, workspace: WorkspaceId) => put.thing(tx, thing, workspace, Board.name),
		/** A thing of `kind` living at `workspace`, named by its id, made by the test maker. */
		thing: (tx: Tx, thing: ThingId, workspace: WorkspaceId, kind: KindName) => {
			tx.put(tables.things, {
				thing,
				kind,
				name: thing,
				view: ids.view(""),
				madeBy: by,
				madeByKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
				madeAt: ids.epochMs(0),
				fixed: false,
				...NO_FACTS,
			});
			tx.put(tables.places, { workspace, thing, kind });
		},
		/** Moves `workspace` to right below `to` as the store's move writes it: its parent, and every path text below. */
		move: (tx: Tx, workspace: WorkspaceId, to: WorkspaceId) => {
			const from = caches.workspaces.get({ workspace })!.pathText;
			const into = `${caches.workspaces.get({ workspace: to })!.pathText}${workspace}/` as WorkspacePath;
			tx.update(tables.workspaces, { workspace }, { parent: to });
			tx.updateWhere(
				tables.workspaces,
				(w) => prefix(w.pathText, from),
				(w) => ({ pathText: replacePrefix(w.pathText, from, into) }),
			);
		},
	};
	const count = (name: string) =>
		recorder
			.getMetrics()
			.filter((metric) => metric.name === name)
			.reduce((sum, metric) => sum + metric.value, 0);
	/** A World over the same caches, built afresh (nothing memoized): close it when done. */
	const fresh = () => {
		const made: World = new World(
			caches,
			sourcesOf(
				with_,
				summaries,
				caches,
				readArchived(self, tables, () => made),
				time,
			),
			context,
		);
		return made;
	};
	// The store's archive writes over the probe's tables: no make runs here, and a test names live targets (no check).
	const archives = new ArchiveWrites(tables, caches, () => false);
	/** Archives (`archived`) or restores `workspace` through `parent` as the store does, in one commit. */
	const archive = async (parent: WorkspaceId, workspace: WorkspaceId, archived: boolean) => {
		const changes = { archivedUnder: new Set<WorkspaceId>(), workspaceChanges: [] };
		const after = await self.tx(
			(tx) =>
				archived
					? archives
							.archive(
								tx,
								{ parent, workspace },
								undefined,
								() => {},
								() => {},
								changes,
							)
							.then(({ after }) => after)
					: archives
							.restore(tx, { parent, workspace }, undefined, () => {}, changes, clock.now())
							.then(({ after }) => after),
			context,
		);
		world.archivedChanged(changes.archivedUnder);
		return after;
	};
	return {
		world,
		self,
		write,
		put,
		tables,
		caches,
		count,
		fresh,
		archive,
		file,
		owner: PROBE_OWNER,
		summaries,
		forms,
		clock: time,
	};
}
