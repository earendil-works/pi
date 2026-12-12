// Code mode's park across crashes (spec §7.6, "Parking"): the process dies before or after each commit of a script
// that parks twice, then another one opens the same storage and drives the script to its end. The result, the nested
// calls, and the effects that completed must be the same whatever the cut; a stored wait starts no VM on open.

import type { JsonValue } from "@earendil-works/chord/json";
import type { DocumentId, Seq, StorageWrite, TaskRecord } from "@earendil-works/pi-durable";
import { type Harness, type TaskId, ToolTask, type ToolTaskInput } from "@earendil-works/pi-durable";
import { describe, expect, it } from "vitest";
import type { SessionImpl } from "../src/session/session.ts";
import {
	Answer,
	context,
	DONE,
	openPark,
	type ParkChat,
	parkChat,
	parkedCall,
	script,
	scriptResult,
	scriptTask,
} from "./codemode-park-support.ts";
import { ControlledStorage, flush, refusingAt } from "./session-support.ts";

/** One commit's writes as tags a cut matches: `task:<kind>:<nested call or model>:<status>:<phase>`, `doc:<kind>:<op>`. */
type Tags = readonly string[];

/**
 * A storage on which the process dies at the `count`th commit that `matches`: `before` it is stored (the Session fails
 * as it does when Storage refuses: nothing of that batch is stored) or right `after` it was.
 */
class CuttingStorage extends ControlledStorage {
	readonly kinds = new Map<DocumentId, string>();
	cut: { matches: (tags: Tags) => boolean; count: number; when: "before" | "after"; harness?: Harness } | undefined;
	/** Whether the cut happened. */
	cutDone = false;

	override async commit(
		batches: readonly (readonly StorageWrite[])[],
		receive: (index: number, seq: Seq) => void,
		commitContext: Parameters<ControlledStorage["commit"]>[2],
	) {
		const cut = this.cut;
		const at =
			cut === undefined ? -1 : batches.findIndex((writes) => cut.matches(this.tags(writes)) && --cut.count === 0);
		for (const writes of batches)
			for (const write of writes)
				if (write.type === "document.create") this.kinds.set(write.record.id, write.record.kind);
		if (at < 0 || cut === undefined) return super.commit(batches, receive, commitContext);
		this.cut = undefined;
		this.cutDone = true;
		if (cut.when === "before") {
			return refusingAt(
				(rest, step, ctx) => super.commit(rest, step, ctx),
				batches,
				receive,
				commitContext,
				(writes) => writes === batches[at],
				new Error("the process died"),
			);
		}
		const result = await super.commit(batches.slice(0, at + 1), receive, commitContext);
		// The process dies right after: nothing later reaches Storage, and the running tasks stay `running`.
		(cut.harness as unknown as SessionImpl).fail(new Error("the process died"));
		return result;
	}

	tags(writes: readonly StorageWrite[]): Tags {
		return writes.flatMap((write) => {
			if (write.type === "task") return [taskTag(write.value)];
			if (write.type === "document.create") return [`doc:${write.record.kind}:create`];
			if (write.type === "document.change") return [`doc:${this.kinds.get(write.id) ?? "?"}:change`];
			return [];
		});
	}
}

function taskTag(record: TaskRecord<JsonValue, JsonValue, JsonValue>): string {
	const input = record.input as ToolTaskInput;
	const who =
		record.kind !== ToolTask.definition.name ? "" : input.kind === "model" ? "model" : `nested ${input.call.name}`;
	const phase = (record.state as { checkpoint?: { phase?: string } }).checkpoint?.phase ?? "";
	const signals = Object.entries(record.memos ?? {})
		.filter(([name]) => name.startsWith("pi.signal."))
		.map(([, value]) => ((value as { consumed?: boolean }).consumed === true ? "consumed" : "signal"));
	return `task:${record.kind}:${who}:${record.state.status}:${phase}:${signals.join(",")}`;
}

const SCRIPT = `// @options: {"timeout_ms": 3600000}
const p = await tools.fast({ label: "p" });
const a = await tools.gated({ label: "a" });
const b = await tools.gated({ label: "b" });
return [p, a, b];`;

/** A transition of the script's run: the commit that makes it, and which of those commits. */
type Transition = { name: string; matches: (tags: Tags) => boolean; count?: number };

const has = (pattern: RegExp) => (tags: Tags) => tags.some((tag) => pattern.test(tag));

