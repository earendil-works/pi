// A nested call's summary (`ToolRegistration.summarize()`, `NestedToolExecutionResult.summary`, spec §7.3): what a
// caller that lists its calls keeps of one, from its final arguments. Kept for every ending after intent (done, an
// error result, a throw, aborted while running, aborted while parked, interrupted by a restart, cut off `restartLimit`
// times), none before intent (unresolved, invalid, blocked, aborted at its gate) and none for a model-issued call;
// called once per settling; at most 1,024 characters of compact JSON, a longer one or a throw dropped whole with a
// `summary_dropped` warning; none for a tool without `summarize`; and a stored result written before summaries existed
// reads as one without.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AssistantMessage, fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import {
	defineTool,
	type JsonObject,
	MemoryStorage,
	NestedCallDoc,
	type NestedToolExecutionResult,
	type Storage,
	type ToolRegistration,
	ToolTask,
} from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";
import { afterEach, describe, expect, it } from "vitest";
import { openNodeSqliteStorage } from "../src/storage/sqlite/node.ts";
import { type ChatSetup, chatSetup, openChat } from "./chat-support.ts";
import { addHooks, addTool } from "./harness-support.ts";
import { nestedResults } from "./live-support.ts";
import { context } from "./session-support.ts";
import { aborted, deferred } from "./task-support.ts";

const Parameters = obj({ path: opt(str()), content: opt(str()) });
type Tool = ToolRegistration<typeof Parameters>;

/** A file-like tool whose summary is the path it acts on, counting its `summarize()` calls. */
function fileTool(name: string, execute: Tool["execute"], extra: Partial<Tool> = {}) {
	const summaries = { calls: 0 };
	const registration = defineTool({
		name,
		description: name,
		parameters: Parameters,
		execute,
		summarize: (args) => {
			summaries.calls++;
			return { path: args.path ?? "" };
		},
		...extra,
	});
	return { registration, summaries };
}

/** A caller that runs `calls` as nested calls one after another and keeps their results. */
function caller(setup: ChatSetup, calls: readonly { name: string; args: JsonObject }[], extra: Partial<Tool> = {}) {
	const results: NestedToolExecutionResult[] = [];
	addTool(
		setup.registry,
		defineTool({
			name: "batch",
			description: "batch",
			parameters: Parameters,
			execute: async (_args, api, callContext) => {
				for (const each of calls) results.push(await api.executeTool(each.name, each.args, callContext));
				return {};
			},
			...extra,
		}),
	);
	return results;
}

function call(name: string, args: JsonObject = {}): AssistantMessage {
	return fauxAssistantMessage([fauxToolCall(name, args, { id: "c1" })], { stopReason: "toolUse" });
}

const DONE = fauxAssistantMessage([fauxText("done")]);

async function runOnce(setup: ChatSetup, responses: AssistantMessage[]) {
	setup.faux.setResponses(responses);
	const { harness, root } = await openChat(new MemoryStorage(), setup);
	const settled = await (await root.submit({ type: "input", content: "go" }, context)).wait(context);
	expect(settled.status).toBe("done");
	return harness;
}

const WROTE: Tool["execute"] = async (args) => ({ output: [{ type: "text", text: `wrote ${args.path}` }] });

const directories = new Set<string>();

afterEach(async () => {
	for (const directory of directories) await rm(directory, { recursive: true, force: true });
	directories.clear();
});

async function sqlitePath(): Promise<string> {
	const directory = await mkdtemp(join(tmpdir(), "pi-durable-nested-summary-"));
	directories.add(directory);
	return join(directory, "session.sqlite");
}

/** Storages of killed Harnesses, never closed by them: closed after each test. */
const killed = new Set<Storage>();

afterEach(async () => {
	for (const storage of killed) await storage.close(context).catch(() => {});
	killed.clear();
});

/**
 * Open a chat over the SQLite file at `path`; `kill()` is a crash: every later storage call hangs, so the Harness writes
 * nothing more, not even what a close writes for the tasks it stops.
 */
async function openKillable(path: string, setup: ChatSetup) {
	const inner = await openNodeSqliteStorage(path);
	let dead = false;
	const storage = new Proxy(inner, {
		get(target, property) {
			const value = Reflect.get(target, property, target);
			if (typeof value !== "function") return value;
			return (...args: unknown[]) => (dead ? new Promise(() => {}) : value.apply(target, args));
		},
	});
	const opened = await openChat(storage, setup);
	const kill = (): void => {
		dead = true;
		killed.add(inner);
	};
	return { ...opened, kill };
}

