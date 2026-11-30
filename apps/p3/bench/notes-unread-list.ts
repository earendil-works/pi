// What an unread list costs (ERNDL-1242, ERNDL-1180's option C): one notebook in a workspace with session s1's agent.
// Ann (a person, on the server) holds it and watches its list, as her page does, and writes. A client host, linked by a
// memory link and admitted as session s1's worker (the agent), holds the notebook and never reads `list` (`held`),
// watches it (`read`), or does not hold it (`none`). After 50 seed notes Ann writes 1,000 more (about 110 characters
// each). Printed: the server's work over the 1,000 notes (query runs, statements and rows read: a list follows each
// write by keyed statements since ERNDL-1177, so its cost shows as statements and rows), the bytes the server sent the agent's host, the heap
// growth of the process (server and agent share it), and the rows the agent's list holds at the end (`none` when it
// has no value: a followed member nobody follows). Each mode is its own process.
// Run from apps/p3 with Node 26 (through heavy.sh bench); for A/B, copy this file into a worktree of the base and run
// both, alternating:
//   node --expose-gc --conditions=source --disable-warning=ExperimentalWarning bench/notes-unread-list.ts none|held|read

import {
	BACKGROUND_CONTEXT as context,
	createHost,
	memoryLinkPair,
	type P3Principal,
	until,
} from "@earendil-works/p3/v1";
import { Notes, NotesKind } from "../plugins/notes/kind.ts";
import notesServer from "../plugins/notes/server.ts";
import { kindServer } from "../plugins/things/test/kind-server.ts";

const mode = process.argv[2] ?? "held";
if (mode !== "none" && mode !== "held" && mode !== "read") throw new Error("mode: none, held or read");
const SEED = 50;
const NOTES = 1_000;
const gc = (globalThis as { gc?: () => void }).gc!;
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
/** The heap after GC, in MiB, settled first (finalizers, the link's last messages). */
const heap = async () => {
	await settle();
	gc();
	gc();
	return process.memoryUsage().heapUsed / 1024 / 1024;
};

const root = new URL("../plugins/notes/", import.meta.url).pathname;
const n = await kindServer({ name: "@earendil-works/p3-notes", root, server: notesServer }, NotesKind, context);
const s1 = await n.workspace("s1");
const thing = await n.thingIn(s1);
const ann = await n.person("Ann", s1);
const writing = await n.holders([ann], s1, thing);
const [writer] = writing.held;
// Ann's page shows the list: her listener takes every frame.
(await writer!.ref.list.watch(writer!.ctx)).start(async () => {});
const add = (text: string) => writer!.ref.add!({ text }, writer!.ctx);
for (let i = 0; i < SEED; i++) await add(`seed ${i} ${"x".repeat(100)}`);

// The agent's host, linked to the server as session s1's worker; the server's bytes towards it counted.
const agentHost = createHost<P3Principal>({ readyTimeout: 5_000, onError: () => {} });
await agentHost.load([], context);
const [toAgent, toServer] = memoryLinkPair();
let bytes = 0;
const send = toAgent.send.bind(toAgent);
toAgent.send = (message: Uint8Array) => {
	bytes += message.byteLength;
	return send(message);
};
n.host.accept(toAgent, { principal: { kind: "worker", session: "s1" } }, context);
agentHost.connect(toServer, { principal: { kind: "server" } }, context);
const agent = mode === "none" ? undefined : await agentHost.get(Notes, { workspace: s1, thing }, context);
if (mode === "read") (await agent!.list.watch(context)).start(async () => {});
await settle();

/** The server's counted work so far. */
const work = () => ({
	runs: n.count("chord.query.runs"),
	statements: n.count("chord.store.statements"),
	rows: n.count("chord.query.rows"),
});
const before = { work: work(), bytes, heap: await heap() };
for (let i = 0; i < NOTES; i++) await add(`note ${i} ${"y".repeat(100)}`);
// Every note shown on Ann's page before counting.
await until(writer!.ref.list, (list) => list.rows[0]?.text.startsWith(`note ${NOTES - 1} `) === true, context);
const after = { work: work(), bytes, heap: await heap() };

/** The rows the agent's list holds; `none` while it has no value (or no reference). */
const rows = (): number | "none" => {
	try {
		return agent === undefined ? "none" : agent.list.value.rows.length;
	} catch {
		return "none";
	}
};
console.log(
	JSON.stringify({
		mode,
		serverRuns: after.work.runs - before.work.runs,
		serverStatements: after.work.statements - before.work.statements,
		serverRowsRead: after.work.rows - before.work.rows,
		bytesToAgent: after.bytes - before.bytes,
		heapGrowthMiB: +(after.heap - before.heap).toFixed(2),
		agentRows: rows(),
	}),
);
await agentHost.close(context);
await writing.release();
await n.close();