/** Every commit transition the report lists, in order; `count` picks the nth such commit. */
const TRANSITIONS: readonly Transition[] = [
	{ name: "start persisted", matches: has(/^doc:pi\.codemode\.run:create$/) },
	{ name: "VM fingerprint", matches: has(/^doc:pi\.codemode\.run:change$/) },
	{ name: "first idle acknowledged", matches: has(/^doc:pi\.codemode\.journal:change$/) },
	{ name: "first result journaled", matches: has(/^doc:pi\.codemode\.journal:change$/), count: 2 },
	{ name: "the call's intent", matches: has(/^task:pi\.tool:model:running:execute:/) },
	{ name: "gated call admitted", matches: has(/^task:pi\.tool:nested gated:pending:call:$/) },
	{ name: "gated call parked", matches: has(/^task:pi\.tool:nested gated:sleeping:call:$/) },
	{ name: "deadline task created", matches: has(/^task:pi\.codemode\.deadline::pending:arm:$/) },
	{ name: "the call's wait stored", matches: has(/^task:pi\.tool:model:waiting:parked:/) },
	{ name: "answer accepted", matches: has(/^task:pi\.tool:nested gated:sleeping:call:signal$/) },
	{ name: "answer consumed", matches: has(/^task:pi\.tool:nested gated:running:call:consumed$/) },
	{ name: "gated call's intent", matches: has(/^task:pi\.tool:nested gated:running:execute:/) },
	{ name: "gated call's result", matches: has(/^task:pi\.tool:nested gated:terminal:/) },
	{ name: "the call woken", matches: has(/^task:pi\.tool:model:running:parked:/) },
	{ name: "the woken call's intent", matches: has(/^task:pi\.tool:model:running:execute:/), count: 2 },
	{ name: "the answer journaled", matches: has(/^doc:pi\.codemode\.journal:change$/), count: 4 },
	{ name: "its acknowledgment", matches: has(/^doc:pi\.codemode\.journal:change$/), count: 5 },
	{ name: "the second wait stored", matches: has(/^task:pi\.tool:model:waiting:parked:/), count: 2 },
	{
		name: "the outcome stored, the deadline disarmed",
		matches: has(/^task:pi\.codemode\.deadline::sleeping:end:signal$/),
	},
	{ name: "the call settled", matches: has(/^task:pi\.tool:model:(terminal|completing):/) },
];

/** Drive the script to its end: answer each gated call once the code mode call is parked on it. */
async function drive(_chat: ParkChat, harness: Harness, storage: CuttingStorage, submission: number): Promise<boolean> {
	for (;;) {
		const record = await harness.submission(submission as never, context).catch(() => undefined);
		if (record === undefined) return false;
		const status = (await record.status(context).catch(() => undefined))?.status;
		if (status === undefined) return false;
		if (status === "done" || status === "unanswered") return true;
		const parked = await parkedCall(harness).catch(() => undefined);
		for (const id of parked?.on ?? []) {
			const task = await harness.getTask(id, context).catch(() => undefined);
			const input = task?.input as ToolTaskInput | undefined;
			if (input?.kind === "nested" && task?.state.status === "sleeping")
				await harness.signal(id, Answer, "ok", { allow: true }, context).catch(() => undefined);
		}
		await flush();
	}
}

/** Every nested call made, by label, however often: a reattached key adds none. */
async function madeCalls(harness: Harness): Promise<string[]> {
	const tasks = (await harness.commit((tx) => tx.scanTasks({ kind: ToolTask.definition.name }, 1000), context)).items;
	return tasks.flatMap((task) => {
		const input = task.input as ToolTaskInput;
		return input.kind === "nested" ? [`${input.call.name}:${String(input.call.arguments.label)}`] : [];
	});
}

async function runCut(transition: Transition, when: "before" | "after") {
	const chat = parkChat();
	const storage = new CuttingStorage();
	chat.setup.faux.setResponses([script(SCRIPT), DONE, DONE]);
	let opened = await openPark(chat, storage);
	storage.cut = { matches: transition.matches, count: transition.count ?? 1, when, harness: opened.harness };
	const submission = (await opened.root.submit({ type: "input", content: "go" }, context)).id;
	const finished = await drive(chat, opened.harness, storage, submission);
	expect(storage.cutDone, `${transition.name}: the cut never came`).toBe(true);
	expect(finished).toBe(false);
	await opened.harness.closed.catch(() => {});
	const startsBefore = chat.counters.vmStarts;
	opened = await openPark(chat, storage.reopen());
	const stored = await opened.harness.getTask(await scriptTask(opened.harness), context);
	if (stored?.state.status === "waiting") {
		// A stored wait whose calls are unresolved: open asks their gates again, and starts no VM.
		for (let turn = 0; turn < 20; turn++) await flush();
		const children = await Promise.all(stored.state.on.map((id) => opened.harness.getTask(id, context)));
		if (children.every((child) => child?.state.status === "sleeping"))
			expect(chat.counters.vmStarts, `${transition.name} ${when}: a VM on open`).toBe(startsBefore);
	}
	expect(await drive(chat, opened.harness, storage, submission)).toBe(true);
	expect(await scriptResult(opened.harness), `${transition.name} ${when}`).toEqual({
		text: '["fast p","gated a","gated b"]',
		isError: false,
	});
	// One nested call per key, however often the process died.
	expect((await madeCalls(opened.harness)).sort()).toEqual(["fast:p", "gated:a", "gated:b"]);
	// An effect whose result was stored is never run again; one cut off before its result reruns (the tool is
	// replay-safe), at most once.
	const rerun = transition.name === "gated call's result" && when === "before";
	expect(chat.counters.effects.get("p"), `${transition.name} ${when}`).toBe(1);
	expect((chat.counters.effects.get("a") ?? 0) + (chat.counters.effects.get("b") ?? 0)).toBe(rerun ? 3 : 2);
	// Nothing is left live: no deadline timer holds the call `completing`.
	expect((await opened.harness.inspect(context)).tasks).toEqual([]);
	expect(opened.harness.wake()).toEqual({ active: false });
	expect(chat.counters.vmEnds).toBe(chat.counters.vmStarts);
	await opened.harness.close(context);
}

