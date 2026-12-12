// Code mode parks while its script waits on nothing but parked nested calls (spec §7.6, "Parking"; #12026): the VM
// stops, no outcome is written, and the call waits on its nested calls' tasks with policy `any`; a wake replays the
// script from its journal and reattaches the calls by key. Restarts: codemode-park-restart.test.ts; deadlines:
// codemode-park-deadline.test.ts.
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import {
	type DocumentId,
	type Harness,
	LiveDoc,
	MemoryStorage,
	type TaskId,
	ToolTask,
	type ToolTaskInput,
} from "@earendil-works/pi-durable";
import { describe, expect, it } from "vitest";
import { CodemodeJournalDoc, CodemodeRunDoc, CodemodeStoreDoc } from "../src/codemode/codemode.ts";
import { CLASSIFY_TOOL } from "../src/codemode/models.ts";
import {
	Answer,
	answer,
	context,
	DONE,
	GatedParkStorage,
	Go,
	hasResult,
	journalIds,
	nestedByLabel,
	openPark,
	type ParkChat,
	parkChat,
	parkedCall,
	script,
	scriptResult,
	scriptTask,
	statusOf,
	untilParked,
} from "./codemode-park-support.ts";
import { addHooks, addTool, tool } from "./harness-support.ts";
import { ControlledStorage, flush } from "./session-support.ts";
import { deferred, eventually } from "./task-support.ts";

async function start(chat: ParkChat, code: string) {
	chat.setup.faux.setResponses([script(code), DONE]);
	const opened = await openPark(chat, new MemoryStorage());
	const submission = await opened.root.submit({ type: "input", content: "go" }, context);
	return { ...opened, submission };
}

/** The labelled nested call's task. */
async function child(harness: Harness, name: string, label: string): Promise<TaskId> {
	let id: TaskId | undefined;
	await eventually(async () => {
		id = (await nestedByLabel(harness)).get(`${name}:${label}`);
		return id !== undefined;
	});
	return id!;
}

/** Wait until the labelled nested call's task has `status`. */
async function untilStatus(harness: Harness, name: string, label: string, status: string): Promise<TaskId> {
	const id = await child(harness, name, label);
	await eventually(async () => (await statusOf(harness, id)) === status);
	return id;
}

/** Wait until the code mode call runs (an invocation) and the Session is active: no park. */
async function running(harness: Harness): Promise<void> {
	await eventually(async () => (await statusOf(harness, await scriptTask(harness))) === "running");
	expect(harness.wake().active).toBe(true);
	expect(await parkedCall(harness)).toBeUndefined();
}

describe("the park", () => {
	it("stops the VM without an outcome, waits on the gated call, and an answer resumes the script by replay", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`const before = await tools.fast({ label: "p" }); return [before, await tools.gated({ label: "a" })];`,
		);
		const on = await untilParked(harness, 1);
		const task = await scriptTask(harness);
		const gated = await child(harness, "gated", "a");
		expect(on).toEqual([gated]);
		expect(await statusOf(harness, gated)).toBe("sleeping");
		expect(harness.wake()).toEqual({ active: false });
		expect(await hasResult(harness, task)).toBe(false);
		expect(await journalIds(harness, task)).toEqual([1]);
		// The slot shows the call parked; the nested call's slot stays.
		const live = await harness.snapshot(LiveDoc, 1 as never, context);
		expect(live?.tools?.[0]?.status).toBe("waiting");
		expect(live?.nestedTools?.map((slot) => [slot.name, slot.status])).toEqual([
			["fast", "done"],
			["gated", "sleeping"],
		]);
		expect(chat.counters).toMatchObject({ vmStarts: 1, vmEnds: 1, watches: 1, passes: ["a:park"] });
		expect(Object.fromEntries(chat.counters.effects)).toEqual({ p: 1 });

		expect(await answer(harness, "a")).toBe("delivered");
		expect((await submission.wait(context)).status).toBe("done");
		expect(await scriptResult(harness)).toEqual({ text: '["fast p","gated a"]', isError: false });
		expect(chat.counters).toMatchObject({ vmStarts: 2, vmEnds: 2, passes: ["a:park", "a:allow"] });
		expect(Object.fromEntries(chat.counters.effects)).toEqual({ p: 1, a: 1 });
		await harness.close(context);
	});

	it("lists every call in the result's details after a park, with the whole span of the parked one", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`await tools.fast({ label: "p" }); await tools.gated({ label: "a" }); return "ok";`,
		);
		await untilParked(harness, 1);
		chat.clock.now += 60_000;
		await answer(harness, "a");
		await submission.wait(context);
		const root = (await harness.conversation(1 as never, context))!;
		const page = await root.entries({}, 100, undefined, context);
		const result = page.items.find((entry) => entry.model?.[0]?.role === "toolResult")!.model![0]!;
		const details = (result as { details?: { calls: { name: string; status: string; durationMs?: number }[] } })
			.details!;
		expect(details.calls.map(({ name, status }) => [name, status])).toEqual([
			["fast", "ok"],
			["gated", "ok"],
		]);
		expect(details.calls[1]!.durationMs).toBeGreaterThanOrEqual(60_000);
		await harness.close(context);
	});
});

