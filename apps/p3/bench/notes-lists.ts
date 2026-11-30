// What a notebook's lists cost (Chord's lists, ERNDL-1177, D61): each caller of a notebook holds its own Chord list of
// the notes (`first` 50). A writer (a person of its own, whose list shows every note) adds the seed notes; then
// `holders` persons open the notebook, each watching its list (a listener started, every frame drained), and the first
// of them loads `depth` notes with Older. Three passes, each its own process:
// - `timing`, without the telemetry recorder: one note added (in front of every list), one loaded note edited (it
//   moves to the top), one loaded note removed, 30 each: the write's own time (the store refreshes every list before
//   the commit returns), the first sampled write apart, then median, min and max, and serial writes per second. Also
//   the `more`s that loaded the depth (each a new depth step on the way to it; the last five), and the bytes per note
//   to an agent watching a notebook over a link, received and sent apart.
// - `memory`, without the recorder: the heap after GC and the process's USS (private pages: server and holders are one
//   process), before the holders open the notebook, with their lists open at their depth (frames drained), and after
//   the 90 writes; KiB, per holder and in all.
// - `work`, with the recorder: the counted work per write (query runs, keyed lookups, rows read).
// A heap reading, and the final wire count, settle first for 50 ms, so finalizers, pending callbacks and the link's
// last messages run (a measurement method, not a wait for an event).
// Run from apps/p3 with Node 26; for A/B, copy this file and the things plugin's test harness (`world.ts`,
// `kind-server.ts`: the `recording` option) into a worktree of the base and run both, alternating:
//   node --expose-gc --conditions=source --disable-warning=ExperimentalWarning bench/notes-lists.ts timing|memory|work [holders] [depth]

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	memoryLinkPair,
	type P3Principal,
	until,
} from "@earendil-works/p3/v1";
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { Notes, NotesKind } from "../plugins/notes/kind.ts";
import notesServer from "../plugins/notes/server.ts";
import { kindServer } from "../plugins/things/test/kind-server.ts";

const pass = process.argv[2] ?? "timing";
const holders = Number(process.argv[3] ?? 10);
const depth = Number(process.argv[4] ?? 50);
const ROUNDS = 30;
const gc = (globalThis as { gc?: () => void }).gc!;
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
const quantiles = (xs: readonly number[]) => {
	const sorted = [...xs].sort((a, b) => a - b);
	return {
		median: +sorted[Math.floor(sorted.length / 2)]!.toFixed(3),
		min: +sorted[0]!.toFixed(3),
		max: +sorted.at(-1)!.toFixed(3),
	};
};

const root = fileURLToPath(new URL("../plugins/notes/", import.meta.url));
const n = await kindServer(
	{ name: "@earendil-works/p3-notes", root, server: notesServer },
	NotesKind,
	context,
	[],
	pass === "work" ? "recorded" : "none",
);

/** The heap after GC and the process's private pages, in KiB, settled. */
const memory = async (): Promise<{ heap: number; uss: number }> => {
	await settle();
	gc();
	gc();
	const rollup = readFileSync("/proc/self/smaps_rollup", "utf8");
	const kib = (field: string) => Number(new RegExp(`^${field}:\\s+(\\d+) kB`, "m").exec(rollup)![1]);
	return { heap: process.memoryUsage().heapUsed / 1024, uss: kib("Private_Clean") + kib("Private_Dirty") };
};

const persons = [];
for (let i = 0; i < holders; i++) persons.push(await n.person(`p${i}`));
const thing = await n.thingIn(n.pi);
const writing = await n.holders([await n.person("writer")], n.pi, thing);
const [writer] = writing.held;
const add = (text: string) => writer!.ref.add!({ text }, writer!.ctx);
for (let i = 0; i < depth + 10; i++) await add(`seed ${i} ${"x".repeat(100)}`);

const beforeLists = await memory();
const held = await n.holders(persons, n.pi, thing);
// Each holder watches its list as a screen does: its listener takes every frame.
for (const { ref, ctx } of held.held) (await ref.list.watch(ctx)).start(async () => {});
const [deep] = held.held;
const mores: number[] = [];
while (deep!.ref.list.value.rows.length < depth) {
	const started = performance.now();
	await deep!.ref.more(deep!.ctx);
	mores.push(performance.now() - started);
}
const withLists = await memory();