describe("a parked script after the process died", () => {
	for (const transition of TRANSITIONS) {
		for (const when of ["before", "after"] as const) {
			it(`${when} ${transition.name}: the same result, calls, and effects`, () => runCut(transition, when));
		}
	}
});

/** The transition named `name`. */
function transition(name: string): Transition {
	return TRANSITIONS.find((candidate) => candidate.name === name)!;
}

describe("a parked script after several deaths, a close, and an unsafe call cut off", () => {
	it("reattaches its keyed calls after a second and a third death, and gets every answer once", async () => {
		const chat = parkChat();
		const storage = new CuttingStorage();
		chat.setup.faux.setResponses([script(SCRIPT), DONE, DONE]);
		let opened = await openPark(chat, storage);
		const submission = (await opened.root.submit({ type: "input", content: "go" }, context)).id;
		const cuts: [string, "before" | "after"][] = [
			["the call's wait stored", "after"],
			["the woken call's intent", "after"],
			["the second wait stored", "before"],
		];
		for (const [name, when] of cuts) {
			// The first such commit of this process: an earlier one was the last process's.
			storage.cutDone = false;
			storage.cut = { matches: transition(name).matches, count: 1, when, harness: opened.harness };
			expect(await drive(chat, opened.harness, storage, submission)).toBe(false);
			expect(storage.cutDone, name).toBe(true);
			await opened.harness.closed.catch(() => {});
			opened = await openPark(chat, storage.reopen());
		}
		expect(await drive(chat, opened.harness, storage, submission)).toBe(true);
		expect(await scriptResult(opened.harness)).toEqual({ text: '["fast p","gated a","gated b"]', isError: false });
		expect((await madeCalls(opened.harness)).sort()).toEqual(["fast:p", "gated:a", "gated:b"]);
		expect(Object.fromEntries(chat.counters.effects)).toEqual({ p: 1, a: 1, b: 1 });
		expect(
			await opened.harness.signal((await nestedOf(opened.harness, "a"))!, Answer, "ok", { allow: true }, context),
		).toBe("closed");
		await opened.harness.close(context);
	});

	it("is not counted as cut off when the Harness closes while it is parked", async () => {
		const chat = parkChat();
		const storage = new CuttingStorage();
		chat.setup.faux.setResponses([script(SCRIPT), DONE]);
		let opened = await openPark(chat, storage);
		const submission = (await opened.root.submit({ type: "input", content: "go" }, context)).id;
		await untilWaiting(opened.harness);
		await opened.harness.close(context);
		opened = await openPark(chat, storage.reopen());
		const task = await opened.harness.getTask(await scriptTask(opened.harness), context);
		expect(task?.state.status).toBe("waiting");
		expect(task?.restarts).toBeUndefined();
		expect(await drive(chat, opened.harness, storage, submission)).toBe(true);
		expect(chat.counters.vmStarts).toBe(3);
		await opened.harness.close(context);
	});

	it("gets an unsafe call cut off before its result as interrupted, and never runs it again", async () => {
		const chat = parkChat();
		chat.gatedNames.add("charge");
		const storage = new CuttingStorage();
		chat.setup.faux.setResponses([
			script(
				`try { return await tools.charge({ label: "c" }); } catch (error) { return "rejected: " + error.message; }`,
			),
			DONE,
		]);
		let opened = await openPark(chat, storage);
		storage.cut = {
			matches: has(/^task:pi\.tool:nested charge:terminal:/),
			count: 1,
			when: "before",
			harness: opened.harness,
		};
		const submission = (await opened.root.submit({ type: "input", content: "go" }, context)).id;
		expect(await drive(chat, opened.harness, storage, submission)).toBe(false);
		await opened.harness.closed.catch(() => {});
		opened = await openPark(chat, storage.reopen());
		expect(await drive(chat, opened.harness, storage, submission)).toBe(true);
		expect((await scriptResult(opened.harness)).text).toMatch(/^rejected: .*interrupted/);
		expect(chat.counters.effects.get("c")).toBe(1);
		await opened.harness.close(context);
	});
});

/** The gated call `label`'s task. */
async function nestedOf(harness: Harness, label: string): Promise<TaskId | undefined> {
	const tasks = (await harness.commit((tx) => tx.scanTasks({ kind: ToolTask.definition.name }, 1000), context)).items;
	return tasks.find((task) => {
		const input = task.input as ToolTaskInput;
		return input.kind === "nested" && input.call.arguments.label === label;
	})?.id;
}

/** Until the code mode call's wait is stored. */
async function untilWaiting(harness: Harness): Promise<void> {
	while ((await parkedCall(harness)) === undefined) await flush();
}