describe("no park", () => {
	it("for a script without calls, a fast script, and many fast calls: one VM, no replay, one watch at most", async () => {
		for (const [code, expected] of [
			["return 1", "1"],
			[
				`let n = 0; for (let i = 0; i < 20; i++) n += (await tools.fast({ label: "s" + i })).length;
				const all = await Promise.all(Array.from({ length: 20 }, (_, i) => tools.fast({ label: "p" + i })));
				return n + all.length;`,
				String(20 * "fast s0".length + 10 * 1 + 20),
			],
		] as const) {
			const chat = parkChat();
			const { harness, submission } = await start(chat, code);
			expect((await submission.wait(context)).status).toBe("done");
			expect((await scriptResult(harness)).text).toBe(expected);
			expect(chat.counters.vmStarts).toBe(1);
			expect(chat.counters.vmEnds).toBe(1);
			expect(chat.counters.watches).toBe(code === "return 1" ? 0 : 1);
			// One status read per call the script waited on alone (when it was admitted): a call that starts or ends reads
			// nothing, and 20 parallel calls cost one read, not one per call.
			expect(chat.counters.slotReads).toBe(code === "return 1" ? 0 : 20 + 1);
			await harness.close(context);
		}
	});

	it("for a script that returns while a gated call it never awaited is outstanding: the call is aborted", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`tools.gated({ label: "a" }); await tools.slow({ label: "s" }); return "left";`,
		);
		await untilStatus(harness, "gated", "a", "sleeping");
		chat.release("s");
		expect((await submission.wait(context)).status).toBe("done");
		expect((await scriptResult(harness)).text).toBe("left");
		const gated = chat.counters.gated.get("a")!;
		expect((await harness.getTask(gated, context))?.state).toMatchObject({ outcome: { status: "aborted" } });
		expect(Object.fromEntries(chat.counters.effects)).toEqual({ s: 1 });
		expect(chat.counters.vmStarts).toBe(1);
		await harness.close(context);
	});

	it("for a script that waits on a promise nothing resolves: it fails as stalled", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(chat, `await new Promise(() => {}); return 1;`);
		expect((await submission.wait(context)).status).toBe("done");
		expect((await scriptResult(harness)).isError).toBe(true);
		expect(chat.counters).toMatchObject({ vmStarts: 1, watches: 0, slotReads: 0 });
		await harness.close(context);
	});

	it("while a call runs beside a parked one, then parks once only parked calls are left", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`return await Promise.all([tools.gated({ label: "a" }), tools.slow({ label: "s" }), tools.fast({ label: "f" })]);`,
		);
		await untilStatus(harness, "gated", "a", "sleeping");
		await untilStatus(harness, "slow", "s", "running");
		await running(harness);
		chat.release("s");
		const on = await untilParked(harness, 1);
		expect(on).toEqual([await child(harness, "gated", "a")]);
		expect(chat.counters.vmStarts).toBe(1);
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		expect((await scriptResult(harness)).text).toBe('["gated a","slow s","fast f"]');
		expect(chat.counters.vmStarts).toBe(2);
		expect(Object.fromEntries(chat.counters.effects)).toEqual({ a: 1, s: 1, f: 1 });
		await harness.close(context);
	});

	it("while a global is answered, then parks; the global is journaled, not run again", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`const a = tools.gated({ label: "a" }); const g = await hold(); return [g, await a];`,
		);
		await untilStatus(harness, "gated", "a", "sleeping");
		await running(harness);
		// Armed only once the script could park: the global kept it from that until now.
		expect(chat.counters.watches).toBe(0);
		chat.unhold("held");
		await untilParked(harness, 1);
		// The gated call parked before the watch existed: the first check read it.
		expect(chat.counters.watches).toBe(1);
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		expect((await scriptResult(harness)).text).toBe('["held","gated a"]');
		await harness.close(context);
	});

	it("while a model call waits for its slot: four gated model calls parked, a fifth waiting, keep the script running", async () => {
		const chat = parkChat({ models: true });
		chat.gatedNames.add(CLASSIFY_TOOL);
		const { harness, root, submission } = await start(
			chat,
			`return await Promise.all(Array.from({ length: 5 }, (_, i) => models.classify({ id: i }, {})));`,
		);
		await eventually(async () => {
			const slots = (await harness.snapshot(LiveDoc, root.id, context))?.nestedTools ?? [];
			return slots.filter((slot) => slot.status === "sleeping").length === 4;
		});
		await running(harness);
		await root.abort(context);
		expect((await submission.wait(context)).status).toBe("unanswered");
		expect(chat.counters.vmStarts).toBe(1);
		await harness.close(context);
	});

	it("while one call runs beside ten parked ones: each check reads the running one first, not every call", async () => {
		const chat = parkChat();
		const { harness, root, submission } = await start(
			chat,
			`return (await Promise.all([...Array.from({ length: 10 }, (_, i) => tools.gated({ label: "g" + i })), tools.slow({ label: "s" })])).length;`,
		);
		await eventually(async () => {
			const slots = (await harness.snapshot(LiveDoc, root.id, context))?.nestedTools ?? [];
			return slots.filter((slot) => slot.status === "sleeping").length === 10;
		});
		await running(harness);
		// Each call is read until it is seen parked, and each check stops at the first one not parked: the ten parked
		// calls once each, and the running one once per check.
		expect(chat.counters.slotReads).toBeLessThanOrEqual(11 + 10);
		await root.abort(context);
		expect((await submission.wait(context)).status).toBe("unanswered");
		await harness.close(context);
	});

	it("while a nested call streams output: its output commits read no task", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`const a = tools.gated({ label: "a" }); return [await tools.slow({ label: "s" }), await a];`,
		);
		const slow = await untilStatus(harness, "slow", "s", "running");
		await running(harness);
		const reads = chat.counters.slotReads;
		// Progress of the slow call: 50 output commits to `pi.live`.
		for (let index = 0; index < 50; index++) {
			await harness.commit(async (tx) => {
				const live = await tx.doc(LiveDoc, 1 as never);
				const slot = live.nestedTools!.find((candidate) => candidate.taskId === slow)!;
				slot.output = `${slot.output ?? ""}line ${index}\n`;
			}, context);
		}
		for (let turn = 0; turn < 5; turn++) await flush();
		expect(chat.counters.slotReads).toBe(reads);
		await running(harness);
		chat.release("s");
		await untilParked(harness, 1);
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		await harness.close(context);
	});
});

