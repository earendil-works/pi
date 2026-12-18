// A nested call's subject (`ToolRegistration.subject()`, `NestedToolExecutionResult.subject`, spec §7.3 "Subjects"):
// what a caller that lists its calls keeps of one, from its recorded final arguments (repaired and rewritten by a hook,
// never what `execute` or `cancel` does to the object they get), and for a call that completed without error from its
// outcome too (its result's `structuredOutput` and `details`); a park stores the recorded intent, so an abort or a
// wake after it reads it too). Kept for every ending after intent (done, an error result, a throw, an invalid park,
// aborted while running or parked, interrupted by a restart, cut off `restartLimit` times), none before intent
// (unresolved, invalid, blocked, aborted at its gate), none on the abort attempt that skips the hooks, none for a
// model-issued call (whose assistant entry keeps the request). Called once per settling attempt: again when a crash
// cuts the attempt off before its commit or an abort wins it, never again for a stored result (a keyed replay). At most
// 1,024 characters of compact JSON (characters, not bytes); a longer one, one not strict JSON (NaN, a cycle, a sparse
// array) or a throw dropped whole with a `subject_dropped` warning and an `extension_error` naming the tool's
// extension; none for a tool without `subject`; a stored result written before subjects existed reads as one without.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { type AssistantMessage, fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import {
	AssistantEntry,
	defineExtension,
	defineTool,
	type JsonObject,
	MemoryStorage,
	NestedCallDoc,
	type NestedToolExecutionResult,
	type Storage,
	type TaskId,
	type ToolRegistration,
	ToolResultEntry,
	ToolTask,
} from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";
import { afterEach, describe, expect, it } from "vitest";
import { openNodeSqliteStorage } from "../src/storage/sqlite/node.ts";
import { type ChatSetup, chatSetup, openChat } from "./chat-support.ts";
import { addHooks, addTool } from "./harness-support.ts";
import { nestedResults } from "./live-support.ts";
import { context } from "./session-support.ts";
import { aborted, deferred, eventually } from "./task-support.ts";

const Parameters = obj({ path: opt(str()), content: opt(str()) });
type Tool = ToolRegistration<typeof Parameters>;