describe("a nested call's summary, by its ending", () => {
	it("keeps the summary of a call that completed, from its final arguments", async () => {
		const setup = chatSetup();
		// Repaired, then replaced by a hook: the summary reads what the call ran with.
		const write = fileTool("write", WROTE, {
			prepareArguments: (args) => ({ ...(args as JsonObject), path: `./${(args as { path: string }).path}` }),
		});
		addTool(setup.registry, write.registration);
		addHooks(setup.registry, ToolTask, {
			beforeTool: (hookCall) =>
				hookCall.parent === undefined
					? undefined
					: { arguments: { ...hookCall.arguments, path: `${hookCall.arguments.path}.md` } },
		});
		const results = caller(setup, [{ name: "write", args: { path: "notes", content: "x".repeat(5000) } }]);
		const harness = await runOnce(setup, [call("batch"), DONE]);
		expect(results[0]).toMatchObject({ isError: false, summary: { path: "./notes.md" }, diagnostics: [] });
		expect(write.summaries.calls).toBe(1);
		await harness.close(context);
	});

	it("keeps the summary of a call that returned an error result, and of one that threw", async () => {
		const setup = chatSetup();
		addTool(
			setup.registry,
			fileTool("refused", async () => ({ output: [{ type: "text", text: "read-only" }], isError: true }))
				.registration,
		);
		addTool(
			setup.registry,
			fileTool("throws", async () => {
				throw new Error("disk full");
			}).registration,
		);
		const results = caller(setup, [
			{ name: "refused", args: { path: "a.txt" } },
			{ name: "throws", args: { path: "b.txt" } },
		]);
		const harness = await runOnce(setup, [call("batch"), DONE]);
		expect(results.map((result) => [result.isError, result.summary, result.diagnostics.at(-1)?.code])).toEqual([
			[true, { path: "a.txt" }, undefined],
			[true, { path: "b.txt" }, "tool_error"],
		]);
		await harness.close(context);
	});

	it("keeps the summary of a call aborted while it ran, and of one aborted while it was parked", async () => {
		const setup = chatSetup();
		const running = deferred();
		addTool(
			setup.registry,
			fileTool("hang", async (_args, _api, callContext) => {
				running.resolve();
				return aborted(callContext.abortSignal!);
			}).registration,
		);
		const parked = deferred();
		addTool(
			setup.registry,
			fileTool("park", async () => {
				parked.resolve();
				// A park for the call's own time: only its caller's end aborts it.
				return { kind: "sleep", until: Date.now() + 60 * 60 * 1000 };
			}).registration,
		);
		addTool(
			setup.registry,
			defineTool({
				name: "batch",
				description: "batch",
				parameters: Parameters,
				execute: async (_args, api, callContext) => {
					const left = [
						api.executeTool("hang", { path: "running.txt" }, callContext),
						api.executeTool("park", { path: "parked.txt" }, callContext),
					];
					for (const each of left) each.catch(() => {});
					await Promise.all([running.promise, parked.promise]);
					// Returning leaves both: the caller aborts them before it settles.
					return {};
				},
			}),
		);
		setup.faux.setResponses([call("batch"), DONE]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		const stored = nestedResults(harness);
		const settled = await (await root.submit({ type: "input", content: "go" }, context)).wait(context);
		expect(settled.status).toBe("done");
		await harness.waitForIdle(context);
		const ended = [...stored.values()].map((result) => [
			result.summary?.path,
			result.diagnostics.map((each) => each.code),
		]);
		expect(ended.sort()).toEqual([
			["parked.txt", ["aborted"]],
			["running.txt", ["aborted"]],
		]);
		await harness.close(context);
	});

	it("keeps the summary of a call a restart interrupted", async () => {
		const path = await sqlitePath();
		const setup = chatSetup();
		const running = deferred();
		let runs = 0;
		addTool(
			setup.registry,
			fileTool("unsafe", async (_args, _api, callContext) => {
				running.resolve();
				return aborted(callContext.abortSignal!);
			}).registration,
		);
		const results = caller(setup, [{ name: "unsafe", args: { path: "half.txt" } }], {
			replay: "safe",
			execute: async (_args, api, callContext) => {
				runs++;
				results.push(await api.executeTool("unsafe", { path: "half.txt" }, callContext));
				return {};
			},
		});
		setup.faux.setResponses([call("batch"), DONE]);
		let opened = await openChat(await openNodeSqliteStorage(path), setup);
		const id = (await opened.root.submit({ type: "input", content: "go" }, context)).id;
		await running.promise;
		await opened.harness.close(context);
		opened = await openChat(await openNodeSqliteStorage(path), setup);
		opened.harness.resume();
		expect((await (await opened.harness.submission(id, context))!.wait(context)).status).toBe("done");
		expect(runs).toBe(2);
		expect(results.at(-1)).toMatchObject({
			isError: true,
			summary: { path: "half.txt" },
			diagnostics: [expect.objectContaining({ code: "interrupted" })],
		});
		await opened.harness.close(context);
	});

	it("keeps the summary of a call cut off restartLimit times, which ends without running again", async () => {
		const path = await sqlitePath();
		const setup = chatSetup();
		setup.settings.restartLimit = 1;
		const running = deferred();
		let runs = 0;
		addTool(
			setup.registry,
			fileTool(
				"heavy",
				async (_args, _api, callContext) => {
					runs++;
					running.resolve();
					return aborted(callContext.abortSignal!);
				},
				{ replay: "safe" },
			).registration,
		);
		// The caller parks on the call, so the crash cuts off only the call.
		const results: NestedToolExecutionResult[] = [];
		addTool(
			setup.registry,
			defineTool({
				name: "batch",
				description: "batch",
				parameters: Parameters,
				execute: async (_args, api, callContext) => {
					const handle = await api.executeTool("heavy", { path: "big.bin" }, callContext, {
						key: "h",
						wait: false,
					});
					if (api.wake === undefined) return { kind: "wait", on: [handle.taskId], policy: "any" };
					results.push(await handle.result(callContext));
					return {};
				},
			}),
		);
		setup.faux.setResponses([call("batch"), DONE]);
		let opened = await openKillable(path, setup);
		opened.harness.resume();
		const id = (await opened.root.submit({ type: "input", content: "go" }, context)).id;
		await running.promise;
		opened.kill();
		opened = await openKillable(path, setup);
		opened.harness.resume();
		expect((await (await opened.harness.submission(id, context))!.wait(context)).status).toBe("done");
		expect(runs).toBe(1);
		expect(results[0]).toMatchObject({
			isError: true,
			summary: { path: "big.bin" },
			diagnostics: [expect.objectContaining({ code: "restart_limit" })],
		});
		await opened.harness.close(context);
	});

	it("has no summary for a call that never reached intent: unresolved, invalid, or blocked", async () => {
		const setup = chatSetup();
		const write = fileTool("write", WROTE);
		addTool(setup.registry, write.registration);
		addHooks(setup.registry, ToolTask, {
			beforeTool: (hookCall) =>
				hookCall.parent !== undefined && hookCall.arguments.path === "secret.txt" ? { block: "no" } : undefined,
		});
		const results = caller(setup, [
			{ name: "missing", args: { path: "a.txt" } },
			{ name: "write", args: { path: { not: "a string" } } },
			{ name: "write", args: { path: "secret.txt" } },
		]);
		const harness = await runOnce(setup, [call("batch"), DONE]);
		expect(results.map((result) => [result.diagnostics[0]?.code, "summary" in result])).toEqual([
			["tool_unavailable", false],
			["invalid_arguments", false],
			["blocked", false],
		]);
		expect(write.summaries.calls).toBe(0);
		await harness.close(context);
	});

	it("has no summary for a call aborted while its gate held it, before intent", async () => {
		const setup = chatSetup();
		const write = fileTool("write", WROTE);
		addTool(setup.registry, write.registration);
		const gated = deferred();
		addHooks(setup.registry, ToolTask, {
			beforeTool: (hookCall) => {
				if (hookCall.parent === undefined) return undefined;
				gated.resolve();
				return { sleep: { until: Date.now() + 60 * 60 * 1000 } };
			},
		});
		addTool(
			setup.registry,
			defineTool({
				name: "batch",
				description: "batch",
				parameters: Parameters,
				execute: async (_args, api, callContext) => {
					api.executeTool("write", { path: "held.txt" }, callContext).catch(() => {});
					await gated.promise;
					return {};
				},
			}),
		);
		setup.faux.setResponses([call("batch"), DONE]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		const stored = nestedResults(harness);
		expect((await (await root.submit({ type: "input", content: "go" }, context)).wait(context)).status).toBe("done");
		await harness.waitForIdle(context);
		const [held] = [...stored.values()];
		expect(held?.diagnostics.map((each) => each.code)).toEqual(["aborted"]);
		expect(held).not.toHaveProperty("summary");
		expect(write.summaries.calls).toBe(0);
		await harness.close(context);
	});

	it("never summarizes a model-issued call", async () => {
		const setup = chatSetup();
		const write = fileTool("write", WROTE);
		addTool(setup.registry, write.registration);
		const harness = await runOnce(setup, [call("write", { path: "a.txt" }), DONE]);
		expect(write.summaries.calls).toBe(0);
		await harness.close(context);
	});
});

describe("a nested call's summary, its bound and failures", () => {
	/** A tool whose summary is `summary`, called through one nested call. */
	async function summarized(summarize: Tool["summarize"]): Promise<NestedToolExecutionResult> {
		const setup = chatSetup();
		addTool(setup.registry, fileTool("write", WROTE, { summarize }).registration);
		const results = caller(setup, [{ name: "write", args: { path: "a.txt" } }]);
		const harness = await runOnce(setup, [call("batch"), DONE]);
		await harness.close(context);
		return results[0]!;
	}

	it("keeps a summary of exactly 1,024 characters of compact JSON", async () => {
		// `{"path":"…"}` is 11 characters around the path.
		const path = "p".repeat(1024 - 11);
		const result = await summarized(() => ({ path }));
		expect(JSON.stringify(result.summary).length).toBe(1024);
		expect(result.diagnostics).toEqual([]);
	});

	it("drops a longer summary whole, never cut, with a warning; the call's result is otherwise the same", async () => {
		const path = "p".repeat(1024 - 10);
		const result = await summarized(() => ({ path }));
		expect(result).not.toHaveProperty("summary");
		expect(result.isError).toBe(false);
		expect(result.structuredOutput).toBe("wrote a.txt");
		expect(result.diagnostics).toEqual([
			{
				severity: "warn",
				code: "summary_dropped",
				message: "Tool write's summary has 1025 characters of JSON, more than 1024: not kept",
			},
		]);
	});

	it("drops a summary whose summarize() throws or answers what is not strict JSON, with a warning", async () => {
		const threw = await summarized(() => {
			throw new Error("no path");
		});
		expect(threw).not.toHaveProperty("summary");
		expect(threw.diagnostics).toEqual([
			{ severity: "warn", code: "summary_dropped", message: "Tool write's summarize() failed: no path" },
		]);
		const notJson = await summarized(() => ({ size: Number.NaN }));
		expect(notJson).not.toHaveProperty("summary");
		expect(notJson.diagnostics[0]).toMatchObject({ severity: "warn", code: "summary_dropped" });
		expect(notJson.diagnostics[0]?.message).toMatch(/^Tool write's summarize\(\) failed: /);
	});

	it("leaves out properties set to undefined, as stored JSON does", async () => {
		const result = await summarized(() => ({ path: "a.txt", lines: undefined }) as unknown as JsonObject);
		expect(result.summary).toEqual({ path: "a.txt" });
	});

	it("has no summary and no warning for a tool without summarize()", async () => {
		const setup = chatSetup();
		addTool(
			setup.registry,
			defineTool({ name: "plain", description: "plain", parameters: Parameters, execute: WROTE }),
		);
		const results = caller(setup, [{ name: "plain", args: { path: "a.txt" } }]);
		const harness = await runOnce(setup, [call("batch"), DONE]);
		expect(results[0]).not.toHaveProperty("summary");
		expect(results[0]!.diagnostics).toEqual([]);
		await harness.close(context);
	});
});

describe("stored results without a summary", () => {
	it("reads a stored nested result written before summaries existed as one without", async () => {
		const setup = chatSetup();
		const path = await sqlitePath();
		const gate = deferred();
		const reached = deferred();
		addTool(setup.registry, fileTool("write", WROTE).registration);
		let read: NestedToolExecutionResult | undefined;
		addTool(
			setup.registry,
			defineTool({
				name: "batch",
				description: "batch",
				parameters: Parameters,
				replay: "safe",
				execute: async (_args, api, callContext) => {
					const first = await api.executeTool("write", { path: "a.txt" }, callContext, { key: "w" });
					if (read === undefined && first.summary !== undefined) {
						reached.resolve();
						await gate.promise;
					}
					read = await api.executeTool("write", { path: "a.txt" }, callContext, { key: "w" });
					return {};
				},
			}),
		);
		setup.faux.setResponses([call("batch"), DONE]);
		const opened = await openChat(await openNodeSqliteStorage(path), setup);
		const id = (await opened.root.submit({ type: "input", content: "go" }, context)).id;
		await reached.promise;
		// The stored result as an earlier version wrote it: no `summary`.
		const parent = (
			await opened.harness.commit((tx) => tx.scanTasks({ kind: ToolTask.definition.name }, 10), context)
		).items[0]!.id;
		await opened.harness.commit(async (tx) => {
			const member = await tx.doc(NestedCallDoc, parent, "w", null);
			delete (member.result as { summary?: unknown } | undefined)?.summary;
		}, context);
		gate.resolve();
		expect((await (await opened.harness.submission(id, context))!.wait(context)).status).toBe("done");
		expect(read).toBeDefined();
		expect(read).not.toHaveProperty("summary");
		await opened.harness.close(context);
	});
});