describe("timing of the park", () => {
	it("parks when the gated call parked before its handle reached code mode", async () => {
		const chat = parkChat();
		const parked = deferred();
		chat.hooks.beforeHandle = async (name) => {
			if (name === "gated") await parked.promise;
		};
		const { harness, submission } = await start(chat, `return await tools.gated({ label: "a" });`);
		await untilStatus(harness, "gated", "a", "sleeping");
		parked.resolve();
		await untilParked(harness, 1);
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		expect((await scriptResult(harness)).text).toBe("gated a");
		await harness.close(context);
	});

	it("parks on a call answered as the park is decided: the wait ends at once and the replay delivers it", async () => {
		const chat = parkChat();
		// Code mode gets the call's result only once its first VM ended: the call ends under the park's feet.
		chat.hooks.beforeResult = () => eventually(() => chat.counters.vmEnds >= 1);
		const { harness, submission } = await start(chat, `return await tools.gated({ label: "a" });`);
		await eventually(() => chat.counters.vmEnds === 1);
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		expect((await scriptResult(harness)).text).toBe("gated a");
		expect(chat.counters.vmStarts).toBe(2);
		expect(Object.fromEntries(chat.counters.effects)).toEqual({ a: 1 });
		await harness.close(context);
	});

	it("parks two scripts of one round each on its own calls, and wakes only the one whose call ended", async () => {
		const chat = parkChat();
		chat.setup.faux.setResponses([
			fauxAssistantMessage(
				[
					fauxToolCall("codemode", { code: `return await tools.gated({ label: "x" });` }, { id: "s1" }),
					fauxToolCall("codemode", { code: `return await tools.gated({ label: "y" });` }, { id: "s2" }),
				],
				{ stopReason: "toolUse" },
			),
			DONE,
		]);
		const { harness, root } = await openPark(chat, new MemoryStorage());
		const submission = await root.submit({ type: "input", content: "go" }, context);
		const scripts = async () =>
			(await harness.commit((tx) => tx.scanTasks({ kind: ToolTask.definition.name }, 100), context)).items.filter(
				(task) => (task.input as ToolTaskInput).kind === "model",
			);
		await eventually(async () => {
			const found = await scripts();
			return found.length === 2 && found.every((task) => task.state.status === "waiting") && !harness.wake().active;
		});
		const [s1, s2] = await scripts();
		const x = await child(harness, "gated", "x");
		const y = await child(harness, "gated", "y");
		expect(s1!.state).toMatchObject({ on: [x], policy: "any" });
		expect(s2!.state).toMatchObject({ on: [y], policy: "any" });
		expect(chat.counters.vmStarts).toBe(2);
		await answer(harness, "y");
		await eventually(async () => (await statusOf(harness, s2!.id)) === "terminal");
		expect(await statusOf(harness, s1!.id)).toBe("waiting");
		expect(chat.counters.vmStarts).toBe(3);
		await answer(harness, "x");
		expect((await submission.wait(context)).status).toBe("done");
		expect(chat.counters.vmStarts).toBe(4);
		await harness.close(context);
	});
});

