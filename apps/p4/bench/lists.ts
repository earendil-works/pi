// The World's whole lists (ERNDL-1410; target §8 "Inert ancestors", §14 "Lists: finding things"): `Workspace.children`
// read whole. Measured: one large level (10,000 children of one workspace, 300 in a quick run) held by one person, its
// first value and the heap the open level holds (after full collections), and one child made until the last of 30
// watchers shows it; the same level as sessions under a stream of facts updates (one report per running session, 50
// and 500 running), the updates a watched level absorbs per second, the time from a publication to its watcher's
// value and the heap each update allocates; a viewer's paths to presence at the proof's team of 50 (a member of 20
// sessions across 10 projects), built at their first inert hold and built again by a role given; and the coding rail's
// tree at team 50 (Coding, a project, its sessions: the levels a member expands), their first values and heap; and a
// person renamed while 30 Share lists show them (ERNDL-1273: each patched by key), the commit's time and heap. Run
// from apps/p4 with Node 26, through heavy.sh bench:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/lists.ts

import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import {
	type ChildRow,
	BACKGROUND_CONTEXT as context,
	type ListOf,
	type P4Principal,
	ShareList,
	type ThingId,
	until,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../plugins/things/contract.server.ts";
import type { Source } from "../plugins/things/contract.ts";
import { NO_PARENT } from "../plugins/things/tables.ts";
import { TestArea, TestLeaf } from "../plugins/things/test/kinds.ts";
import { world } from "../plugins/things/test/world.ts";
import { Workspace } from "../plugins/things/workspace.ts";
import { benchResults } from "./support/result.ts";
import { plantTeam } from "./support/team.ts";

const results = benchResults("lists");
const LEVEL = results.runs(10_000, 300);
const ROUNDS = results.runs(5, 2);
const WATCHERS = 30;
const BY: Source = { kind: "plugin", plugin: ids.plugin("bench") };

// The heap is read after full collections, as `bench:compare` runs the bench without flags.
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

const w = await world(context, [], { recording: "none" });
const store = await w.host.get(ThingsStore, {}, context);
const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
const make = (parent: WorkspaceId, name: string, kind = TestArea.name) =>
	store.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, context);

/** A person put into each of `where`: their principal. */
async function person(name: string, ...where: readonly WorkspaceId[]): Promise<P4Principal> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	for (const at of where)
		await store.setRole(
			{ workspace: at, party: { kind: "person", person: id }, role: "editor", source: BY, by: BY },
			context,
		);
	return { kind: "person", person: id, name };
}

/** Runs `fn` as `principal` with `at`'s children watched (the level expanded), once its first value is in. */
function expanded<T>(
	principal: P4Principal,
	at: WorkspaceId,
	fn: (children: Watchable<ListOf<ChildRow>>) => Promise<T>,
): Promise<T> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(Workspace, { workspace: at });
			(await ref.children.watch(ctx)).start(async () => {});
			await until(ref.children, (list) => list !== undefined, ctx);
			return fn(ref.children);
		},
		context,
		{ principal },
	);
}

// One large level: its children made, a member present there.
const level = await make(pi, "Level");
for (let i = 0; i < LEVEL; i++) await make(level, `c${String(i).padStart(5, "0")}`, TestLeaf.name);
const reader = await person("Reader", level);
const firsts: number[] = [];
const held: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	const before = await heap();
	const started = performance.now();
	await expanded(reader, level, async (children) => {
		firsts.push(performance.now() - started);
		held.push((await heap()) - before);
		if (children.value.rows.length !== LEVEL) throw new Error(`lists: ${children.value.rows.length} children`);
	});
}
results.time("a large level: its first value, whole", firsts);
results.memory("a large level: the heap one open level holds", held);

// The same level watched by 30 persons: one child made, until the last of them shows it.
const watchers: P4Principal[] = [];
for (let i = 0; i < WATCHERS; i++) watchers.push(await person(`Watcher ${i}`, level));
const diffs: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	const name = `new ${round}`;
	let release: () => void = () => {};
	const go = new Promise<void>((resolve) => {
		release = resolve;
	});
	const ready: Promise<void>[] = [];
	const shown = watchers.map((watcher) => {
		let opened: () => void = () => {};
		ready.push(
			new Promise((resolve) => {
				opened = resolve;
			}),
		);
		return expanded(watcher, level, async (children) => {
			opened();
			await go;
			await until(children, (list) => list.rows.some((row) => row.name === name), context);
		});
	});
	await Promise.all(ready);
	const started = performance.now();
	release();
	await make(level, name, TestLeaf.name);
	await Promise.all(shown);
	diffs.push(performance.now() - started);
}
results.time("a large level: one child made, until the last of 30 watchers shows it", diffs);

