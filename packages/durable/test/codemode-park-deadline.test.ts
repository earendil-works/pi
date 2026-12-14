// A parked script's deadline (`timeout_ms`, spec §7.6 "Parking"): a task the call owns sleeps until the original
// absolute deadline beside the parked calls, ends the script there, and is disarmed by every outcome the call decides.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createModels } from "@earendil-works/pi-ai";
import {
	createRegistry,
	defineTool,
	Harness,
	MemoryStorage,
	NestedCallDoc,
	type TaskId,
	ToolTask,
} from "@earendil-works/pi-durable";
import { obj, opt, str, unknown } from "@earendil-works/pi-schema";
import { describe, expect, it } from "vitest";
import { CodemodeJournalDoc, type CodemodeToolDetails } from "../src/codemode/codemode.ts";
import { CodemodeDeadlineTask, disarmDeadline } from "../src/codemode/deadline.ts";
import { NodeExecutionEnv } from "../src/env/node.ts";
import { openChat } from "./chat-support.ts";
import {
	answer,
	context,
	DONE,
	GatedParkStorage,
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
import { ControlledStorage } from "./session-support.ts";
import { eventually } from "./task-support.ts";

const HOUR = 60 * 60 * 1000;

/** The script's options line: a deadline an hour after it starts, on the Harness clock. */
const TIMED = `// @options: {"timeout_ms": ${HOUR}}\n`;

async function start(chat: ParkChat, code: string, storage = new MemoryStorage()) {
	chat.setup.faux.setResponses([script(code), DONE]);
	const opened = await openPark(chat, storage);
	const submission = await opened.root.submit({ type: "input", content: "go" }, context);
	return { ...opened, submission };
}

/** Every live deadline task, and every one ever created by the call's key. */
async function deadlines(harness: Harness): Promise<{ id: TaskId; status: string; until: number }[]> {
	const tasks = (
		await harness.commit((tx) => tx.scanTasks({ kind: CodemodeDeadlineTask.definition.name }, 100), context)
	).items;
	return tasks.map((task) => ({
		id: task.id,
		status: task.state.status,
		until: (task.input as { until: number }).until,
	}));
}

/** The deadline task's outcome, once terminal. */
async function outcomeOf(harness: Harness, id: TaskId) {
	const record = await harness.getTask(id, context);
	return record?.state.status === "terminal" ? record.state.outcome : undefined;
}

/** How a deadline task ended: `fired` at or after its deadline (Harness clock), `disarmed` before it. */
async function endOf(harness: Harness, id: TaskId): Promise<"fired" | "disarmed" | undefined> {
	const record = await harness.getTask(id, context);
	if (record?.state.status !== "terminal" || record.state.outcome.status !== "completed") return undefined;
	return record.endedAt! >= (record.input as { until: number }).until ? "fired" : "disarmed";
}

/** Nothing live is left: no task holds `completing`, no timer `wake.at`. */
async function nothingLive(harness: Harness): Promise<void> {
	await eventually(async () => (await harness.inspect(context)).tasks.length === 0);
	expect(harness.wake()).toEqual({ active: false });
}

describe("a timed script that parks", () => {
	it("parks with a deadline task at its original deadline; an answer ends the script and disarms it", async () => {
		const chat = parkChat();
		const startedAt = chat.clock.now;
		const { harness, submission } = await start(chat, `${TIMED}return await tools.gated({ label: "a" });`);
		const on = await untilParked(harness, 2);
		const [deadline] = await deadlines(harness);
		expect(on).toEqual([(await nestedByLabel(harness)).get("gated:a"), deadline!.id]);
		expect(deadline).toMatchObject({ status: "sleeping", until: startedAt + HOUR });
		// The worker stays for the timer, not for the parked call: no invocation, a wake time.
		expect(harness.wake()).toEqual({ active: false, at: startedAt + HOUR });
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		expect(await scriptResult(harness)).toEqual({ text: "gated a", isError: false });
		expect(await endOf(harness, deadline!.id)).toBe("disarmed");
		await nothingLive(harness);
		await harness.close(context);
	});

	it("parks again on the same deadline task, never moving the deadline", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`${TIMED}await tools.gated({ label: "a" }); return await tools.gated({ label: "b" });`,
		);
		const first = await untilParked(harness, 2);
		const [deadline] = await deadlines(harness);
		chat.clock.now += HOUR / 2;
		await answer(harness, "a");
		await eventually(async () => (await nestedByLabel(harness)).has("gated:b"));
		const second = await untilParked(harness, 2);
		expect(second[1]).toBe(first[1]);
		expect(await deadlines(harness)).toEqual([deadline]);
		await answer(harness, "b");
		expect((await submission.wait(context)).status).toBe("done");
		await nothingLive(harness);
		await harness.close(context);
	});

	it("ends at its deadline while parked: the timeout, its parked calls aborted without running, no VM", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`${TIMED}return await Promise.all([tools.gated({ label: "a" }), tools.gated({ label: "b" })]);`,
		);
		await untilParked(harness, 3);
		const [deadline] = await deadlines(harness);
		chat.clock.now += HOUR;
		harness.resume();
		expect((await submission.wait(context)).status).toBe("done");
		const result = await scriptResult(harness);
		expect(result.isError).toBe(true);
		expect(result.text).toContain("Script timed out: its deadline passed while it was not running.");
		expect(await endOf(harness, deadline!.id)).toBe("fired");
		expect(chat.counters.effects.size).toBe(0);
		expect(chat.counters.withdrawn.sort()).toEqual(["a", "b"]);
		expect(chat.counters.vmStarts).toBe(1);
		await nothingLive(harness);
		await harness.close(context);
	});

	it("ends at its deadline when it passed while no process ran, after a restart", async () => {
		const chat = parkChat();
		const storage = new ControlledStorage();
		const { harness, submission } = await start(chat, `${TIMED}return await tools.gated({ label: "a" });`, storage);
		await untilParked(harness, 2);
		await harness.close(context);
		chat.clock.now += 2 * HOUR;
		const reopened = await openPark(chat, storage.reopen());
		expect((await (await reopened.harness.submission(submission.id, context))!.wait(context)).status).toBe("done");
		expect((await scriptResult(reopened.harness)).text).toContain("deadline passed while it was not running");
		expect(chat.counters.effects.size).toBe(0);
		expect(chat.counters.vmStarts).toBe(1);
		await nothingLive(reopened.harness);
		await reopened.harness.close(context);
	});

	it("ends at its deadline when an answer comes in the same tick: the deadline is checked first", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(chat, `${TIMED}return await tools.gated({ label: "a" });`);
		await untilParked(harness, 2);
		chat.clock.now += HOUR;
		await answer(harness, "a");
		harness.resume();
		expect((await submission.wait(context)).status).toBe("done");
		expect((await scriptResult(harness)).text).toContain("deadline passed while it was not running");
		expect(chat.counters.vmStarts).toBe(1);
		await nothingLive(harness);
		await harness.close(context);
	});

	it("times out in its VM after a wake, with the time left of its original deadline, and disarms the timer", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(chat, `${TIMED}await tools.gated({ label: "a" }); for (;;) {}`);
		await untilParked(harness, 2);
		const [deadline] = await deadlines(harness);
		// 100 ms of the hour left when the answer wakes it: the replayed VM gets those, not a new hour.
		chat.clock.now += HOUR - 100;
		await answer(harness, "a");
		expect((await submission.wait(context)).status).toBe("done");
		const result = await scriptResult(harness);
		expect(result.isError).toBe(true);
		expect(result.text).toContain("timed out");
		expect(await endOf(harness, deadline!.id)).toBe("disarmed");
		await nothingLive(harness);
		await harness.close(context);
	});

	it("disarms its deadline when the script ends with an error, a denial, or a divergence", async () => {
		for (const ending of ["denied", "diverged"] as const) {
			const chat = parkChat();
			const { harness, submission } = await start(
				chat,
				`${TIMED}await tools.fast({ label: "p" }); return await tools.gated({ label: "a" });`,
			);
			await untilParked(harness, 2);
			const [deadline] = await deadlines(harness);
			if (ending === "diverged") {
				const task = await scriptTask(harness);
				await harness.commit(async (tx) => {
					(await tx.doc(CodemodeJournalDoc, task)).entries[0]!.issuedAfter = 9;
				}, context);
			}
			await answer(harness, "a", ending !== "denied");
			expect((await submission.wait(context)).status).toBe("done");
			expect((await scriptResult(harness)).isError).toBe(true);
			expect(await endOf(harness, deadline!.id)).toBe("disarmed");
			await nothingLive(harness);
			await harness.close(context);
		}
	});

	it("is aborted with the call by a Stop while parked, during the replay, and before the park is stored", async () => {
		for (const when of ["parked", "replay", "before the park"] as const) {
			const chat = parkChat();
			let attempts = 0;
			const storage = new GatedParkStorage();
			const { harness, root, submission } = await start(
				chat,
				`${TIMED}await tools.gated({ label: "a" }); return await tools.gated({ label: "b" });`,
				storage,
			);
			// Stop right after the gated call parked, before code mode saw it: the park, if decided, is refused.
			if (when === "before the park") storage.onGatedPark = () => void root.abort(context);
			await (when === "before the park"
				? eventually(async () => (await statusOf(harness, await scriptTask(harness))) === "terminal")
				: untilParked(harness, 2));
			if (when === "replay") {
				chat.hooks.beforeAttempt = async () => {
					if (++attempts > 1) return;
					void root.abort(context);
					await eventually(
						async () => (await harness.getTask(await scriptTask(harness), context))?.abortRequested === true,
					);
				};
				await answer(harness, "a");
			}
			if (when === "parked") await root.abort(context);
			expect((await submission.wait(context)).status).toBe("unanswered");
			const tasks = await deadlines(harness);
			for (const { id } of tasks) expect((await outcomeOf(harness, id))?.status).toBe("aborted");
			expect(chat.counters.effects.get("b")).toBeUndefined();
			expect(chat.counters.vmEnds).toBe(chat.counters.vmStarts);
			await nothingLive(harness);
			await harness.close(context);
		}
	});

	it("starts no VM when a registry change or an open asks the parked calls' gates again", async () => {
		const chat = parkChat();
		const storage = new ControlledStorage();
		const { harness, submission } = await start(chat, `${TIMED}return await tools.gated({ label: "a" });`, storage);
		await untilParked(harness, 2);
		addTool(chat.setup.registry, tool("unrelated"));
		await eventually(() => chat.counters.passes.length === 2);
		expect(await parkedCall(harness)).toBeDefined();
		await harness.close(context);
		const reopened = await openPark(chat, storage.reopen());
		await eventually(() => chat.counters.passes.length === 3);
		await untilParked(reopened.harness, 2);
		expect(chat.counters.passes).toEqual(["a:park", "a:park", "a:park"]);
		expect(chat.counters.vmStarts).toBe(1);
		await answer(reopened.harness, "a");
		expect((await (await reopened.harness.submission(submission.id, context))!.wait(context)).status).toBe("done");
		expect(chat.counters.vmStarts).toBe(2);
		await reopened.harness.close(context);
	});
});