describe("scripts with several calls", () => {
	const ORDERED = (join: string) =>
		`const order = []; const calls = ["a", "b"].map((label) => tools.gated({ label }).then((value) => { order.push(label); return value; }));
		const result = await Promise.${join}(calls); return { result, order };`;

	it("Promise.all answered B then A: a park after B, callbacks B then A, results A then B", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(chat, ORDERED("all"));
		const [a, b] = [await child(harness, "gated", "a"), await child(harness, "gated", "b")];
		expect(await untilParked(harness, 2)).toEqual([a, b]);
		await answer(harness, "b");
		await eventually(async () => (await statusOf(harness, b)) === "terminal");
		// Woken, replayed, B delivered: parked again on A alone.
		expect(await untilParked(harness, 1)).toEqual([a]);
		expect(await journalIds(harness, await scriptTask(harness))).toEqual([2]);
		expect(chat.counters.vmStarts).toBe(2);
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		expect(JSON.parse((await scriptResult(harness)).text)).toEqual({
			result: ["gated a", "gated b"],
			order: ["b", "a"],
		});
		expect(chat.counters.vmStarts).toBe(3);
		expect(Object.fromEntries(chat.counters.effects)).toEqual({ a: 1, b: 1 });
		expect(chat.counters.passes).toEqual(["a:park", "b:park", "b:allow", "a:allow"]);
		await harness.close(context);
	});

	it("Promise.race won by B: the script ends, A is aborted without running, and A's late answer is closed", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(chat, ORDERED("race"));
		await untilParked(harness, 2);
		const a = await child(harness, "gated", "a");
		await answer(harness, "b");
		expect((await submission.wait(context)).status).toBe("done");
		expect(JSON.parse((await scriptResult(harness)).text)).toEqual({ result: "gated b", order: ["b"] });
		expect((await harness.getTask(a, context))?.state).toMatchObject({ outcome: { status: "aborted" } });
		expect(Object.fromEntries(chat.counters.effects)).toEqual({ b: 1 });
		expect(chat.counters.withdrawn).toEqual(["a"]);
		expect(await answer(harness, "a")).toBe("closed");
		await harness.close(context);
	});

	it("Promise.race whose script goes on to await the loser keeps it, and parks on it again", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`const calls = ["a", "b"].map((label) => tools.gated({ label }));
			const first = await Promise.race(calls); return [first, await calls[0]];`,
		);
		const a = await child(harness, "gated", "a");
		await untilParked(harness, 2);
		await answer(harness, "b");
		expect(await untilParked(harness, 1)).toEqual([a]);
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		expect(JSON.parse((await scriptResult(harness)).text)).toEqual(["gated b", "gated a"]);
		await harness.close(context);
	});

	it("Promise.allSettled with one denied: both settle, the denied one never runs", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`const settled = await Promise.allSettled(["a", "b"].map((label) => tools.gated({ label })));
			return settled.map((s) => s.status === "fulfilled" ? s.value : "rejected: " + s.reason.message);`,
		);
		await untilParked(harness, 2);
		await answer(harness, "a", false);
		await untilParked(harness, 1);
		await answer(harness, "b");
		expect((await submission.wait(context)).status).toBe("done");
		expect(JSON.parse((await scriptResult(harness)).text)).toEqual([
			"rejected: Tool call blocked: denied",
			"gated b",
		]);
		expect(Object.fromEntries(chat.counters.effects)).toEqual({ b: 1 });
		await harness.close(context);
	});

	it("Promise.all whose first answer is a denial: the script fails at once and the other call is aborted", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(chat, ORDERED("all"));
		await untilParked(harness, 2);
		const b = await child(harness, "gated", "b");
		await answer(harness, "a", false);
		expect((await submission.wait(context)).status).toBe("done");
		const result = await scriptResult(harness);
		expect(result.isError).toBe(true);
		expect(result.text).toContain("denied");
		expect((await harness.getTask(b, context))?.state).toMatchObject({ outcome: { status: "aborted" } });
		expect(chat.counters.effects.size).toBe(0);
		await harness.close(context);
	});

	it("a callback that starts a third gated call: it parks on the first and the third", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`const a = tools.gated({ label: "a" });
			const b = tools.gated({ label: "b" }).then(async (value) => [value, await tools.gated({ label: "c" })]);
			return await Promise.all([a, b]);`,
		);
		await untilParked(harness, 2);
		const a = await child(harness, "gated", "a");
		await answer(harness, "b");
		const c = await child(harness, "gated", "c");
		expect(await untilParked(harness, 2)).toEqual([a, c]);
		await answer(harness, "c");
		expect(await untilParked(harness, 1)).toEqual([a]);
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		expect(JSON.parse((await scriptResult(harness)).text)).toEqual(["gated a", ["gated b", "gated c"]]);
		expect(chat.counters.vmStarts).toBe(4);
		await harness.close(context);
	});

	it("a nested call that awaits its own gated call keeps the script running; one that parks on it lets it park", async () => {
		for (const tool of ["nesting", "parking"] as const) {
			const chat = parkChat();
			const { harness, submission } = await start(chat, `return await tools.${tool}({ label: "g" });`);
			const outer = await child(harness, tool, "g");
			const inner = await untilStatus(harness, "gated", "g", "sleeping");
			if (tool === "nesting") {
				expect(await statusOf(harness, outer)).toBe("running");
				await running(harness);
			} else {
				expect(await untilParked(harness, 1)).toEqual([outer]);
				expect(await statusOf(harness, outer)).toBe("waiting");
			}
			await harness.signal(inner, Answer, "ok", { allow: true }, context);
			expect((await submission.wait(context)).status).toBe("done");
			expect((await scriptResult(harness)).text).toBe(`${tool} gated g`);
			expect(chat.counters.vmStarts).toBe(tool === "nesting" ? 1 : 2);
			await harness.close(context);
		}
	});

	it("parks on a call that parks in execute() (a sleep), and a nested call parked at its gates alike", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`return await Promise.all([tools.parker({ label: "p" }), tools.gated({ label: "a" })]);`,
		);
		await untilParked(harness, 2);
		const parker = await child(harness, "parker", "p");
		expect(await statusOf(harness, parker)).toBe("sleeping");
		await harness.signal(parker, Go, "go", { text: "went" }, context);
		await untilParked(harness, 1);
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		expect(JSON.parse((await scriptResult(harness)).text)).toEqual(["parker went", "gated a"]);
		await harness.close(context);
	});
});

describe("calls that ended while no VM ran", () => {
	/** Hold every attempt after the first until `both` resolves, so both calls end before the replay. */
	async function bothEndedFirst(chat: ParkChat, deliver: (harness: Harness, a: TaskId, b: TaskId) => Promise<void>) {
		let attempts = 0;
		const both = deferred();
		chat.hooks.beforeAttempt = async () => {
			if (++attempts > 1) await both.promise;
		};
		const { harness, submission } = await start(
			chat,
			`const order = []; const calls = ["a", "b"].map((label) => tools.gated({ label }).then((value) => { order.push(label); return value; }));
			return { first: await Promise.race(calls), all: await Promise.all(calls), order };`,
		);
		await untilParked(harness, 2);
		const [a, b] = [await child(harness, "gated", "a"), await child(harness, "gated", "b")];
		await deliver(harness, a, b);
		await eventually(
			async () => (await statusOf(harness, a)) === "terminal" && (await statusOf(harness, b)) === "terminal",
		);
		both.resolve();
		expect((await submission.wait(context)).status).toBe("done");
		const result = JSON.parse((await scriptResult(harness)).text) as { first: string; order: string[] };
		return { harness, result };
	}

	it("are delivered in the order they ended, B before A, in one batch", async () => {
		const chat = parkChat();
		const { harness, result } = await bothEndedFirst(chat, async (harness, a, b) => {
			await harness.signal(b, Answer, "ok", { allow: true }, context);
			await eventually(async () => (await statusOf(harness, b)) === "terminal");
			chat.clock.now += 1;
			await harness.signal(a, Answer, "ok", { allow: true }, context);
		});
		expect(result).toMatchObject({ first: "gated b", order: ["b", "a"] });
		expect(chat.counters.vmStarts).toBe(2);
		await harness.close(context);
	});

	it("that ended at the same time, B answered first, are delivered in call order", async () => {
		const chat = parkChat();
		const { harness, result } = await bothEndedFirst(chat, async (harness, a, b) => {
			// The clock stands still: both end at the same time.
			await harness.signal(b, Answer, "ok", { allow: true }, context);
			await eventually(async () => (await statusOf(harness, b)) === "terminal");
			await harness.signal(a, Answer, "ok", { allow: true }, context);
		});
		expect(result).toMatchObject({ first: "gated a", order: ["a", "b"] });
		await harness.close(context);
	});
});