/** A file-like tool whose subject is the path it acts on, counting its `subject()` calls. */
function fileTool(name: string, execute: Tool["execute"], extra: Partial<Tool> = {}) {
	const subjects = { calls: 0 };
	const registration = defineTool({
		name,
		description: name,
		parameters: Parameters,
		execute,
		subject: (args) => {
			subjects.calls++;
			return { path: args.path ?? "" };
		},
		...extra,
	});
	return { registration, subjects };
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
	const directory = await mkdtemp(join(tmpdir(), "pi-durable-nested-subject-"));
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

/** A `beforeTool` hook that moves every nested call's path under `final/`: the recorded intent differs from the request. */
function rewritePaths(setup: ChatSetup): void {
	addHooks(setup.registry, ToolTask, {
		beforeTool: (hookCall) =>
			hookCall.parent === undefined
				? undefined
				: { arguments: { ...hookCall.arguments, path: `final/${hookCall.arguments.path}` } },
	});
}

/** A tool body that changes the object it was given before it acts: the subject must not see it. */
function mutating(execute: Tool["execute"]): Tool["execute"] {
	return async (args, api, callContext) => {
		(args as { path?: string }).path = "mutated";
		return execute(args, api, callContext);
	};
}

describe("a nested call's subject, by its ending", () => {
	it("keeps the subject of a call that completed, from its final arguments", async () => {
		const setup = chatSetup();
		// Repaired, then replaced by a hook: the subject reads the recorded intent, not what the body did to its object.
		const write = fileTool(
			"write",
			mutating(async () => ({ output: [{ type: "text", text: "wrote" }] })),
			{ prepareArguments: (args) => ({ ...(args as JsonObject), path: `./${(args as { path: string }).path}` }) },
		);
		addTool(setup.registry, write.registration);
		addHooks(setup.registry, ToolTask, {
			beforeTool: (hookCall) =>
				hookCall.parent === undefined
					? undefined
					: { arguments: { ...hookCall.arguments, path: `${hookCall.arguments.path}.md` } },
		});
		const results = caller(setup, [{ name: "write", args: { path: "notes", content: "x".repeat(5000) } }]);
		const harness = await runOnce(setup, [call("batch"), DONE]);
		expect(results[0]).toMatchObject({ isError: false, subject: { path: "./notes.md" }, diagnostics: [] });
		expect(write.subjects.calls).toBe(1);
		await harness.close(context);
	});

	it("keeps the subject of a call that returned an error result, and of one that threw", async () => {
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
		expect(results.map((result) => [result.isError, result.subject, result.diagnostics.at(-1)?.code])).toEqual([
			[true, { path: "a.txt" }, undefined],
			[true, { path: "b.txt" }, "tool_error"],
		]);
		await harness.close(context);
	});

	it("keeps the subject of a call aborted while it ran, and of one aborted while it was parked: its recorded intent", async () => {
		const setup = chatSetup();
		rewritePaths(setup);
		const running = deferred();
		addTool(
			setup.registry,
			fileTool(
				"hang",
				mutating(async (_args, _api, callContext) => {
					running.resolve();
					return aborted(callContext.abortSignal!);
				}),
			).registration,
		);
		const parked = deferred();
		addTool(
			setup.registry,
			fileTool(
				"park",
				async () => {
					parked.resolve();
					// A park for the call's own time: only its caller's end aborts it.
					return { kind: "sleep", until: Date.now() + 60 * 60 * 1000 };
				},
				{
					cancel: async (args) => {
						(args as { path?: string }).path = "changed";
					},
				},
			).registration,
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
			result.subject?.path,
			result.diagnostics.map((each) => each.code),
		]);
		expect(ended.sort()).toEqual([
			["final/parked.txt", ["aborted"]],
			["final/running.txt", ["aborted"]],
		]);
		await harness.close(context);
	});

	it("keeps the subject of a call a restart interrupted: its recorded intent", async () => {
		const path = await sqlitePath();
		const setup = chatSetup();
		rewritePaths(setup);
		const running = deferred();
		let runs = 0;
		addTool(
			setup.registry,
			fileTool(
				"unsafe",
				mutating(async (_args, _api, callContext) => {
					running.resolve();
					return aborted(callContext.abortSignal!);
				}),
			).registration,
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
			subject: { path: "final/half.txt" },
			diagnostics: [expect.objectContaining({ code: "interrupted" })],
		});
		await opened.harness.close(context);
	});

	it("keeps the subject of a call cut off restartLimit times, which ends without running again", async () => {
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
			subject: { path: "big.bin" },
			diagnostics: [expect.objectContaining({ code: "restart_limit" })],
		});
		await opened.harness.close(context);
	});

	it("has no subject for a call that never reached intent: unresolved, invalid, or blocked", async () => {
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
		expect(results.map((result) => [result.diagnostics[0]?.code, "subject" in result])).toEqual([
			["tool_unavailable", false],
			["invalid_arguments", false],
			["blocked", false],
		]);
		expect(write.subjects.calls).toBe(0);
		await harness.close(context);
	});

	it("has no subject for a call aborted while its gate held it, before intent", async () => {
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
		expect(held).not.toHaveProperty("subject");
		expect(write.subjects.calls).toBe(0);
		await harness.close(context);
	});

	it("never asks the subject of a model-issued call", async () => {
		const setup = chatSetup();
		const write = fileTool("write", WROTE);
		addTool(setup.registry, write.registration);
		const harness = await runOnce(setup, [call("write", { path: "a.txt" }), DONE]);
		expect(write.subjects.calls).toBe(0);
		await harness.close(context);
	});

	it("leaves a model-issued call's request in its assistant entry while it runs with a hook's arguments", async () => {
		const setup = chatSetup();
		addTool(setup.registry, fileTool("write", WROTE).registration);
		addHooks(setup.registry, ToolTask, {
			beforeTool: (hookCall) => (hookCall.name === "write" ? { arguments: { path: "actual" } } : undefined),
		});
		setup.faux.setResponses([call("write", { path: "requested" }), DONE]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await (await root.submit({ type: "input", content: "go" }, context)).wait(context);
		const entries = (await root.entries({}, 100, undefined, context)).items;
		const asked = entries
			.filter((each) => AssistantEntry.is(each))
			.map((each) => each.model![0] as AssistantMessage)
			.find((message) => message.content.some((part) => part.type === "toolCall"))!;
		const result = entries.find((each) => ToolResultEntry.is(each))!;
		expect(result.model![0]).toMatchObject({ content: [{ type: "text", text: "wrote actual" }] });
		// What a listing UI reads for a model-issued call is the request, which is why no subject is needed there.
		expect(asked.content[0]).toMatchObject({ type: "toolCall", arguments: { path: "requested" } });
		await harness.close(context);
	});
});