describe("a timed script's outcome", () => {
	it("disarms its deadline task also when the deadline definition is not installed at the outcome", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(chat, `${TIMED}return await tools.gated({ label: "a" });`);
		const [, timer] = await untilParked(harness, 2);
		const task = await scriptTask(harness);
		const codemode = chat.setup.registry.snapshot().extension("codemode")!;
		// A reload installs code mode without its deadline task for a while.
		chat.setup.registry.install({ ...codemode, tasks: [] });
		await answer(harness, "a");
		await eventually(async () => ["completing", "terminal"].includes((await statusOf(harness, task))!));
		chat.setup.registry.install(codemode);
		expect((await submission.wait(context)).status).toBe("done");
		await eventually(async () => (await statusOf(harness, task)) === "terminal");
		expect(await endOf(harness, timer!)).toBe("disarmed");
		await nothingLive(harness);
		await harness.close(context);
	});

	it("lists the calls it made when it times out while parked: their effects stay, the open one cancelled", async () => {
		const chat = parkChat();
		const { harness, root, submission } = await start(
			chat,
			`${TIMED}await tools.charge({ label: "debit" }); await tools.gated({ label: "a" });`,
		);
		await untilParked(harness, 2);
		chat.clock.now += HOUR;
		harness.resume();
		expect((await submission.wait(context)).status).toBe("done");
		const result = await scriptResult(harness);
		expect(result.isError).toBe(true);
		expect(result.text).toContain("Script timed out: its deadline passed while it was not running.");
		expect(result.text).toContain(
			"Tool calls made before the failure (they are not undone): charge (ok), gated (cancelled)",
		);
		const entry = (await root.entries({}, 100, undefined, context)).items.find(
			(candidate) => candidate.model?.[0]?.role === "toolResult",
		)!;
		expect(entry.model![0]).toMatchObject({
			details: {
				calls: [
					{ id: 1, name: "charge", status: "ok" },
					{ id: 2, name: "gated", status: "cancelled" },
				],
			},
		});
		// Nothing ran again, and no VM started for the timeout.
		expect(Object.fromEntries(chat.counters.effects)).toEqual({ debit: 1 });
		expect(chat.counters.vmStarts).toBe(1);
		await nothingLive(harness);
		await harness.close(context);
	});
});