describe("replay after a wake", () => {
	it("keeps the script's clock, randomness, globals, and store, and publishes store() writes once, on success", async () => {
		const chat = parkChat();
		const storage = new MemoryStorage();
		chat.setup.faux.setResponses([script(`store("pre", 7); return 0;`), DONE]);
		const { harness, root } = await openPark(chat, storage);
		await (await root.submit({ type: "input", content: "first" }, context)).wait(context);
		chat.setup.faux.setResponses([
			script(
				`const t0 = Date.now(); const r0 = Math.random(); store("x", r0);
				// A global's arguments are compared on replay: another clock, seed, or load() would diverge.
				await note({ t0, r0, pre: load("pre") });
				const a = await tools.gated({ label: "a" });
				store("y", a);
				return { same: load("x") === r0, t1: Date.now() > t0 };`,
			),
			DONE,
		]);
		const submission = await root.submit({ type: "input", content: "second" }, context);
		await untilParked(harness, 1);
		expect((await harness.snapshot(CodemodeStoreDoc, root.id, context))?.values).toEqual({ pre: 7 });
		chat.clock.now += 5_000;
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		const entries = await root.entries({}, 100, undefined, context);
		const last = entries.items.find((entry) => entry.model?.[0]?.role === "toolResult")!.model![0]!;
		expect(JSON.stringify(last)).toContain('{\\"same\\":true,\\"t1\\":true}');
		expect(chat.notes).toHaveLength(1);
		expect((await harness.snapshot(CodemodeStoreDoc, root.id, context))?.values).toMatchObject({
			pre: 7,
			y: "gated a",
		});
		await harness.close(context);
	});

	it("ends with the divergence error, admitting no call, when the journal no longer matches the script", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`await tools.fast({ label: "p" }); await tools.gated({ label: "a" }); return await tools.fast({ label: "q" });`,
		);
		await untilParked(harness, 1);
		const task = await scriptTask(harness);
		await harness.commit(async (tx) => {
			(await tx.doc(CodemodeJournalDoc, task)).entries[0]!.issuedAfter = 5;
		}, context);
		const nested = (await nestedByLabel(harness)).size;
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		const result = await scriptResult(harness);
		expect(result.isError).toBe(true);
		expect(result.text).toContain("took a different path");
		expect((await nestedByLabel(harness)).size).toBe(nested);
		expect(chat.counters.effects.get("q")).toBeUndefined();
		await harness.close(context);
	});

	it("ends without a VM when the code mode version changed while it was parked, and with one when the sandbox did", async () => {
		for (const change of ["version", "fingerprint"] as const) {
			const chat = parkChat();
			const { harness, submission } = await start(
				chat,
				`await tools.gated({ label: "a" }); return await tools.fast({ label: "q" });`,
			);
			await untilParked(harness, 1);
			const task = await scriptTask(harness);
			await harness.commit(async (tx) => {
				const run = await tx.doc(CodemodeRunDoc, task);
				if (change === "version") run.start!.version = 1;
				else run.start!.fingerprint = "another sandbox";
			}, context);
			await answer(harness, "a");
			expect((await submission.wait(context)).status).toBe("done");
			const result = await scriptResult(harness);
			expect(result.isError).toBe(true);
			expect(result.text).toContain("cannot resume");
			expect(chat.counters.vmStarts).toBe(change === "version" ? 1 : 2);
			expect(chat.counters.effects.get("q")).toBeUndefined();
			await harness.close(context);
		}
	});
});

describe("stock: calls the model makes, gated directly (no code mode)", () => {
	const round = (labels: readonly string[]) =>
		fauxAssistantMessage(
			labels.map((label, index) => fauxToolCall("gated", { label }, { id: `t${index}` })),
			{ stopReason: "toolUse" },
		);

	for (const mode of ["parallel", "sequential"] as const) {
		it(`a ${mode} round of two gated calls holds no invocation while they wait, answered B then A`, async () => {
			const chat = parkChat();
			chat.setup.settings.toolExecution = mode;
			chat.setup.faux.setResponses([round(["a", "b"]), DONE]);
			const { harness, root } = await openPark(chat, new MemoryStorage());
			const submission = await root.submit({ type: "input", content: "go" }, context);
			/** The gated call `label` once its gate parked it, and the Session inactive. */
			const parked = async (label: string) => {
				await eventually(
					async () =>
						chat.counters.gated.has(label) &&
						(await statusOf(harness, chat.counters.gated.get(label)!)) === "sleeping" &&
						!harness.wake().active,
				);
				return chat.counters.gated.get(label)!;
			};
			const a = await parked("a");
			if (mode === "parallel") {
				const b = await parked("b");
				await harness.signal(b, Answer, "ok", { allow: true }, context);
				await eventually(async () => (await statusOf(harness, b)) === "terminal");
				await eventually(() => !harness.wake().active);
			} else expect(chat.counters.gated.has("b")).toBe(false);
			// The run stays busy while its process may go.
			expect((await harness.snapshot(LiveDoc, root.id, context))?.run).toBeDefined();
			await harness.signal(a, Answer, "ok", { allow: true }, context);
			if (mode === "sequential") await harness.signal(await parked("b"), Answer, "ok", { allow: true }, context);
			expect((await submission.wait(context)).status).toBe("done");
			expect(Object.fromEntries(chat.counters.effects)).toEqual({ a: 1, b: 1 });
			expect(chat.counters.vmStarts).toBe(0);
			await harness.close(context);
		});
	}
});

