// What a notebook's lists cost (Chord's lists, ERNDL-1177): each caller of a notebook holds its own Chord list of the
// notes (`first` 50). Holders hold one notebook; the first of them loads `depth` notes (Older until then). Then, each 30
// times, one note added (in front of every list), one loaded note edited (it moves to the top), one loaded note
// removed: the write's own time (the store refreshes every list before the commit returns; medians, min and max, the
// first apart) and its counted work (query runs, keyed lookups, rows read, per write). Also the `more`s on the way to
// the depth (the last five), the heap the writes leave the lists (after GC), and the bytes one note sends to an agent
// watching a notebook over a link (a client host, its own telemetry).
// Run from apps/p3 with Node 26 (A/B: run it in a worktree of origin/main too, alternating):
//   node --expose-gc --conditions=source --disable-warning=ExperimentalWarning bench/notes-lists.ts [holders] [depth]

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

const holders = Number(process.argv[2] ?? 10);
const depth = Number(process.argv[3] ?? 50);
const ROUNDS = 30;
const gc = (globalThis as { gc?: () => void }).gc!;
const heap = (): number => {
	gc();
	gc();
	return process.memoryUsage().heapUsed;
};
const quantiles = (xs: readonly number[]) => {
	const sorted = [...xs].sort((a, b) => a - b);
	return {
		median: +sorted[Math.floor(sorted.length / 2)]!.toFixed(3),
		min: +sorted[0]!.toFixed(3),
		max: +sorted.at(-1)!.toFixed(3),
	};
};

const root = fileURLToPath(new URL("../plugins/notes/", import.meta.url));
const n = await kindServer({ name: "@earendil-works/p3-notes", root, server: notesServer }, NotesKind, context);
const persons = [];
for (let i = 0; i < holders; i++) persons.push(await n.person(`p${i}`));
const thing = await n.thingIn(n.pi);
// The writer: a person of its own (a caller's object has one list). The holders' lists open once the notebook has its
// notes: each its first page.
const writing = await n.holders([await n.person("writer")], n.pi, thing);
const [writer] = writing.held;
const add = (text: string) => writer!.ref.add!({ text }, writer!.ctx);
for (let i = 0; i < depth + 10; i++) await add(`seed ${i} ${"x".repeat(100)}`);
const held = await n.holders(persons, n.pi, thing);
for (const { ref, ctx } of held.held) await ref.list.watch(ctx);
// The first holder loads to the depth with `more`, each timed: the last ones are at the depth.
const [deep] = held.held;
const mores: number[] = [];
while (deep!.ref.list.value.rows.length < depth) {
	const started = performance.now();
	await deep!.ref.more(deep!.ctx);
	mores.push(performance.now() - started);
}

/** Times `write` ROUNDS times and counts its work: query runs, keyed lookups, rows read, per write. */
async function timed(what: string, write: (round: number) => Promise<unknown>) {
	const counted = ["chord.query.runs", "chord.query.probes", "chord.query.rows"].map((name) => n.count(name));
	const times: number[] = [];
	for (let round = 0; round < ROUNDS; round++) {
		const started = performance.now();
		await write(round);
		times.push(performance.now() - started);
	}
	const [runs, probes, rows] = ["chord.query.runs", "chord.query.probes", "chord.query.rows"].map(
		(name, at) => (n.count(name) - counted[at]!) / ROUNDS,
	);
	return { what, cold: +times[0]!.toFixed(3), ...quantiles(times.slice(1)), runs, probes, rows };
}

const loaded = () => deep!.ref.list.value.rows;
const before = heap();
const results = [
	await timed("add a note", (round) => add(`note ${round} ${"x".repeat(100)}`)),
	await timed("edit a loaded note", (round) => {
		const rows = loaded();
		return writer!.ref.edit!({ id: rows[rows.length >> 1]!.id, text: `edited ${round}` }, writer!.ctx);
	}),
	await timed("remove a loaded note", () => {
		const rows = loaded();
		return writer!.ref.remove!({ id: rows[rows.length >> 1]!.id }, writer!.ctx);
	}),
];
const retainedKiB = Math.round((heap() - before) / 1024);

// The bytes one note sends to the session's agent watching the notebook over a link.
const telemetry = new InMemoryTelemetryContext();
const client = createHost<P3Principal>({ telemetry, readyTimeout: 5000, onError: () => {} });
await client.load([], context);
const [up, down] = memoryLinkPair();
n.host.accept(up, { principal: { kind: "worker", session: "s1" } }, context);
client.connect(down, { principal: { kind: "server" } }, context);
const s1 = await n.workspace("s1");
const agentThing = await n.thingIn(s1);
const agent = await client.get(Notes, { workspace: s1, thing: agentThing }, context);
await agent.list.watch(context);
const author = await n.holders([persons[0]!], s1, agentThing);
const received = () =>
	telemetry
		.getMetrics()
		.filter((metric) => metric.name === "chord.link.bytes")
		.reduce((sum, metric) => sum + metric.value, 0);
for (let i = 0; i < 60; i++) await author.held[0]!.ref.add!({ text: `seed ${i} ${"x".repeat(100)}` }, context);
// The agent's list opened on an empty notebook: it shows every note (Chord's rule D1, ERNDL-1177; pages before).
await until(agent.list, (list) => list.rows.length >= 50, context);
const bytesBefore = received();
for (let i = 0; i < 20; i++) await author.held[0]!.ref.add!({ text: `note ${i} ${"x".repeat(100)}` }, context);
await until(agent.list, (list) => list.rows[0]?.text.startsWith("note 19") === true, context);
await new Promise((resolve) => setTimeout(resolve, 200));
const bytesPerNote = Math.round((received() - bytesBefore) / 20);

console.log(
	JSON.stringify({
		holders,
		depth,
		results,
		// The last five on the way to the depth (none at the first page).
		moreAtDepth: mores.length === 0 ? null : quantiles(mores.slice(-5)),
		retainedKiB,
		bytesPerNote,
	}),
);
await author.release();
await held.release();
await writing.release();
await client.close(context);
await n.close();
process.exit(0);