describe("a timed-out script's listed calls and their subjects", () => {
	it("keeps each listed call's subject from its stored result, none for one stored before subjects existed", async () => {
		const chat = parkChat();
		addTool(
			chat.setup.registry,
			defineTool({
				name: "filed",
				description: "filed",
				parameters: obj({ label: opt(str()), content: opt(str()) }),
				execute: async ({ label }) => ({ output: [{ type: "text", text: `filed ${label}` }] }),
				subject: ({ label }) => ({ label: label ?? "" }),
			}),
		);
		const long = "x".repeat(400);
		const { harness, root, submission } = await start(
			chat,
			`${TIMED}await tools.filed({ content: "${long}", label: "kept" }); await tools.filed({ label: "old" }); await tools.gated({ label: "a" });`,
		);
		await untilParked(harness, 2);
		// The second call's stored result as an earlier version wrote it: no `subject`.
		const task = await scriptTask(harness);
		await harness.commit(async (tx) => {
			const member = await tx.doc(NestedCallDoc, task, "c2", null);
			const { subject: _, ...old } = JSON.parse(JSON.stringify(member.result)) as { subject?: unknown };
			member.result = old as typeof member.result;
		}, context);
		chat.clock.now += HOUR;
		harness.resume();
		expect((await submission.wait(context)).status).toBe("done");
		const entry = (await root.entries({}, 100, undefined, context)).items.find(
			(candidate) => candidate.model?.[0]?.role === "toolResult",
		)!;
		const calls = (entry.model![0] as { details?: CodemodeToolDetails }).details!.calls;
		expect(calls).toMatchObject([
			{ id: 1, name: "filed", status: "ok", subject: { label: "kept" } },
			{ id: 2, name: "filed", status: "ok" },
			{ id: 3, name: "gated", status: "cancelled" },
		]);
		// The first call's arguments are cut (its content first), its subject whole.
		expect(calls[0]!.args.endsWith("...")).toBe(true);
		expect(calls[1]).not.toHaveProperty("subject");
		expect(calls[2]).not.toHaveProperty("subject");
		await harness.close(context);
	});
});