/** Memory storage that holds the `count`th commit changing a code mode journal until `release()`. */
class JournalHold extends ControlledStorage {
	private readonly kinds = new Map<DocumentId, string>();
	private journalCommits = 0;
	readonly entered = deferred();
	private readonly gate = deferred();
	private readonly count: number;

	constructor(count: number) {
		super();
		this.count = count;
	}

	release(): void {
		this.gate.resolve();
	}

	override async commit(...args: Parameters<ControlledStorage["commit"]>) {
		const [batches] = args;
		for (const writes of batches)
			for (const write of writes)
				if (write.type === "document.create") this.kinds.set(write.record.id, write.record.kind);
		const journal = batches.some((writes) =>
			writes.some(
				(write) =>
					write.type === "document.change" && this.kinds.get(write.id) === CodemodeJournalDoc.definition.kind,
			),
		);
		if (journal && ++this.journalCommits === this.count) {
			this.entered.resolve();
			await this.gate.promise;
		}
		return super.commit(...args);
	}
}

describe("parking and the journal", () => {
	it("waits for the count of a result's drain to be recorded before it parks", async () => {
		const chat = parkChat();
		// Journal commits: the first run's count, the slow call's result, then the count after it (held). The status
		// watch is armed already: it was while the slow call ran.
		const storage = new JournalHold(3);
		chat.setup.faux.setResponses([
			script(`const a = tools.gated({ label: "a" }); await tools.slow({ label: "p" }); return await a;`),
			DONE,
		]);
		const { harness, root } = await openPark(chat, storage);
		const submission = await root.submit({ type: "input", content: "go" }, context);
		await untilStatus(harness, "gated", "a", "sleeping");
		chat.release("p");
		await storage.entered.promise;
		// The gated call is parked and the VM idle, the count's commit held (every Session read waits behind it): the
		// VM keeps running until the count is recorded.
		for (let turn = 0; turn < 20; turn++) await flush();
		expect(chat.counters.vmEnds).toBe(0);
		storage.release();
		await untilParked(harness, 1);
		// Parked with every count recorded: a replay checks it.
		const journal = await harness.snapshot(CodemodeJournalDoc, await scriptTask(harness), context);
		expect(journal?.entries.map((entry) => entry.issuedAfter)).toEqual([2]);
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		await harness.close(context);
	});
});

describe("the park decided at one point", () => {
	it("a global the script starts while the status watch is acquired keeps it running, and runs once", async () => {
		const chat = parkChat();
		const acquired = deferred();
		const release = deferred();
		chat.hooks.afterWatch = async () => {
			acquired.resolve();
			await release.promise;
		};
		const { harness, submission } = await start(
			chat,
			`const a = tools.gated({ label: "a" }); await tools.slow({ label: "b" }); return [await hold(), await a];`,
		);
		await acquired.promise;
		// While the watch is on its way: B ends, the script goes on and starts the global, which acts and waits.
		chat.release("b");
		await eventually(() => chat.counters.holds === 1);
		await untilStatus(harness, "gated", "a", "sleeping");
		release.resolve();
		for (let turn = 0; turn < 10; turn++) await flush();
		await running(harness);
		await answer(harness, "a");
		chat.unhold("held");
		expect((await submission.wait(context)).status).toBe("done");
		expect((await scriptResult(harness)).text).toBe('["held","gated a"]');
		expect(chat.counters.holds).toBe(1);
		expect(chat.counters.vmStarts).toBe(1);
		await harness.close(context);
	});

	it("a sandbox closed after the call parked, before code mode saw it: no park, the next process resumes the script", async () => {
		const chat = parkChat();
		const storage = new GatedParkStorage();
		// After the gated call's park commit, before code mode sees it: closing finishes the run at once, as a host's
		// shutdown does.
		storage.onGatedPark = () => void chat.sandbox.close();
		// The closed run's result reaches code mode only after the gated call's park has: the park check sees the run
		// finished, and must not park.
		const later = deferred();
		chat.hooks.beforeRunResult = () => later.promise;
		chat.setup.faux.setResponses([script(`return await tools.gated({ label: "a" });`), DONE]);
		const first = await openPark(chat, storage);
		const submission = await first.root.submit({ type: "input", content: "go" }, context);
		await eventually(() => chat.counters.vmEnds === 1);
		await untilStatus(first.harness, "gated", "a", "sleeping");
		for (let turn = 0; turn < 10; turn++) await flush();
		later.resolve();
		for (let turn = 0; turn < 10; turn++) await flush();
		// The run ended without the call deciding anything: it stays running until the Harness closes.
		expect(await statusOf(first.harness, await scriptTask(first.harness))).toBe("running");
		await first.harness.close(context);

		const next = parkChat();
		next.setup.faux.setResponses([DONE]);
		const second = await openPark(next, storage.reopen());
		await untilParked(second.harness, 1);
		await answer(second.harness, "a");
		expect((await (await second.harness.submission(submission.id, context))!.wait(context)).status).toBe("done");
		expect((await scriptResult(second.harness)).text).toBe("gated a");
		await second.harness.close(context);
	});
});

/** The root conversation's nested slots' statuses, by task. */
async function nestedSlots(harness: Harness): Promise<Map<TaskId, string>> {
	const slots = (await harness.snapshot(LiveDoc, 1 as never, context))?.nestedTools ?? [];
	return new Map(slots.map((slot) => [slot.taskId, slot.status]));
}