describe("a nested call's subject, with what the call came to", () => {
	/** A tool that opens a window (`details`) and answers its number (`structuredOutput`), its subject naming both. */
	function opener(name: string, execute: Tool["execute"]) {
		const seen: unknown[] = [];
		const registration = defineTool({
			name,
			description: name,
			parameters: Parameters,
			structuredOutputSchema: obj({ window: opt(str()) }),
			execute,
			subject: (args, outcome): JsonObject => {
				seen.push(outcome);
				const path = args.path ?? "";
				return outcome === undefined
					? { path }
					: { path, window: String((outcome.details as { window?: string }).window) };
			},
		});
		return { registration, seen };
	}

	it("gives subject() the result's structuredOutput and details for a call that completed without error", async () => {
		const setup = chatSetup();
		const open = opener("open", async (_args, api, callContext) => {
			await api.details({ window: "w1" }, callContext);
			return { output: [{ type: "text", text: "opened" }], structuredOutput: { window: "w1" } };
		});
		addTool(setup.registry, open.registration);
		const results = caller(setup, [{ name: "open", args: { path: "a" } }]);
		const harness = await runOnce(setup, [call("batch"), DONE]);
		expect(results[0]).toMatchObject({ isError: false, subject: { path: "a", window: "w1" } });
		expect(open.seen).toEqual([{ structuredOutput: { window: "w1" }, details: { window: "w1" } }]);
		await harness.close(context);
	});

	it("gives subject() no outcome for an error result or a throw: its recorded intent alone", async () => {
		const setup = chatSetup();
		const refused = opener("refused", async () => ({ output: [{ type: "text", text: "no" }], isError: true }));
		const threw = opener("threw", async () => {
			throw new Error("broken");
		});
		addTool(setup.registry, refused.registration);
		addTool(setup.registry, threw.registration);
		const results = caller(setup, [
			{ name: "refused", args: { path: "r" } },
			{ name: "threw", args: { path: "t" } },
		]);
		const harness = await runOnce(setup, [call("batch"), DONE]);
		expect(results.map((each) => each.subject)).toEqual([{ path: "r" }, { path: "t" }]);
		expect([...refused.seen, ...threw.seen]).toEqual([undefined, undefined]);
		await harness.close(context);
	});
});