// A stream of facts updates on the watched level of sessions: one report per running session.
const sessions = (await store.workspaces.children.page({ parent: level }, LEVEL, context)).items.map(
	({ workspace }) => workspace,
);
for (const running of [50, 500]) {
	const reports = sessions.slice(0, Math.min(running, sessions.length));
	await expanded(reader, level, async () => {
		const before = process.memoryUsage().heapUsed;
		const started = performance.now();
		for (const [i, row] of reports.entries())
			await store.setFacts({ row, kind: TestLeaf.name, touchedAt: ids.epochMs(10_000 + i) }, context);
		const elapsed = performance.now() - started;
		const allocated = Math.max(0, process.memoryUsage().heapUsed - before);
		results.opsPerSecond(`a level of sessions, ${running} running: facts updates absorbed`, [
			(reports.length / elapsed) * 1000,
		]);
		results.time(`a level of sessions, ${running} running: a publication until its watcher's value`, [
			elapsed / reports.length,
		]);
		results.perOperation(`a level of sessions, ${running} running: heap allocated per update`, [
			allocated / reports.length,
		]);
	});
}

// A viewer's paths to presence at team 50: a member of 20 sessions across 10 projects, inert at Coding.
const {
	coding,
	projects,
	sessions: guestSessions,
} = await plantTeam(store, pi, { sessionKind: TestLeaf.name, by: BY }, context);
const kim = await person("Kim", ...guestSessions.filter((_, i) => i % 10 === 0));
if (kim.kind !== "person") throw new Error("lists: Kim is a person");
const builds: number[] = [];
const rebuilds: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	const started = performance.now();
	await expanded(kim, coding, async () => {
		builds.push(performance.now() - started);
		const extra = await make(projects[(round + 1) % projects.length]!, `late ${round}`, TestLeaf.name);
		// The put-in answers once its commit was followed: her paths built again inside it.
		const put = performance.now();
		await store.setRole(
			{ workspace: extra, party: { kind: "person", person: kim.person }, role: "editor", source: BY, by: BY },
			context,
		);
		rebuilds.push(performance.now() - put);
	});
}
results.time("paths to presence, team 50: built at the first inert hold (Coding's children)", builds);
results.time("paths to presence, team 50: a put-in, built again", rebuilds);

// The coding rail at team 50: Coding, a project and its sessions expanded by a member present in Coding.
const leo = await person("Leo", coding);
const rails: number[] = [];
const railHeap: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	const before = await heap();
	const started = performance.now();
	await expanded(leo, coding, () =>
		expanded(leo, projects[0]!, async () => {
			rails.push(performance.now() - started);
			railHeap.push((await heap()) - before);
		}),
	);
}
results.time("the coding rail, team 50: Coding and a project expanded, first values", rails);
results.memory("the coding rail, team 50: the heap its open levels hold", railHeap);

// A person renamed at team 50 (ERNDL-1273): a teammate present in three projects, each project's people held whole by
// 10 teammates; the rename answers once its commit was followed, each list showing the person patched by key.
const shownIn = projects.slice(0, 3);
const renamed = await person("Renamed", ...shownIn);
if (renamed.kind !== "person") throw new Error("lists: a person");
const holders: P4Principal[] = [];
for (let i = 0; i < 10; i++) holders.push(await person(`Holder ${i}`, ...shownIn));
const renames: number[] = [];
const renameHeap: number[] = [];
const opened: Promise<void>[] = [];
const watching = holders.flatMap((holder) =>
	shownIn.map((workspace) => {
		let open: () => void = () => {};
		opened.push(
			new Promise((resolve) => {
				open = resolve;
			}),
		);
		return w.host.root(
			async (ctx) => {
				const people = await ctx.get(ShareList, { workspace, thing: "" as ThingId });
				(await people.list.watch(ctx)).start(async () => {});
				await until(people.list, (list) => list !== undefined, ctx);
				open();
				await until(people.list, (list) => list.rows.some((row) => row.name === `renamed ${ROUNDS - 1}`), ctx);
			},
			context,
			{ principal: holder },
		);
	}),
);
await Promise.all(opened);
for (let round = 0; round < ROUNDS; round++) {
	const before = await heap();
	const started = performance.now();
	await store.renamePerson({ person: renamed.person, name: `renamed ${round}` }, context);
	renames.push(performance.now() - started);
	renameHeap.push((await heap()) - before);
}
await Promise.all(watching);
results.time("a person renamed, team 50: the commit followed, 30 open people lists patched", renames);
results.memory("a person renamed, team 50: the heap after", renameHeap);
await w.close(context);
await results.write();