/** Times `write` ROUNDS times; with the recorder, counts its work per write instead: query runs, keyed lookups, rows. */
async function measured(what: string, write: (round: number) => Promise<unknown>) {
	const names = ["chord.query.runs", "chord.query.probes", "chord.query.rows"];
	const counted = pass === "work" ? names.map((name) => n.count(name)) : [];
	const times: number[] = [];
	const started = performance.now();
	for (let round = 0; round < ROUNDS; round++) {
		const at = performance.now();
		await write(round);
		times.push(performance.now() - at);
	}
	if (pass === "work") {
		const [runs, probes, rows] = names.map((name, at) => (n.count(name) - counted[at]!) / ROUNDS);
		return { what, runs, probes, rows };
	}
	const perSecond = Math.round(ROUNDS / ((performance.now() - started) / 1000));
	return { what, first: +times[0]!.toFixed(3), ...quantiles(times.slice(1)), perSecond };
}

const loaded = () => deep!.ref.list.value.rows;
const writes = [
	() => measured("add a note", (round) => add(`note ${round} ${"x".repeat(100)}`)),
	() =>
		measured("edit a loaded note", (round) => {
			const rows = loaded();
			return writer!.ref.edit!({ id: rows[rows.length >> 1]!.id, text: `edited ${round}` }, writer!.ctx);
		}),
	() =>
		measured("remove a loaded note", () => {
			const rows = loaded();
			return writer!.ref.remove!({ id: rows[rows.length >> 1]!.id }, writer!.ctx);
		}),
];
const results = [];
for (const write of writes) results.push(await write());

if (pass === "memory") {
	const afterWrites = await memory();
	const kib = (a: number, b: number) => Math.round(b - a);
	console.log(
		JSON.stringify({
			pass,
			holders,
			depth,
			deepRows: loaded().length,
			// KiB, settled after GC, no recorder: what opening the holders' lists added (all, and per holder), and what
			// the 90 writes left (net 0 notes: 30 added, 30 removed).
			heap: {
				listsKiB: kib(beforeLists.heap, withLists.heap),
				perHolderKiB: +((withLists.heap - beforeLists.heap) / holders).toFixed(1),
				afterWritesKiB: kib(withLists.heap, afterWrites.heap),
			},
			uss: {
				beforeKiB: Math.round(beforeLists.uss),
				listsKiB: kib(beforeLists.uss, withLists.uss),
				afterWritesKiB: kib(withLists.uss, afterWrites.uss),
			},
		}),
	);
} else if (pass === "work") {
	console.log(JSON.stringify({ pass, holders, depth, results }));
} else {
	// The bytes per note to the session's agent watching a notebook over a link, each direction apart.
	const telemetry = new InMemoryTelemetryContext();
	const client = createHost<P3Principal>({ telemetry, readyTimeout: 5000, onError: () => {} });
	await client.load([], context);
	const [up, down] = memoryLinkPair();
	n.host.accept(up, { principal: { kind: "worker", session: "s1" } }, context);
	client.connect(down, { principal: { kind: "server" } }, context);
	const s1 = await n.workspace("s1");
	const agentThing = await n.thingIn(s1);
	const agent = await client.get(Notes, { workspace: s1, thing: agentThing }, context);
	(await agent.list.watch(context)).start(async () => {});
	const author = await n.holders([persons[0]!], s1, agentThing);
	const bytes = (direction: string) =>
		telemetry
			.getMetrics()
			.filter((metric) => metric.name === "chord.link.bytes" && metric.attributes.direction === direction)
			.reduce((sum, metric) => sum + metric.value, 0);
	for (let i = 0; i < 60; i++) await author.held[0]!.ref.add!({ text: `seed ${i} ${"x".repeat(100)}` }, context);
	// Every seed delivered before counting (the agent's list opened on an empty notebook: it shows every note).
	await until(agent.list, (list) => list.rows[0]?.text.startsWith("seed 59") === true, context);
	const [received, sent] = [bytes("received"), bytes("sent")];
	for (let i = 0; i < 20; i++) await author.held[0]!.ref.add!({ text: `note ${i} ${"x".repeat(100)}` }, context);
	await until(agent.list, (list) => list.rows[0]?.text.startsWith("note 19") === true, context);
	await settle();
	console.log(
		JSON.stringify({
			pass,
			holders,
			depth,
			results,
			// Each a new depth step on the way to `depth` (the last five; none at a first page).
			moreSteps: mores.length === 0 ? null : quantiles(mores.slice(-5)),
			bytesPerNote: { received: (bytes("received") - received) / 20, sent: (bytes("sent") - sent) / 20 },
		}),
	);
	await author.release();
	await client.close(context);
}
await held.release();
await writing.release();
await n.close();
process.exit(0);
