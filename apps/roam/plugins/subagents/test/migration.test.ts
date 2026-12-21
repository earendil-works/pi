// Subagent tasks and documents stored by earlier versions, reopened from SQLite by today's (target §9, "Subagents";
// apps/roam/docs/data.md): a carrier stopped at any step finishes as its version would have, its message admitted once
// (version 1's request id is today's; version 2's first is kept), and the delivered document keeps its answer mark.
// Each earlier task is stored as it was by a stand-in of its version (its name, version and checkpoint), never run.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { createModels } from "@earendil-works/pi-ai";
import { createRegistry, defineDoc, defineExtension, defineTask, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { conversationKey, type InputAuthor, inputAuthor, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { carrier, DeliveredDoc } from "../tasks.ts";

const dirs: string[] = [];

after(async () => {
	for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

/** A Harness over the SQLite store at `path` with `tasks` installed. */
async function open(path: string, tasks: Parameters<typeof defineExtension>[0]["tasks"]) {
	const registry = createRegistry();
	registry.install(defineExtension({ name: "subagents-upgrade", tasks }));
	return Harness.open(await openNodeSqliteStorage(path), { models: createModels(), registry }, context);
}

/**
 * A stand-in of the carrier task as version `version` stored it: its name and version, created at the checkpoint its
 * input names (`at`; a field no version reads).
 */
function storedAs(version: 1 | 2) {
	const never = async () => {
		throw new Error("an earlier version's task never runs here");
	};
	return defineTask<{ readonly at: { readonly phase: string } }, { phase: string }, unknown>({
		name: carrier({} as never).definition.name,
		version,
		initial: (input) => input.at,
		phases: { setup: never, deliver: never, settled: never, ask: never, report: never, handed: never },
		abort: never,
	});
}

/** The worker's sources as a carrier reads them: settings naming `main` and subagent `name`, the harness ready. */
function sources(main: string, conversations: Map<string, { readonly name: string }>) {
	const settings = { known: true, main, conversations };
	return {
		settings: { value: settings, watch: async () => ({ value: settings, start: () => {}, stop: async () => ({}) }) },
		harness: { value: { ready: async () => {} } },
		given: undefined,
	} as never;
}

/**
 * Stores carrier `checkpoint` of version `version` for a message to a new conversation (`submitted`: what the version's
 * caller already admitted, by request id), reopens with today's carrier and waits for it: the child's inputs, and the
 * main conversation's.
 */
async function upgrade(
	version: 1 | 2,
	checkpoint: (main: string) => { readonly phase: string },
	submitted?: (id: number) => string,
) {
	const dir = await mkdtemp(join(tmpdir(), "subagents-upgrade-"));
	dirs.push(dir);
	const path = join(dir, "h.sqlite");
	const Old = storedAs(version);
	const old = await open(path, [Old]);
	const root = await old.root(context);
	const child = await old.createConversation({ ownership: { kind: "ownerless" } }, context);
	const main = conversationKey(root.id);
	const author: InputAuthor = { kind: "conversation", name: "main", conversation: main, main: true };
	const input = {
		to: child.id,
		author,
		text: "work exactly once",
		name: "upgrade",
		first: true,
		at: checkpoint(main),
	};
	const id = await root.commit(
		(tx) => tx.createTask(Old, input, { ownership: { kind: "conversation" }, background: true }),
		context,
	);
	if (submitted !== undefined)
		await child.submit(
			{
				...inputDraft(author, "work exactly once", []),
				whenBusy: "steer",
				onAbort: "keep",
				requestId: submitted(id),
				notify: { taskId: id, key: "settled-1" },
			},
			context,
		);
	await old.close(context);
	const names = new Map([[conversationKey(child.id), { name: "upgrade" }]]);
	const next = await open(path, [carrier(sources(main, names))]);
	try {
		const task = await next.waitForTask(id, context);
		const said = async (conversation: typeof child.id) =>
			(await (await next.conversation(conversation, context))!.entries({}, 99, undefined, context)).items.filter(
				(entry) => inputAuthor(entry) !== undefined,
			);
		return { outcome: task.state.outcome, child: await said(child.id), main: await said(root.id) };
	} finally {
		await next.close(context);
	}
}

it("a version 1 carrier stopped at its report (its model missing at the spawn) reports it, never reading a settlement", async () => {
	const outcome = {
		state: "failed",
		text: "Failed: the model missing of provider gone isn't available here; the task was not sent.",
	};
	const got = await upgrade(1, (main) => ({ phase: "report", outcome, target: { main, run: "t1" } }));
	assert.equal(got.outcome.status, "completed", JSON.stringify(got.outcome));
	assert.deepEqual(got.child, [], "the task was never sent");
	assert.match(JSON.stringify(got.main), /isn't available here; the task was not sent/);
});

it("a version 1 carrier stopped at its delivery, its spawn's submit in: the task is admitted once", async () => {
	const got = await upgrade(
		1,
		() => ({ phase: "deliver" }),
		(id) => `subagent:${id}:1`,
	);
	assert.equal(got.outcome.status, "completed", JSON.stringify(got.outcome));
	assert.equal(got.child.length, 1, "the version 1 caller's admission and the upgraded carrier's: one");
	assert.equal(got.main.length, 1, "what it came to, reported once");
});

it("a version 2 carrier stopped at its delivery, its spawn's submit in: the task is admitted once", async () => {
	const got = await upgrade(
		2,
		() => ({ phase: "deliver" }),
		(id) => `subagent:${id}`,
	);
	assert.equal(got.outcome.status, "completed", JSON.stringify(got.outcome));
	assert.equal(got.child.length, 1, "the version 2 caller's admission and the upgraded carrier's: one");
});

for (const [version, stored, mark] of [
	[1, { delivered: 4, stopped: 57 }, { answer: 4, stops: 0 }],
	[2, { delivered: 5, stops: 2 }, { answer: 5, stops: 2 }],
] as const)
	it(`the delivered document of version ${version} becomes the main agent's mark (version 1's Stop mark no count)`, async () => {
		const dir = await mkdtemp(join(tmpdir(), "subagents-upgrade-"));
		dirs.push(dir);
		const path = join(dir, "h.sqlite");
		const Old = defineDoc<{ delivered: number; stopped?: number; stops?: number }>({
			kind: DeliveredDoc.definition.kind,
			version,
			scope: "conversation",
			history: "latest",
			fork: "initial",
			initial: () => ({ delivered: 0 }),
			checkpointWhen: () => true,
		});
		const old = await open(path, []);
		const root = await old.root(context);
		await old.commit(async (tx) => {
			Object.assign(await tx.doc(Old, root.id), stored);
		}, context);
		await old.close(context);
		const next = await open(path, []);
		try {
			assert.deepEqual(await next.snapshot(DeliveredDoc, root.id, context), { senders: { main: mark } });
		} finally {
			await next.close(context);
		}
	});