describe("a nested call's subject, its bound and failures", () => {
	/** A tool whose subject is `subject`, called through one nested call; its result, and what the Harness reported. */
	async function subjectOf(subject: Tool["subject"]): Promise<NestedToolExecutionResult & { reports: unknown[] }> {
		const setup = chatSetup();
		addTool(setup.registry, fileTool("write", WROTE, { subject }).registration);
		const results = caller(setup, [{ name: "write", args: { path: "a.txt" } }]);
		const harness = await runOnce(setup, [call("batch"), DONE]);
		await harness.close(context);
		return Object.assign(results[0]!, { reports: setup.reports });
	}

	/** The messages of the errors reported (`HarnessOptions.onReport`). */
	const messages = (reports: readonly unknown[]) => reports.map((each) => (each as Error).message);

	it("keeps a subject of exactly 1,024 characters of compact JSON", async () => {
		// `{"path":"…"}` is 11 characters around the path.
		const path = "p".repeat(1024 - 11);
		const result = await subjectOf(() => ({ path }));
		expect(JSON.stringify(result.subject).length).toBe(1024);
		expect(result.diagnostics).toEqual([]);
	});

	it("drops a longer subject whole, never cut, with a warning; the call's result is otherwise the same", async () => {
		const path = "p".repeat(1024 - 10);
		const result = await subjectOf(() => ({ path }));
		expect(result).not.toHaveProperty("subject");
		expect(result.isError).toBe(false);
		expect(result.structuredOutput).toBe("wrote a.txt");
		expect(result.diagnostics).toEqual([
			{
				severity: "warn",
				code: "subject_dropped",
				message: "Tool write's subject has 1025 characters of JSON, more than 1024: not kept",
			},
		]);
		// The tool's bug reaches the host, not only the caller.
		expect(messages(result.reports)).toEqual([
			"Tool write's subject has 1025 characters of JSON, more than 1024: not kept",
		]);
	});

	it("reports a dropped subject as the failure of the tool's extension, as an invalid structuredOutput is", async () => {
		const setup = chatSetup();
		const provided = fileTool("provided", WROTE, {
			subject: () => {
				throw new Error("no path");
			},
		});
		setup.registry.install(defineExtension({ name: "myfiles", tools: [provided.registration] }));
		const results = caller(setup, [{ name: "provided", args: { path: "a.txt" } }]);
		const harness = await runOnce(setup, [call("batch"), DONE]);
		await harness.close(context);
		expect(results[0]!.diagnostics.map((each) => each.code)).toEqual(["subject_dropped"]);
		expect(setup.infos).toMatchObject([{ kind: "extension_error", extension: "myfiles" }]);
		expect(messages(setup.reports)).toEqual(["Tool provided's subject() failed: no path"]);
	});

	it("counts characters, not bytes: 1,024 characters of multibyte text are kept, escapes count as written", async () => {
		// 1,013 characters of three UTF-8 bytes each: 1,024 characters, 3,050 bytes, kept.
		const wide = await subjectOf(() => ({ path: "漢".repeat(1013) }));
		expect(wide.subject).toEqual({ path: "漢".repeat(1013) });
		expect(Buffer.byteLength(JSON.stringify(wide.subject))).toBe(3050);
		// 507 newlines are 1,014 characters of JSON (`\\n` each), with the rest 1,025: dropped.
		const escaped = await subjectOf(() => ({ path: "\n".repeat(507) }));
		expect(escaped).not.toHaveProperty("subject");
		expect(escaped.diagnostics.map((each) => each.code)).toEqual(["subject_dropped"]);
	});

	it("drops a subject whose subject() throws or answers what is not strict JSON, with a warning", async () => {
		const threw = await subjectOf(() => {
			throw new Error("no path");
		});
		expect(threw).not.toHaveProperty("subject");
		expect(threw.diagnostics).toEqual([
			{ severity: "warn", code: "subject_dropped", message: "Tool write's subject() failed: no path" },
		]);
		expect(messages(threw.reports)).toEqual(["Tool write's subject() failed: no path"]);
		const notJson = await subjectOf(() => ({ size: Number.NaN }));
		expect(notJson).not.toHaveProperty("subject");
		expect(notJson.diagnostics[0]).toMatchObject({ severity: "warn", code: "subject_dropped" });
		expect(notJson.diagnostics[0]?.message).toMatch(/^Tool write's subject\(\) failed: /);
		// A cycle, a sparse array, and a throw of something that is not an Error: each dropped, the call unharmed.
		const cyclic: JsonObject = {};
		cyclic.self = cyclic;
		for (const subject of [
			() => cyclic,
			() => ({ lines: Array(3) }) as unknown as JsonObject,
			() => {
				throw Object.create(null);
			},
		]) {
			const result = await subjectOf(subject);
			expect(result).not.toHaveProperty("subject");
			expect(result).toMatchObject({
				structuredOutput: "wrote a.txt",
				isError: false,
				diagnostics: [expect.objectContaining({ code: "subject_dropped" })],
			});
		}
	});

	it("leaves out properties set to undefined, as stored JSON does", async () => {
		const result = await subjectOf(() => ({ path: "a.txt", lines: undefined }) as unknown as JsonObject);
		expect(result.subject).toEqual({ path: "a.txt" });
	});

	it("has no subject and no warning for a tool without subject()", async () => {
		const setup = chatSetup();
		addTool(
			setup.registry,
			defineTool({ name: "plain", description: "plain", parameters: Parameters, execute: WROTE }),
		);
		const results = caller(setup, [{ name: "plain", args: { path: "a.txt" } }]);
		const harness = await runOnce(setup, [call("batch"), DONE]);
		expect(results[0]).not.toHaveProperty("subject");
		expect(results[0]!.diagnostics).toEqual([]);
		await harness.close(context);
	});
});

describe("a nested call's subject, once per settling attempt", () => {
	it("is never asked again for a stored result: a keyed replay after the commit reads it", async () => {
		const path = await sqlitePath();
		const setup = chatSetup();
		const reached = deferred();
		let runs = 0;
		const write = fileTool("write", WROTE);
		addTool(setup.registry, write.registration);
		const results = caller(setup, [], {
			replay: "safe",
			execute: async (_args, api, callContext) => {
				runs++;
				results.push(await api.executeTool("write", { path: "a.txt" }, callContext, { key: "w" }));
				if (runs === 1) {
					reached.resolve();
					return aborted(callContext.abortSignal!);
				}
				return {};
			},
		});
		setup.faux.setResponses([call("batch"), DONE]);
		let opened = await openChat(await openNodeSqliteStorage(path), setup);
		const id = (await opened.root.submit({ type: "input", content: "go" }, context)).id;
		await reached.promise;
		await opened.harness.close(context);
		opened = await openChat(await openNodeSqliteStorage(path), setup);
		opened.harness.resume();
		expect((await (await opened.harness.submission(id, context))!.wait(context)).status).toBe("done");
		expect(results.map((result) => result.subject)).toEqual([{ path: "a.txt" }, { path: "a.txt" }]);
		expect(write.subjects.calls).toBe(1);
		await opened.harness.close(context);
	});

	it("is asked again when a crash cuts the attempt off between subject() and the commit; one result is stored", async () => {
		const path = await sqlitePath();
		const setup = chatSetup();
		const reached = deferred();
		let calls = 0;
		// The first attempt's `subject()` crashes the process (every later storage call hangs) before its commit.
		const write = fileTool("write", WROTE, {
			subject: ({ path: given }) => {
				if (++calls === 1) {
					opened.kill();
					reached.resolve();
				}
				return { path: given ?? "" };
			},
		});
		addTool(setup.registry, write.registration);
		const results = caller(setup, [{ name: "write", args: { path: "a.txt" } }], { replay: "safe" });
		setup.faux.setResponses([call("batch"), DONE]);
		let opened = await openKillable(path, setup);
		opened.harness.resume();
		const id = (await opened.root.submit({ type: "input", content: "go" }, context)).id;
		await reached.promise;
		opened = await openKillable(path, setup);
		opened.harness.resume();
		expect((await (await opened.harness.submission(id, context))!.wait(context)).status).toBe("done");
		expect(calls).toBe(2);
		expect(results).toHaveLength(1);
		expect(results[0]).toMatchObject({
			subject: { path: "a.txt" },
			diagnostics: [expect.objectContaining({ code: "interrupted" })],
		});
		await opened.harness.close(context);
	});

	it("is asked again when an abort wins before the result's commit; the aborted result is the one stored", async () => {
		const setup = chatSetup();
		const reached = deferred<TaskId>();
		const release = deferred();
		const write = fileTool("write", WROTE);
		addTool(setup.registry, write.registration);
		// The nested call's `afterTool` waits: the Session line is taken meanwhile and an abort queued behind it.
		addHooks(setup.registry, ToolTask, {
			afterTool: async (hookCall, result, api) => {
				if (hookCall.parent === undefined || result.isError) return undefined;
				reached.resolve(api.taskId);
				await release.promise;
				return undefined;
			},
		});
		const results = caller(setup, [{ name: "write", args: { path: "a.txt" } }]);
		setup.faux.setResponses([call("batch"), DONE]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		const submitted = await root.submit({ type: "input", content: "go" }, context);
		const id = await reached.promise;
		const free = deferred();
		const holder = harness.commit(async () => {
			release.resolve();
			await free.promise;
		}, context);
		await setImmediate();
		const abort = harness.abortTask(id, context);
		free.resolve();
		await holder;
		await abort;
		expect((await submitted.wait(context)).status).toBe("done");
		expect(write.subjects.calls).toBe(2);
		expect(results[0]).toMatchObject({
			subject: { path: "a.txt" },
			diagnostics: [expect.objectContaining({ code: "aborted" })],
		});
		await harness.close(context);
	});
});

describe("a nested call's subject at the edges of its endings", () => {
	for (const ending of ["abort", "wake"] as const) {
		it(`keeps the recorded intent through a park the body made after changing its arguments, then a ${ending}`, async () => {
			const setup = chatSetup();
			rewritePaths(setup);
			let now = 1000;
			setup.now = () => now;
			const entered = deferred<TaskId>();
			const park = fileTool("park", async (args, api) => {
				if (api.wake !== undefined) return { output: [{ type: "text", text: `woke ${args.path}` }] };
				entered.resolve(api.taskId);
				(args as { path?: string }).path = "changed";
				return { kind: "sleep", until: api.now() + 60 * 60 * 1000 };
			});
			addTool(setup.registry, park.registration);
			const results = caller(setup, [{ name: "park", args: { path: "intent" } }]);
			setup.faux.setResponses([call("batch"), DONE]);
			const { harness, root } = await openChat(await openNodeSqliteStorage(await sqlitePath()), setup);
			const submitted = await root.submit({ type: "input", content: "go" }, context);
			const id = await entered.promise;
			await eventually(async () => (await harness.getTask(id, context))?.state.status === "sleeping");
			// The stored park holds the recorded intent, not the body's change.
			expect((await harness.getTask(id, context))?.state).toMatchObject({
				checkpoint: { phase: "parked", arguments: { path: "final/intent" } },
			});
			if (ending === "abort") await harness.abortTask(id, context);
			else {
				now += 60 * 60 * 1000 + 1;
				harness.resume();
			}
			expect((await submitted.wait(context)).status).toBe("done");
			expect(park.subjects.calls).toBe(1);
			expect(results[0]!.subject).toEqual({ path: "final/intent" });
			if (ending === "wake") expect(results[0]!.structuredOutput).toBe("woke final/intent");
			await harness.close(context);
		});
	}

	for (const limit of [3, 1]) {
		it(`asks the subject of a parked call aborted with restartLimit ${limit}, but not on the attempt that skips the hooks`, async () => {
			const setup = chatSetup();
			setup.settings.restartLimit = limit;
			const entered = deferred<TaskId>();
			let cancels = 0;
			const park = fileTool(
				"park",
				async (_args, api) => {
					entered.resolve(api.taskId);
					return { kind: "sleep", until: api.now() + 60 * 60 * 1000 };
				},
				{
					cancel: async () => {
						cancels++;
					},
				},
			);
			addTool(setup.registry, park.registration);
			const results = caller(setup, [{ name: "park", args: { path: "a.txt" } }]);
			setup.faux.setResponses([call("batch"), DONE]);
			const { harness, root } = await openChat(new MemoryStorage(), setup);
			const submitted = await root.submit({ type: "input", content: "go" }, context);
			const id = await entered.promise;
			await eventually(async () => (await harness.getTask(id, context))?.state.status === "sleeping");
			await harness.abortTask(id, context);
			expect((await submitted.wait(context)).status).toBe("done");
			expect(cancels).toBe(1);
			// At restartLimit 1 the first abort attempt is the last one, which skips the hooks and `subject()`.
			expect(park.subjects.calls).toBe(limit === 1 ? 0 : 1);
			expect(results[0]!.subject).toEqual(limit === 1 ? undefined : { path: "a.txt" });
			await harness.close(context);
		});
	}

	it("keeps the subject of a call that returned an invalid park", async () => {
		const setup = chatSetup();
		const park = fileTool("park", async () => ({ kind: "sleep" }));
		addTool(setup.registry, park.registration);
		const results = caller(setup, [{ name: "park", args: { path: "a.txt" } }]);
		const harness = await runOnce(setup, [call("batch"), DONE]);
		expect(results[0]).toMatchObject({
			subject: { path: "a.txt" },
			diagnostics: [expect.objectContaining({ code: "invalid_park" })],
		});
		expect(park.subjects.calls).toBe(1);
		await harness.close(context);
	});
});

describe("stored results without a subject", () => {
	it("reads a stored nested result written before subjects existed as one without", async () => {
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
					if (read === undefined && first.subject !== undefined) {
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
		// The stored result as an earlier version wrote it: no `subject`.
		const parent = (
			await opened.harness.commit((tx) => tx.scanTasks({ kind: ToolTask.definition.name }, 10), context)
		).items[0]!.id;
		await opened.harness.commit(async (tx) => {
			const member = await tx.doc(NestedCallDoc, parent, "w", null);
			delete (member.result as { subject?: unknown } | undefined)?.subject;
		}, context);
		gate.resolve();
		expect((await (await opened.harness.submission(id, context))!.wait(context)).status).toBe("done");
		expect(read).toBeDefined();
		expect(read).not.toHaveProperty("subject");
		await opened.harness.close(context);
	});
});