/** Until the code mode call is parked, whatever else runs (a gate asked again keeps the Session active). */
async function untilWaiting(harness: Harness): Promise<{ on: readonly TaskId[] }> {
	let found: { on: readonly TaskId[] } | undefined;
	await eventually(async () => {
		found = await parkedCall(harness);
		return found !== undefined;
	});
	return found!;
}

describe("a gate asked again counts as parked (by its slot)", () => {
	/** A second gate on `gated`: after the first answer it waits for `hold`, then sleeps on `second` until answered. */
	function secondGate(chat: ParkChat) {
		const entered = deferred();
		const hold = deferred();
		addHooks(chat.setup.registry, ToolTask, {
			beforeTool: async (call, api, hookContext) => {
				if (call.name !== "gated" || (await api.readSignal(Answer, "ok", hookContext)) === undefined)
					return undefined;
				if ((await api.readSignal(Answer, "second", hookContext)) !== undefined) return undefined;
				entered.resolve();
				await hold.promise;
				return { sleep: { signals: [Answer.key("second")] } };
			},
		});
		return { entered, hold };
	}

	it("parks while an answered call's gates run again, and stays parked when a second gate sleeps", async () => {
		const chat = parkChat();
		const { entered, hold } = secondGate(chat);
		const { harness, root, submission } = await start(
			chat,
			`return await Promise.all([tools.gated({ label: "a" }), tools.slow({ label: "b" })]);`,
		);
		const a = await untilStatus(harness, "gated", "a", "sleeping");
		await answer(harness, "a");
		await entered.promise;
		// A's gates run again (its task runs, its slot still `sleeping`); B ends: the script waits on A alone.
		chat.release("b");
		expect(await untilWaiting(harness)).toEqual({ on: [a] });
		expect((await harness.snapshot(LiveDoc, root.id, context))?.nestedTools?.[0]?.status).toBe("sleeping");
		hold.resolve();
		await eventually(async () => (await statusOf(harness, a)) === "sleeping" && !harness.wake().active);
		expect(await parkedCall(harness)).toEqual({ on: [a] });
		expect(chat.counters.vmEnds).toBe(chat.counters.vmStarts);
		await harness.signal(a, Answer, "second", { allow: true }, context);
		expect((await submission.wait(context)).status).toBe("done");
		expect(JSON.parse((await scriptResult(harness)).text)).toEqual(["gated a", "slow b"]);
		await harness.close(context);
	});

	it("parks while a registry publication asks a parked call's gates again", async () => {
		const chat = parkChat();
		const asked = deferred();
		const hold = deferred();
		let blocking = false;
		chat.hooks.beforeGate = async () => {
			if (!blocking) return;
			blocking = false;
			asked.resolve();
			await hold.promise;
		};
		const { harness, submission } = await start(
			chat,
			`return await Promise.all([tools.gated({ label: "a" }), tools.slow({ label: "b" })]);`,
		);
		const a = await untilStatus(harness, "gated", "a", "sleeping");
		blocking = true;
		addTool(chat.setup.registry, tool("unrelated"));
		await asked.promise;
		chat.release("b");
		expect(await untilWaiting(harness)).toEqual({ on: [a] });
		hold.resolve();
		await eventually(() => chat.counters.passes.filter((pass) => pass === "a:park").length === 2);
		await eventually(() => !harness.wake().active);
		expect(await parkedCall(harness)).toEqual({ on: [a] });
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		await harness.close(context);
	});

	it("starts no VM while open asks a parked call's gates again", async () => {
		const chat = parkChat();
		const storage = new ControlledStorage();
		const asked = deferred();
		const hold = deferred();
		let blocking = false;
		chat.hooks.beforeGate = async () => {
			if (!blocking) return;
			blocking = false;
			asked.resolve();
			await hold.promise;
		};
		chat.setup.faux.setResponses([script(`return await tools.gated({ label: "a" });`), DONE]);
		const first = await openPark(chat, storage);
		const submission = await first.root.submit({ type: "input", content: "go" }, context);
		await untilParked(first.harness, 1);
		await first.harness.close(context);
		blocking = true;
		const second = await openPark(chat, storage.reopen());
		await asked.promise;
		expect(second.harness.wake().active).toBe(true);
		expect(await parkedCall(second.harness)).toBeDefined();
		hold.resolve();
		await eventually(() => chat.counters.passes.length === 2 && !second.harness.wake().active);
		expect(chat.counters.vmStarts).toBe(1);
		await answer(second.harness, "a");
		expect((await (await second.harness.submission(submission.id, context))!.wait(context)).status).toBe("done");
		expect(chat.counters.vmStarts).toBe(2);
		await second.harness.close(context);
	});
});

describe("a call seen parked that runs again", () => {
	it("keeps the script running when another call parks: every call is read again before the park", async () => {
		const chat = parkChat();
		const bGate = deferred();
		const aBody = deferred();
		chat.hooks.beforeGate = async (label) => {
			if (label === "b") await bGate.promise;
		};
		chat.hooks.gatedBody = async (label) => {
			if (label === "a") await aBody.promise;
		};
		const { harness, submission } = await start(
			chat,
			`return await Promise.all([tools.gated({ label: "a" }), tools.gated({ label: "b" })]);`,
		);
		const a = await untilStatus(harness, "gated", "a", "sleeping");
		// A was seen parked (B's gate still runs). A is answered and runs its body; then B parks.
		await eventually(() => chat.counters.slotReads > 0);
		await answer(harness, "a");
		await eventually(async () => (await nestedSlots(harness)).get(a) === "running");
		bGate.resolve();
		await untilStatus(harness, "gated", "b", "sleeping");
		for (let turn = 0; turn < 10; turn++) await flush();
		expect(await parkedCall(harness)).toBeUndefined();
		expect(chat.counters.vmEnds).toBe(0);
		aBody.resolve();
		await untilParked(harness, 1);
		await answer(harness, "b");
		expect((await submission.wait(context)).status).toBe("done");
		expect(chat.counters.vmStarts).toBe(2);
		await harness.close(context);
	});
});