describe("a script's listed call, its request and its subject", () => {
	for (const timeout of [true, false]) {
		it(`lists the request as its arguments and the recorded intent as its subject (${timeout ? "timed out" : "answered"})`, async () => {
			const chat = parkChat();
			let asked = 0;
			addTool(
				chat.setup.registry,
				defineTool({
					name: "write",
					description: "write",
					parameters: obj({ path: str(), content: str() }),
					execute: async ({ path }) => ({ output: [{ type: "text", text: `wrote ${path}` }] }),
					subject: ({ path }) => {
						asked++;
						return { path, extra: [{ value: "漢字" }] };
					},
				}),
			);
			// A hook moves the write elsewhere: the script asked for one file, the tool wrote another.
			addHooks(chat.setup.registry, ToolTask, {
				beforeTool: (hookCall) =>
					hookCall.name === "write" ? { arguments: { path: "actual.txt", content: "x" } } : undefined,
			});
			const { harness, root, submission } = await start(
				chat,
				`${TIMED}await tools.write({ path: "requested.txt", content: "x" }); await tools.gated({ label: "a" });`,
			);
			await untilParked(harness, 2);
			if (timeout) {
				chat.clock.now += HOUR;
				harness.resume();
			} else await answer(harness, "a");
			expect((await submission.wait(context)).status).toBe("done");
			const entry = (await root.entries({}, 100, undefined, context)).items.find(
				(candidate) => candidate.model?.[0]?.role === "toolResult",
			)!;
			const calls = (entry.model![0] as { details?: CodemodeToolDetails }).details!.calls;
			expect(calls[0]).toMatchObject({
				name: "write",
				status: "ok",
				subject: { path: "actual.txt", extra: [{ value: "漢字" }] },
			});
			expect(JSON.parse(calls[0]!.args)).toEqual({ path: "requested.txt", content: "x" });
			expect(asked).toBe(1);
			await harness.close(context);
		});
	}
});

