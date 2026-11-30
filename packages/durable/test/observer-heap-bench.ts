/**
 * Conversation observer heap benchmark (ERNDL-1289, D92, D95): what the Harness keeps per `observeConversation()`
 * observer whose caller keeps only the observation's `detach`, as Chord's `self.follow` does.
 *
 *   node --conditions=source --experimental-strip-types test/observer-heap-bench.ts
 *
 * One process (started with `--expose-gc --no-flush-bytecode`: V8's bytecode flushing hides small growth) on SQLite,
 * so history stays out of the heap: a root conversation of 50 entries, 1,000 observers of it with the default window
 * (each attachment reads its window, so each first view has entries of its own), then one entry per commit. Printed:
 * the heap per observer over the heap once every observer attached, after 1, 10 and 100 commits. An observer's window
 * keeps its entries until they leave it (past `max`, 100), so after 1 and 10 commits the first entries are still the
 * latest window's; after 100 they left it, and only a kept first view would still hold them. A warm-up group of 100
 * observers attaches and gets the commits first.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { type Conversation, type ConversationView, createRegistry, Harness, type Observer } from "../src/index.ts";
import { openNodeSqliteStorage } from "../src/storage/sqlite/node.ts";

const OBSERVERS = 1_000;
const WARM_UP = 100;
const ENTRIES = 50;
const MARKS = [1, 10, 100] as const;
const TEXT = "The quick brown fox jumps over the lazy dog. ".repeat(10);

if (process.argv[2] === "run") await run();
else {
	const child = spawnSync(
		process.execPath,
		["--expose-gc", "--no-flush-bytecode", ...process.execArgv, fileURLToPath(import.meta.url), "run"],
		{ encoding: "utf8" },
	);
	if (child.status !== 0) throw new Error(`the run failed: ${child.stderr}`);
	const perObserver = JSON.parse(child.stdout) as number[];
	console.log(
		`${OBSERVERS} conversation observers keeping only detach; heap per observer over the attached heap, KiB`,
	);
	console.log(MARKS.map((mark, at) => `after ${mark}: ${perObserver[at]!.toFixed(3)}`).join("\t"));
}

/** The run: the heap per observer after each mark, printed as JSON. */
async function run(): Promise<void> {
	const directory = mkdtempSync(join(tmpdir(), "pi-durable-observer-heap-"));
	try {
		const storage = await openNodeSqliteStorage(join(directory, "session.sqlite"));
		const harness = await Harness.open(storage, { models: createModels(), registry: createRegistry() }, context);
		const root = await harness.root(context);
		await append(root, ENTRIES);
		const observer: Observer<ConversationView> = { advance: () => {}, end: () => {} };
		const attach = async (count: number): Promise<(() => void)[]> => {
			const detaches: (() => void)[] = [];
			for (let index = 0; index < count; index++) {
				// Only `detach` kept, as Chord's followed source keeps it; one observer object for all of them.
				detaches.push((await harness.observeConversation(root.id, observer, context)).detach);
			}
			return detaches;
		};
		const warm = await attach(WARM_UP);
		await append(root, MARKS.at(-1)!);
		const detaches = await attach(OBSERVERS);
		const attached = await settledHeap();
		const perObserver: number[] = [];
		let done = 0;
		for (const mark of MARKS) {
			await append(root, mark - done);
			done = mark;
			perObserver.push(((await settledHeap()) - attached) / OBSERVERS / 1024);
		}
		process.stdout.write(JSON.stringify(perObserver));
		for (const detach of [...warm, ...detaches]) detach();
		await harness.close(context);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

/** Appends `count` entries, one per commit. */
async function append(conversation: Conversation, count: number): Promise<void> {
	for (let index = 0; index < count; index++) {
		await conversation.commit(
			(tx) => tx.appendEntry(conversation.id, { kind: "note", data: { text: `${index} ${TEXT}` } }),
			context,
		);
	}
}

/** The heap in use once pending work ran and garbage was collected, repeatedly. */
async function settledHeap(): Promise<number> {
	for (let round = 0; round < 6; round++) {
		await new Promise((resolve) => setImmediate(resolve));
		globalThis.gc!();
	}
	return process.memoryUsage().heapUsed;
}