describe("slots that move", () => {
	it("finds a call's slot after a removal before it moved it, within one run of the script", async () => {
		const chat = parkChat();
		const { harness, root, submission } = await start(
			chat,
			// Slots: nesting p (it runs, waiting on its own gated call), that call, then gated q. P's end removes its
			// call's slot, so q moves up while the script runs; it then waits on q alone.
			`const p = tools.nesting({ label: "p" }); await hold(); const q = tools.gated({ label: "q" }); return [await p, await q];`,
		);
		const inner = await untilStatus(harness, "gated", "p", "sleeping");
		chat.unhold("held");
		const q = await untilStatus(harness, "gated", "q", "sleeping");
		await running(harness);
		await harness.signal(inner, Answer, "ok", { allow: true }, context);
		expect(await untilParked(harness, 1)).toEqual([q]);
		expect(chat.counters.vmStarts).toBe(1);
		expect((await harness.snapshot(LiveDoc, root.id, context))?.nestedTools?.map((slot) => slot.name)).toEqual([
			"nesting",
			"gated",
		]);
		await answer(harness, "q");
		expect((await submission.wait(context)).status).toBe("done");
		expect(JSON.parse((await scriptResult(harness)).text)).toEqual(["nesting gated p", "gated q"]);
		await harness.close(context);
	});
});

describe("costs and the reattached batch", () => {
	it("reads which held calls ended at one point: calls that end while the keys are read are one batch", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`const a = tools.gated({ label: "a" }), b = tools.gated({ label: "b" }), x = tools.gated({ label: "x" });
			const win = Promise.race([a, b]); await x; return await win;`,
		);
		const [a, b] = await untilParked(harness, 3);
		chat.hooks.afterSnapshot = async (key) => {
			if (key !== "c3") return;
			chat.hooks.afterSnapshot = undefined;
			// After the keys were read, before which of them ended is: A ends, then B.
			chat.clock.now += 1;
			await answer(harness, "a");
			await eventually(async () => (await statusOf(harness, a!)) === "terminal");
			chat.clock.now += 1;
			await answer(harness, "b");
			await eventually(async () => (await statusOf(harness, b!)) === "terminal");
		};
		await answer(harness, "x");
		expect((await submission.wait(context)).status).toBe("done");
		expect((await harness.getTask(a!, context))!.endedAt).toBeLessThan(
			(await harness.getTask(b!, context))!.endedAt!,
		);
		// X, A and B ended before the one read: A is delivered before B and wins.
		expect((await scriptResult(harness)).text).toBe("gated a");
		await harness.close(context);
	});

	it("reads each of 32 calls parking one after another about once, not the parked ones again on every park", async () => {
		const chat = parkChat();
		const n = 32;
		const opens = Array.from({ length: n }, () => deferred());
		// A gate on `fast` that parks each call once the test lets it, one after another.
		addHooks(chat.setup.registry, ToolTask, {
			beforeTool: async (call) => {
				if (call.name !== "fast") return undefined;
				await opens[Number(call.arguments.label)]!.promise;
				return { sleep: { signals: [Answer.key("ok")] } };
			},
		});
		const { harness, root } = await start(
			chat,
			`return (await Promise.all(Array.from({ length: ${n} }, (_, i) => tools.fast({ label: String(i) })))).length;`,
		);
		const sleeping = async () =>
			((await harness.snapshot(LiveDoc, root.id, context))?.nestedTools ?? []).filter(
				(slot) => slot.status === "sleeping",
			).length;
		await eventually(
			async () => ((await harness.snapshot(LiveDoc, root.id, context))?.nestedTools ?? []).length === n,
		);
		for (let index = 0; index < n; index++) {
			opens[index]!.resolve();
			await eventually(async () => (await sleeping()) === index + 1);
			for (let turn = 0; turn < 3; turn++) await flush();
		}
		await untilParked(harness, n);
		// Each call read until seen parked, each check stopping at the first not parked, and one last read of all.
		expect(chat.counters.slotReads).toBeLessThanOrEqual(3 * n);
		await root.abort(context);
		await harness.close(context);
	});

	it("reattaches 32 calls that ended while no VM ran with one key read each, in one batch, in call order", async () => {
		const chat = parkChat();
		const n = 32;
		const release = deferred();
		chat.hooks.beforeAttempt = async () => {
			if (chat.counters.attempts.length === 2) await release.promise;
		};
		const { harness, submission } = await start(
			chat,
			`const order = []; await Promise.all(Array.from({ length: ${n} }, (_, i) => tools.gated({ label: String(i) }).then(() => order.push(i)))); return order;`,
		);
		const ids = await untilParked(harness, n);
		// They all end at the same time, last first: ties go by call order.
		for (const id of [...ids].reverse()) await harness.signal(id, Answer, "ok", { allow: true }, context);
		for (const id of ids) await eventually(async () => (await statusOf(harness, id)) === "terminal");
		let keys = 0;
		chat.hooks.afterSnapshot = async (key) => {
			if (key?.startsWith("c") === true) keys++;
		};
		release.resolve();
		expect((await submission.wait(context)).status).toBe("done");
		expect(JSON.parse((await scriptResult(harness)).text)).toEqual(Array.from({ length: n }, (_, i) => i));
		expect(keys).toBe(n);
		expect(chat.counters.vmStarts).toBe(2);
		await harness.close(context);
	});
});