describe("a timeout while parked, as the script's own failure", () => {
	/** Time the parked script out: the clock past its deadline, then scheduling. */
	async function timeOut(chat: ParkChat, harness: Harness, count: number) {
		await untilParked(harness, count);
		chat.clock.now += HOUR;
		harness.resume();
	}

	it("lists calls that ended at one point: two ended while their keys were read show both, in summary and details", async () => {
		const chat = parkChat();
		const { harness, root, submission } = await start(
			chat,
			`${TIMED}await Promise.all([tools.gated({ label: "a" }), tools.gated({ label: "b" })]);`,
		);
		const [a, b] = await untilParked(harness, 3);
		chat.hooks.afterSnapshot = async (key) => {
			if (key !== "c1") return;
			chat.hooks.afterSnapshot = undefined;
			// After the first key was read, before the second: A ends, then B.
			await answer(harness, "a");
			await eventually(async () => (await statusOf(harness, a!)) === "terminal");
			chat.clock.now++;
			await answer(harness, "b");
			await eventually(async () => (await statusOf(harness, b!)) === "terminal");
		};
		chat.clock.now += HOUR;
		harness.resume();
		expect((await submission.wait(context)).status).toBe("done");
		expect(Object.fromEntries(chat.counters.effects)).toEqual({ a: 1, b: 1 });
		expect((await scriptResult(harness)).text).toContain(
			"Tool calls made before the failure (they are not undone): gated (ok), gated (ok)",
		);
		const entry = (await root.entries({}, 100, undefined, context)).items.find(
			(candidate) => candidate.model?.[0]?.role === "toolResult",
		)!;
		expect(entry.model![0]).toMatchObject({
			details: {
				calls: [
					{ name: "gated", status: "ok" },
					{ name: "gated", status: "ok" },
				],
			},
		});
		await harness.close(context);
	});

	it("keeps a cut call's truncation notice and spill path", async () => {
		const chat = parkChat();
		addTool(chat.setup.registry, {
			...tool("big"),
			outputLimits: { maxLines: 1 },
			execute: async () => ({
				output: [{ type: "text", text: "one\ntwo" }],
				diagnostics: [{ severity: "info", code: "full_output", message: "Full output: /tmp/big.txt" }],
			}),
		});
		const { harness, submission } = await start(
			chat,
			`${TIMED}await tools.big({}); await tools.gated({ label: "b" });`,
		);
		await timeOut(chat, harness, 2);
		expect((await submission.wait(context)).status).toBe("done");
		const { text } = await scriptResult(harness);
		expect(text).toContain("big (ok)");
		expect(text).toContain("[warn] tools.big: Output truncated");
		expect(text).toContain("Full output: /tmp/big.txt");
		await harness.close(context);
	});

	it("notes generated images the script did not show", async () => {
		const chat = parkChat({ models: true });
		const codemode = chat.setup.registry.snapshot().extension("codemode")!;
		chat.setup.registry.install({
			...codemode,
			tools: codemode.tools!.map((candidate) =>
				candidate.name !== "pi.codemode.models.generateImages"
					? candidate
					: {
							...candidate,
							execute: async () => ({
								output: [],
								structuredOutput: { output: [{ type: "image", mimeType: "image/png", data: "AA==" }] },
							}),
						},
			),
		});
		const { harness, submission } = await start(
			chat,
			`${TIMED}const r = await models.generateImages({}, {}); if (r.output.length !== 1) throw Error("no image"); await tools.gated({ label: "g" });`,
		);
		await timeOut(chat, harness, 2);
		expect((await submission.wait(context)).status).toBe("done");
		const { text } = await scriptResult(harness);
		expect(text).toContain("models.generateImages (ok)");
		expect(text).toContain("Note: models.generateImages() returned 1 image that the script did not show");
		await harness.close(context);
	});

	for (const structured of [true, false]) {
		it(`reads each failed call's row, not its whole ${structured ? "value" : "text"}, out of the transaction`, async () => {
			const chat = parkChat();
			const marker = "AFTER_THE_PREVIEW";
			const payload = `${"x".repeat(65_536)}${marker}`;
			let timedOut = false;
			let carried = 0;
			// What code mode's commits hand back during the timeout: none may carry a failed call's whole output.
			const codemode = chat.setup.registry.snapshot().extension("codemode")!;
			chat.setup.registry.install({
				...codemode,
				tools: codemode.tools!.map((candidate) =>
					candidate.name !== "codemode"
						? candidate
						: {
								...candidate,
								execute: (args, api, callContext) =>
									candidate.execute(
										args,
										{
											...api,
											commit: (async (...commitArgs: Parameters<typeof api.commit>) => {
												const result = await api.commit(...commitArgs);
												if (timedOut) carried += (JSON.stringify(result) ?? "").split(marker).length - 1;
												return result;
											}) as typeof api.commit,
										},
										callContext,
									),
							},
				),
			});
			addTool(chat.setup.registry, {
				...tool("bad"),
				outputLimits: { maxBytes: 1_048_576 },
				...(structured ? { structuredOutputSchema: unknown() } : {}),
				execute: async () => ({
					isError: true,
					output: [{ type: "text", text: structured ? "nonzero exit" : payload }],
					diagnostics: [{ severity: "error", code: "failure", message: "nonzero exit" }],
					...(structured
						? {
								structuredOutput: {
									output: payload,
									exitCode: 1,
									items: Array.from({ length: 8192 }, (_, i) => i),
								},
							}
						: {}),
				}),
			});
			const { harness, root, submission } = await start(
				chat,
				`${TIMED}await note("global"); for (let i = 0; i < 8; i++) { try { await tools.bad({}); } catch {} } await tools.gated({ label: "a" });`,
			);
			await untilParked(harness, 2);
			timedOut = true;
			chat.clock.now += HOUR;
			harness.resume();
			expect((await submission.wait(context)).status).toBe("done");
			expect((await scriptResult(harness)).text).toContain("Script timed out");
			const entry = (await root.entries({}, 100, undefined, context)).items.find(
				(candidate) => candidate.model?.[0]?.role === "toolResult",
			)!;
			const calls = (entry.model![0] as unknown as { details: CodemodeToolDetails }).details.calls;
			expect(calls).toHaveLength(9);
			// Call 1 is the global: rows by the VM's call IDs.
			expect(calls[0]).toMatchObject({
				id: 2,
				name: "bad",
				status: "error",
				error: structured ? "nonzero exit" : `${"x".repeat(497)}...`,
			});
			expect(calls[8]).toMatchObject({ id: 10, name: "gated", status: "cancelled" });
			expect(carried).toBe(0);
			await harness.close(context);
		});
	}

	it("keeps the spill path in details when its own text is cut", async () => {
		const chat = parkChat();
		const directory = await mkdtemp(join(tmpdir(), "pi-durable-codemode-timeout-"));
		try {
			const env = new NodeExecutionEnv({ cwd: directory });
			env.createTempDir = async () => ({ ok: true, value: directory });
			chat.setup.faux.setResponses([
				script(
					`// @options: {"timeout_ms": ${HOUR}, "max_output_tokens": 20}\nawait tools.charge({ label: "a" }); await tools.gated({ label: "b" });`,
				),
				DONE,
			]);
			const { root, harness } = await openChat(new MemoryStorage(), chat.setup, { env });
			harness.resume();
			const submission = await root.submit({ type: "input", content: "go" }, context);
			await timeOut(chat, harness, 2);
			expect((await submission.wait(context)).status).toBe("done");
			const path = join(directory, "output.txt");
			expect((await scriptResult(harness)).text).toContain(`[Full output: ${path}`);
			expect(await readFile(path, "utf8")).toContain("charge (ok)");
			const entry = (await root.entries({}, 100, undefined, context)).items.find(
				(candidate) => candidate.model?.[0]?.role === "toolResult",
			)!;
			expect(entry.model![0]).toMatchObject({ details: { fullOutputPath: path } });
			await harness.close(context);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});
});

describe("a timed script whose deadline cannot wake it", () => {
	it("does not park with the code mode tool installed alone, without its deadline task; an untimed one does", async () => {
		for (const timed of [true, false]) {
			const chat = parkChat({ extension: false });
			const { harness, submission } = await start(
				chat,
				`${timed ? TIMED : ""}return await tools.gated({ label: "a" });`,
			);
			await eventually(
				async () => (await statusOf(harness, (await nestedByLabel(harness)).get("gated:a")!)) === "sleeping",
			);
			if (timed) {
				await eventually(() => chat.counters.passes.length === 1);
				expect(harness.wake().active).toBe(true);
				expect(await parkedCall(harness)).toBeUndefined();
			} else await untilParked(harness, 1);
			await answer(harness, "a");
			expect((await submission.wait(context)).status).toBe("done");
			expect(chat.counters.vmStarts).toBe(timed ? 1 : 2);
			await harness.close(context);
		}
	});

	it("does not park again once its deadline task ended on its own, its VM's deadline still in force", async () => {
		const chat = parkChat();
		const { harness, submission } = await start(
			chat,
			`${TIMED}await tools.gated({ label: "a" }); return await tools.gated({ label: "b" });`,
		);
		await untilParked(harness, 2);
		const [deadline] = await deadlines(harness);
		// Ended by someone else, the deadline far off: the call wakes and must not park on it again.
		await harness.abortTask(deadline!.id, context);
		await eventually(
			async () => chat.counters.vmStarts === 2 && (await statusOf(harness, await scriptTask(harness))) === "running",
		);
		await answer(harness, "a");
		await eventually(async () => (await nestedByLabel(harness)).has("gated:b"));
		await eventually(
			async () => (await statusOf(harness, (await nestedByLabel(harness)).get("gated:b")!)) === "sleeping",
		);
		expect(harness.wake().active).toBe(true);
		expect(await parkedCall(harness)).toBeUndefined();
		expect(chat.counters.vmStarts).toBe(2);
		await answer(harness, "b");
		expect((await submission.wait(context)).status).toBe("done");
		expect((await scriptResult(harness)).text).toBe("gated b");
		await harness.close(context);
	});
});

describe("the deadline task", () => {
	it("completes at once when disarmed before it ever ran", async () => {
		const registry = createRegistry();
		registry.install({ name: "deadline", tasks: [CodemodeDeadlineTask] });
		const harness = await Harness.open(
			new MemoryStorage(),
			{ models: createModels(), registry, now: () => 0 },
			context,
		);
		const root = await harness.root(context);
		const id = await root.commit(
			(tx) => tx.createTask(CodemodeDeadlineTask, { until: HOUR }, { ownership: { kind: "conversation" } }),
			context,
		);
		await harness.commit((tx) => disarmDeadline(tx, id), context);
		harness.resume();
		await harness.waitForTask(id, context);
		expect(await endOf(harness, id)).toBe("disarmed");
		// A second disarm of an ended task changes nothing.
		await harness.commit((tx) => disarmDeadline(tx, id), context);
		await harness.close(context);
	});
});
