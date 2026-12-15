// `onRunEnd`: every run's end, however it ended, once, after the commit that ended it, by the process that published
// that commit (spec §8.8).

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { fauxAssistantMessage, fauxToolCall, type Models } from "@earendil-works/pi-ai";
import {
	type ConversationId,
	defineExtension,
	defineTask,
	defineTool,
	type EntryRecord,
	type Extension,
	GenerationTask,
	type Harness,
	hook,
	hookTask,
	LiveDoc,
	type LiveState,
	MemoryStorage,
	type RunEnd,
	type Storage,
	type TaskId,
} from "@earendil-works/pi-durable";
import { obj } from "@earendil-works/pi-schema";
import { afterEach, describe, expect, it } from "vitest";
import { UserEntry } from "../src/entries.ts";
import type { SessionImpl } from "../src/session/session.ts";
import { openNodeSqliteStorage } from "../src/storage/sqlite/node.ts";
import { allEntries, type ChatSetup, chatSetup, openChat, textOf, unanswered, waitFor } from "./chat-support.ts";
import { addSection } from "./harness-support.ts";
import { context, flush } from "./session-support.ts";
import { aborted, completed, type Deferred, deferred } from "./task-support.ts";

const directories = new Set<string>();
/** Storages of killed Harnesses, never closed by them: closed after each test. */
const killed = new Set<Storage>();

afterEach(async () => {
	for (const storage of killed) await storage.close(context).catch(() => {});
	killed.clear();
	for (const directory of directories) await rm(directory, { recursive: true, force: true });
	directories.clear();
});

async function sqlitePath(): Promise<string> {
	const directory = await mkdtemp(join(tmpdir(), "pi-durable-run-end-"));
	directories.add(directory);
	return join(directory, "session.sqlite");
}

/** Open a chat over SQLite at `path`; `kill()` simulates a crash: every later storage call hangs, so nothing more lands. */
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

/** One call of an `onRunEnd` hook: the end and the conversation it was about. */
type Seen = { readonly end: RunEnd; readonly conversationId: ConversationId };

/**
 * An extension whose `onRunEnd` hook records each call in `seen` and, with `log`, `end <reason>` (and `request` for each
 * request, from `beforeRequest`), so a test sees the order of runs' requests and ends.
 */
function observer(seen: Seen[], log?: string[], name = "observer"): Extension {
	return defineExtension({
		name,
		hooks: [
			hook(GenerationTask, {
				beforeRequest: () => {
					log?.push("request");
					return undefined;
				},
				onRunEnd: (end, api) => {
					seen.push({ end, conversationId: api.conversationId });
					log?.push(`end ${end.reason}`);
				},
			}),
		],
	});
}

/** A chat setup with `observer(seen)` installed. */
function observed(seen: Seen[], log?: string[]): ChatSetup {
	const setup = chatSetup();
	setup.registry.install(observer(seen, log));
	return setup;
}

async function live(harness: Harness, conversationId: ConversationId): Promise<Readonly<LiveState>> {
	return (await harness.snapshot(LiveDoc, conversationId, context)) ?? {};
}

/** The newest entry of `kind`. */
function newest(entries: readonly EntryRecord[], kind: string): EntryRecord {
	return entries.findLast((entry) => entry.kind === kind)!;
}

/** The newest generation task of a conversation, by ID. */
async function newestGeneration(harness: Harness, conversationId: ConversationId): Promise<TaskId> {
	const page = await harness.commit((tx) => tx.scanTasks({ conversationId }, 100), context);
	return page.items
		.filter((record) => record.kind === GenerationTask.definition.name)
		.map((record) => record.id)
		.reduce((a, b) => (a > b ? a : b));
}

const Parameters = obj({});

/** A tool that finishes at once, with what `control` says. */
function noop(name: string, control?: { readonly terminate?: true; readonly handoff?: string }) {
	return defineTool({
		name,
		description: name,
		parameters: Parameters,
		execute: async () => ({
			output: [{ type: "text", text: `${name} done` }],
			...(control === undefined ? {} : { control }),
		}),
	});
}

/** A tool that runs until `gate` opens, telling `started` when it starts. */
function holding(gate: Deferred, started: Deferred) {
	return defineTool({
		name: "hold",
		description: "Waits",
		parameters: Parameters,
		execute: async (_args, _api, ctx) => {
			started.resolve();
			await Promise.race([gate.promise, aborted(ctx.abortSignal!)]);
			return {};
		},
	});
}

/** A task that completes once `gate` opens (or ends aborted), telling `started` when it runs. */
function gateTask(gate: Deferred, started?: Deferred) {
	return defineTask<null, { phase: "run" }, null>({
		name: "test.gate",
		version: 1,
		initial: () => ({ phase: "run" }),
		phases: {
			run: async (_task, runtime, ctx) => {
				started?.resolve();
				await Promise.race([gate.promise, aborted(runtime.signal)]);
				await runtime.commit(() => completed(null), ctx);
			},
		},
		abort: (_task, runtime, ctx) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }) as const, ctx),
	});
}

function call(name: string, id = "c1") {
	return fauxAssistantMessage([fauxToolCall(name, {}, { id })], { stopReason: "toolUse" });
}

/** `models` with its stream replaced. */
function withStream(models: Models, streamSimple: Models["streamSimple"]): Models {
	return new Proxy(models, {
		get(target, property) {
			if (property === "streamSimple") return streamSimple;
			const value = Reflect.get(target, property, target);
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
}

/** A stream that commits one partial, then ends with a message that is not strict JSON: the scheduler faults the task. */
function invalidFinalStream(): ReturnType<Models["streamSimple"]> {
	const events = async function* () {
		yield { type: "start", partial: fauxAssistantMessage("partial", { stopReason: "pending" }) };
		await new Promise((resolve) => setTimeout(resolve, 300));
	};
	const final = { ...fauxAssistantMessage("final"), invalid: () => {} };
	return { [Symbol.asyncIterator]: events, result: async () => final } as unknown as ReturnType<
		Models["streamSimple"]
	>;
}

describe("onRunEnd: runs that answer", () => {
	it("is called once for an answer, before the waits its commit resolves continue", async () => {
		const seen: Seen[] = [];
		const setup = observed(seen);
		setup.faux.setResponses([fauxAssistantMessage("hello")]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		const submission = await root.submit({ type: "input", content: "hi" }, context);
		const taskId = (await live(harness, root.id)).run!.taskId;
		await submission.wait(context);
		expect(seen).toHaveLength(1);
		const [user, answer] = await allEntries(root);
		expect(seen).toEqual([
			{
				conversationId: root.id,
				end: { kind: "answered", reason: "answer", taskId, first: user!.id, answer: answer!.id, last: answer!.id },
			},
		]);
		await harness.close(context);
	});

	it("reports the run's first entry and its last generation after tool rounds", async () => {
		const seen: Seen[] = [];
		const setup = observed(seen);
		setup.registry.install(defineExtension({ name: "tools", tools: [noop("noop")] }));
		setup.faux.setResponses([call("noop"), call("noop", "c2"), fauxAssistantMessage("done")]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await (await root.submit({ type: "input", content: "go" }, context)).wait(context);
		const entries = await allEntries(root);
		const answer = newest(entries, "pi.assistant");
		expect(seen.map(({ end }) => end)).toEqual([
			{
				kind: "answered",
				reason: "answer",
				taskId: await newestGeneration(harness, root.id),
				first: entries[0]!.id,
				answer: answer.id,
				last: answer.id,
			},
		]);
		await harness.close(context);
	});

	it("is called for a round whose calls all asked to terminate, with its newest result as the last entry", async () => {
		const seen: Seen[] = [];
		const setup = observed(seen);
		setup.registry.install(defineExtension({ name: "tools", tools: [noop("stop", { terminate: true })] }));
		setup.faux.setResponses([call("stop")]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await (await root.submit({ type: "input", content: "go" }, context)).wait(context);
		const entries = await allEntries(root);
		expect(seen.map(({ end }) => end)).toEqual([
			{
				kind: "answered",
				reason: "terminate",
				taskId: expect.any(Number),
				first: entries[0]!.id,
				answer: newest(entries, "pi.assistant").id,
				last: newest(entries, "pi.tool-result").id,
			},
		]);
		await harness.close(context);
	});

	it("is called once for a round an afterTools task ended, with its handoff's reset as the last entry", async () => {
		const seen: Seen[] = [];
		const setup = observed(seen);
		const Terminate = defineTask<null, { phase: "run" }, { terminate: true }>({
			name: "test.terminate",
			version: 1,
			initial: () => ({ phase: "run" }),
			phases: { run: (_task, runtime, ctx) => runtime.commit(() => completed({ terminate: true as const }), ctx) },
			abort: (_task, runtime, ctx) =>
				runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }) as const, ctx),
		});
		setup.registry.install(
			defineExtension({
				name: "terminating",
				tasks: [Terminate],
				tools: [noop("handoff", { handoff: "fresh start" })],
				hooks: [hook(GenerationTask, { afterTools: () => ({ tasks: [hookTask(Terminate, null)] }) })],
			}),
		);
		setup.faux.setResponses([call("handoff")]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await (await root.submit({ type: "input", content: "go" }, context)).wait(context);
		const entries = await allEntries(root);
		expect(entries.at(-1)!.kind).toBe("pi.reset");
		expect(seen.map(({ end }) => end)).toEqual([
			{
				kind: "answered",
				reason: "terminate",
				taskId: expect.any(Number),
				first: entries[0]!.id,
				answer: newest(entries, "pi.assistant").id,
				last: entries.at(-1)!.id,
			},
		]);
		await harness.close(context);
	});

	it("is called once a run with after-run tasks ends, not at its answer, with the summary it answered with", async () => {
		for (const terminating of [false, true]) {
			const seen: Seen[] = [];
			const setup = observed(seen);
			const gate = deferred();
			const Gate = gateTask(gate);
			setup.registry.install(
				defineExtension({
					name: "after-run",
					tools: [noop("stop", { terminate: true })],
					tasks: [Gate],
					hooks: [hook(GenerationTask, { afterRun: () => ({ tasks: [hookTask(Gate, null)] }) })],
				}),
			);
			setup.faux.setResponses([terminating ? call("stop") : fauxAssistantMessage("answer")]);
			const { harness, root } = await openChat(new MemoryStorage(), setup);
			await (await root.submit({ type: "input", content: "go" }, context)).wait(context);
			await waitFor(async () => (await live(harness, root.id)).run?.afterRun?.tasks !== undefined);
			// Answered, its inputs settled: the run goes on until its after-run tasks end.
			expect(seen).toEqual([]);
			gate.resolve();
			await root.waitForIdle(context);
			const entries = await allEntries(root);
			const answer = newest(entries, "pi.assistant").id;
			expect(seen.map(({ end }) => end)).toEqual([
				{
					kind: "answered",
					reason: terminating ? "terminate" : "answer",
					taskId: expect.any(Number),
					first: entries[0]!.id,
					answer,
					last: terminating ? newest(entries, "pi.tool-result").id : answer,
				},
			]);
			await harness.close(context);
		}
	});

	it("is called once onYield tasks let the answer stand", async () => {
		const seen: Seen[] = [];
		const setup = observed(seen);
		const gate = deferred();
		const Gate = gateTask(gate);
		setup.registry.install(
			defineExtension({
				name: "reviewer",
				tasks: [Gate],
				hooks: [hook(GenerationTask, { onYield: () => ({ kind: "tasks", tasks: [hookTask(Gate, null)] }) })],
			}),
		);
		setup.faux.setResponses([fauxAssistantMessage("answer")]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		const submission = await root.submit({ type: "input", content: "go" }, context);
		await waitFor(async () => (await live(harness, root.id)).run?.yield !== undefined);
		expect(seen).toEqual([]);
		gate.resolve();
		await submission.wait(context);
		expect(seen.map(({ end }) => end)).toEqual([expect.objectContaining({ kind: "answered", reason: "answer" })]);
		expect(seen[0]!.end).not.toHaveProperty("cut");
		await harness.close(context);
	});

	it("reports an answered run whose generation faults while work it owns is still live as answered and cut", async () => {
		for (const stage of ["none", "finish", "drain", "finish, held by an earlier version"] as const) {
			const seen: Seen[] = [];
			const setup = observed(seen);
			const started = deferred();
			// Owned by the generation, so its fault holds as `completing` until this is aborted.
			const Child = defineTask<null, { phase: "run" }, null>({
				name: "test.child",
				version: 1,
				initial: () => ({ phase: "run" }),
				phases: {
					run: async (_task, runtime) => {
						started.resolve();
						await aborted(runtime.signal);
					},
				},
				abort: (_task, runtime, ctx) =>
					runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }) as const, ctx),
			});
			// An after-run task that starts a child of the generation before it completes.
			const Spawning = defineTask<null, { phase: "run" }, null>({
				name: "test.spawning",
				version: 1,
				initial: () => ({ phase: "run" }),
				phases: {
					run: async (task, runtime, ctx) => {
						await runtime.commit(async (tx) => {
							await tx.createTask(Child, null, { ownership: { kind: "task", taskId: task.owner! } });
						}, ctx);
						await started.promise;
						await runtime.commit(() => completed(null), ctx);
					},
				},
				abort: (_task, runtime, ctx) =>
					runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }) as const, ctx),
			});
			let harness!: Harness;
			// The next read of `steeringMode`, as the final boundary of the run's end commit reads it, throws once.
			let fail = false;
			Object.defineProperty(setup.settings, "steeringMode", {
				get: () => {
					if (!fail) return "one-at-a-time";
					fail = false;
					throw new Error("settings failed");
				},
			});
			setup.registry.install(
				defineExtension({
					name: "after-run",
					tasks: [Child, Spawning],
					hooks: [
						hook(GenerationTask, {
							afterRun: async (_run, api, ctx) => {
								if (stage === "drain") return { tasks: [hookTask(Spawning, null)] };
								if (stage !== "none") {
									await harness.commit(async (tx) => {
										await tx.createTask(Child, null, { ownership: { kind: "task", taskId: api.taskId } });
										// An earlier version kept no summary in `pi.live.run.afterRun`.
										if (stage === "finish, held by an earlier version") {
											delete (await tx.doc(LiveDoc, api.conversationId)).run!.afterRun!.summary;
										}
									}, ctx);
									await started.promise;
								}
								fail = true;
								return undefined;
							},
						}),
					],
				}),
			);
			setup.faux.setResponses([fauxAssistantMessage("answer")]);
			const opened = await openChat(new MemoryStorage(), setup);
			harness = opened.harness;
			if (stage === "drain") {
				// The run's end commit, in `drain`, is the one that fails.
				harness.observeCommits({
					advance: (publication) => {
						const draining = publication.changes.some(
							(change) =>
								change.type === "task" &&
								change.value.kind === GenerationTask.definition.name &&
								change.value.state.status === "running" &&
								(change.value.state.checkpoint as { phase: string }).phase === "drain",
						);
						if (draining) fail = true;
					},
					end() {},
				});
			}
			await (await opened.root.submit({ type: "input", content: "go" }, context)).wait(context);
			await opened.root.waitForIdle(context);
			const entries = await allEntries(opened.root);
			const answer = newest(entries, "pi.assistant").id;
			// A held outcome keeps no checkpoint: a run held without a summary has nothing to tell its answer by.
			const expected =
				stage === "finish, held by an earlier version"
					? {
							kind: "unanswered",
							reason: "faulted",
							detail: "settings failed",
							taskId: expect.any(Number),
							first: entries[0]!.id,
							last: answer,
						}
					: {
							kind: "answered",
							reason: "answer",
							taskId: expect.any(Number),
							first: entries[0]!.id,
							answer,
							last: answer,
							cut: "faulted",
						};
			expect(
				seen.map(({ end }) => end),
				stage,
			).toEqual([expected]);
			expect(setup.infos, stage).toMatchObject([{ kind: "task_faulted" }]);
			await harness.close(context);
		}
	});

	it("reports an answered run aborted while its after-answer tasks run as answered and cut", async () => {
		for (const stage of ["finish", "drain", "yield"] as const) {
			const seen: Seen[] = [];
			const setup = observed(seen);
			const gate = deferred();
			const started = deferred();
			const Gate = gateTask(gate, started);
			const asked = deferred();
			setup.registry.install(
				defineExtension({
					name: "after-answer",
					tasks: [Gate],
					hooks: [
						hook(
							GenerationTask,
							stage === "yield"
								? { onYield: () => ({ kind: "tasks", tasks: [hookTask(Gate, null)] }) }
								: {
										afterRun: async (_run, _api, ctx) => {
											asked.resolve();
											// In `finish`, the hook itself is under way when Stop comes.
											if (stage === "finish") await aborted(ctx.abortSignal!);
											return { tasks: [hookTask(Gate, null)] };
										},
									},
						),
					],
				}),
			);
			setup.faux.setResponses([fauxAssistantMessage("answer")]);
			const { harness, root } = await openChat(new MemoryStorage(), setup);
			const submission = await root.submit({ type: "input", content: "go" }, context);
			await (stage === "finish" ? asked.promise : started.promise);
			await root.abort(context);
			expect((await submission.wait(context)).status).toBe("done");
			const entries = await allEntries(root);
			const answer = newest(entries, "pi.assistant").id;
			expect(seen.map(({ end }) => end)).toEqual([
				{
					kind: "answered",
					reason: "answer",
					taskId: expect.any(Number),
					first: entries[0]!.id,
					answer,
					last: answer,
					cut: "aborted",
				},
			]);
			expect((await live(harness, root.id)).runFailure).toBeUndefined();
			await harness.close(context);
		}
	});
});

describe("onRunEnd: runs that end without an answer", () => {
	it("reports a model error with runFailure's reason and detail, and the error answer as the last entry", async () => {
		const seen: Seen[] = [];
		const setup = observed(seen);
		setup.faux.setResponses([fauxAssistantMessage([], { stopReason: "error", errorMessage: "Invalid request" })]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		const submission = await root.submit({ type: "input", content: "hi" }, context);
		const taskId = (await live(harness, root.id)).run!.taskId;
		await submission.wait(context);
		const [user, error] = await allEntries(root);
		expect(seen.map(({ end }) => end)).toEqual([
			{
				kind: "unanswered",
				reason: "model_error",
				detail: "Invalid request",
				taskId,
				first: user!.id,
				last: error!.id,
			},
		]);
		const failure = (await live(harness, root.id)).runFailure!;
		expect([failure.reason, failure.detail, failure.taskId]).toEqual(["model_error", "Invalid request", taskId]);
		await harness.close(context);
	});

	it("reports a missing model", async () => {
		const seen: Seen[] = [];
		const setup = observed(seen);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await root.configure({ model: { provider: "faux", modelId: "gone" } }, context);
		await (await root.submit({ type: "input", content: "hi" }, context)).wait(context);
		const [user] = await allEntries(root);
		expect(seen.map(({ end }) => end)).toEqual([
			{
				kind: "unanswered",
				reason: "no_model",
				detail: "Model faux/gone is not available",
				taskId: expect.any(Number),
				first: user!.id,
				last: user!.id,
			},
		]);
		await harness.close(context);
	});

	it("reports a continue with nothing to answer, which has no first entry", async () => {
		const seen: Seen[] = [];
		const setup = observed(seen);
		setup.faux.setResponses([fauxAssistantMessage("hello")]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await (await root.submit({ type: "input", content: "hi" }, context)).wait(context);
		await (await root.submit({ type: "continue" }, context)).wait(context);
		const answer = newest(await allEntries(root), "pi.assistant").id;
		expect(seen.map(({ end }) => end)).toEqual([
			expect.objectContaining({ kind: "answered" }),
			{ kind: "unanswered", reason: "nothing_to_answer", taskId: expect.any(Number), last: answer },
		]);
		await harness.close(context);
	});

	it("reports the turn limit with the count, and a continue's end with the failed run's first entry", async () => {
		const seen: Seen[] = [];
		const setup = observed(seen);
		setup.registry.install(defineExtension({ name: "tools", tools: [noop("noop")] }));
		setup.faux.setResponses([call("noop"), fauxAssistantMessage("done")]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await root.configure({ maxTurns: 1 }, context);
		await (await root.submit({ type: "input", content: "go" }, context)).wait(context);
		const entries = await allEntries(root);
		expect(seen.map(({ end }) => end)).toEqual([
			{
				kind: "unanswered",
				reason: "turn_limit",
				detail: "1 turn",
				taskId: expect.any(Number),
				first: entries[0]!.id,
				last: newest(entries, "pi.tool-result").id,
			},
		]);
		await (await root.submit({ type: "continue" }, context)).wait(context);
		expect(seen[1]!.end).toMatchObject({ kind: "answered", reason: "answer", first: entries[0]!.id });
		await harness.close(context);
	});

	it("reports a queued reset that ended the run, without what the reset placed", async () => {
		const seen: Seen[] = [];
		const setup = observed(seen);
		const gate = deferred();
		const started = deferred();
		setup.registry.install(defineExtension({ name: "tools", tools: [holding(gate, started)] }));
		const second = unanswered();
		setup.faux.setResponses([call("hold"), second.step]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		const first = await root.submit({ type: "input", content: "go" }, context);
		await started.promise;
		await root.reset(undefined, context);
		await root.submit({ type: "input", content: "next", whenBusy: "followUp" }, context);
		gate.resolve();
		await first.wait(context);
		await second.reached;
		const entries = await allEntries(root);
		expect(seen.map(({ end }) => end)).toEqual([
			{
				kind: "unanswered",
				reason: "reset",
				taskId: expect.any(Number),
				first: entries[0]!.id,
				last: newest(entries, "pi.tool-result").id,
			},
		]);
		await root.abort(context);
		// The follow-up's run, started in the commit that ended the first, ends on its own; it starts at the reset its
		// boundary placed first.
		expect(seen.map(({ end }) => end.reason)).toEqual(["reset", "aborted"]);
		expect(seen[1]!.end.first).toBe(newest(entries, "pi.reset").id);
		await harness.close(context);
	});

	it("reports an abort while the model answers and while tools run", async () => {
		for (const stage of ["request", "tools"] as const) {
			const seen: Seen[] = [];
			const setup = observed(seen);
			const gate = deferred();
			const started = deferred();
			setup.registry.install(defineExtension({ name: "tools", tools: [holding(gate, started)] }));
			const busy = unanswered();
			setup.faux.setResponses([stage === "request" ? busy.step : call("hold")]);
			const { harness, root } = await openChat(new MemoryStorage(), setup);
			const submission = await root.submit({ type: "input", content: "go" }, context);
			await (stage === "request" ? busy.reached : started.promise);
			const taskId = (await live(harness, root.id)).run!.taskId;
			await root.abort(context);
			await submission.wait(context);
			const entries = await allEntries(root);
			expect(seen.map(({ end }) => end)).toEqual([
				{ kind: "unanswered", reason: "aborted", taskId, first: entries[0]!.id, last: entries.at(-1)!.id },
			]);
			await harness.close(context);
		}
	});

	it("reports a faulted run, with its converted partial as the last entry", async () => {
		const seen: Seen[] = [];
		const base = observed(seen);
		const setup: ChatSetup = { ...base, models: withStream(base.models, invalidFinalStream) };
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await (await root.submit({ type: "input", content: "hi" }, context)).wait(context);
		const [user, partial] = await allEntries(root);
		expect(seen.map(({ end }) => end)).toEqual([
			{
				kind: "unanswered",
				reason: "faulted",
				detail: expect.stringContaining("non-JSON function"),
				taskId: expect.any(Number),
				first: user!.id,
				last: partial!.id,
			},
		]);
		await harness.close(context);
	});

	it("reports an orphaned run", async () => {
		const seen: Seen[] = [];
		const setup = observed(seen);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		// A run whose task was stored by a newer generation definition this process cannot run.
		const { taskId, user } = await (harness as unknown as SessionImpl).commitWith(async (tx) => {
			const entry = await tx.appendEntry(UserEntry, root.id, {
				model: [{ role: "user", content: "hi", timestamp: 1 }],
			});
			const submission = await tx.createSubmission({
				conversationId: root.id,
				type: "input",
				status: "placed",
				entry: entry.id,
			});
			const taskId = await tx.createTask(
				{ definition: { ...GenerationTask.definition, version: GenerationTask.definition.version + 1 } },
				{},
				{ ownership: { kind: "conversation" }, conversationId: root.id },
			);
			(await tx.doc(LiveDoc, root.id)).run = { taskId, inputs: [submission.id], turns: 0 };
			return { taskId, user: entry.id };
		}, context);
		harness.resume();
		await harness.abortTask(taskId, context);
		await harness.waitForTask(taskId, context);
		expect(seen.map(({ end }) => end)).toEqual([
			{ kind: "unanswered", reason: "orphaned", detail: "task_too_old", taskId, last: user },
		]);
		await harness.close(context);
	});
});

describe("onRunEnd: what is not a run's end", () => {
	it("is not called for a continuation, a tool round's hand-over, or a handoff: only at the run's end", async () => {
		const seen: Seen[] = [];
		const setup = observed(seen);
		let yields = 0;
		setup.registry.install(
			defineExtension({
				name: "flow",
				tools: [noop("noop"), noop("handoff", { handoff: "fresh start" })],
				hooks: [
					hook(GenerationTask, {
						onYield: () => (++yields === 1 ? { kind: "continue", continue: "again" } : undefined),
					}),
				],
			}),
		);
		setup.faux.setResponses([
			call("noop"),
			call("handoff", "c2"),
			fauxAssistantMessage("first"),
			fauxAssistantMessage("final"),
		]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await (await root.submit({ type: "input", content: "go" }, context)).wait(context);
		const entries = await allEntries(root);
		const final = newest(entries, "pi.assistant");
		expect(textOf(final.model?.[0])).toBe("final");
		expect(seen.map(({ end }) => end)).toEqual([
			expect.objectContaining({ kind: "answered", first: entries[0]!.id, answer: final.id }),
		]);
		await harness.close(context);
	});

	it("is not called for a reset or a write while idle", async () => {
		const seen: Seen[] = [];
		const { harness, root } = await openChat(new MemoryStorage(), observed(seen));
		await root.reset("start over", context);
		await root.submit({ type: "write", entry: { kind: "app.note", data: "seen" } }, context);
		await flush();
		expect(seen).toEqual([]);
		await harness.close(context);
	});
});

describe("onRunEnd: order", () => {
	it("ends a run before the next run, started in the same commit, sends its first request", async () => {
		const log: string[] = [];
		const setup = observed([], log);
		const gate = deferred();
		const reached = deferred();
		setup.faux.setResponses([
			async () => {
				reached.resolve();
				await gate.promise;
				return fauxAssistantMessage("one");
			},
			fauxAssistantMessage("two"),
		]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await root.submit({ type: "input", content: "first" }, context);
		await reached.promise;
		const next = await root.submit({ type: "input", content: "second", whenBusy: "followUp" }, context);
		gate.resolve();
		await next.wait(context);
		expect(log).toEqual(["request", "end answer", "request", "end answer"]);
		await harness.close(context);
	});

	it("ends a failed run before the run afterFailedRun: continue starts with the queue", async () => {
		const log: string[] = [];
		const setup = observed([], log);
		setup.settings.afterFailedRun = "continue";
		const gate = deferred();
		const reached = deferred();
		setup.faux.setResponses([
			async () => {
				reached.resolve();
				await gate.promise;
				return fauxAssistantMessage([], { stopReason: "error", errorMessage: "Invalid request" });
			},
			fauxAssistantMessage("two"),
		]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await root.submit({ type: "input", content: "first" }, context);
		await reached.promise;
		const next = await root.submit({ type: "input", content: "second", whenBusy: "followUp" }, context);
		gate.resolve();
		await next.wait(context);
		expect(log).toEqual(["request", "end model_error", "request", "end answer"]);
		await harness.close(context);
	});
});

describe("onRunEnd: hooks that throw, hang, or are not selected", () => {
	it("reports a throw and a rejection against the hook's extension, and still calls the others", async () => {
		const seen: Seen[] = [];
		const setup = chatSetup();
		const throwing = (name: string, end: () => void | Promise<void>) =>
			defineExtension({ name, hooks: [hook(GenerationTask, { onRunEnd: end })] });
		setup.registry.install(
			throwing("thrower", () => {
				throw new Error("thrown");
			}),
		);
		setup.registry.install(throwing("rejecter", async () => Promise.reject(new Error("rejected"))));
		setup.registry.install(observer(seen));
		setup.faux.setResponses([fauxAssistantMessage("hello")]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		const settled = await (await root.submit({ type: "input", content: "hi" }, context)).wait(context);
		expect(settled.status).toBe("done");
		expect(seen).toHaveLength(1);
		await waitFor(() => setup.infos.length === 2);
		expect(setup.infos).toEqual([
			{ kind: "extension_error", extension: "thrower", conversationId: root.id },
			{ kind: "extension_error", extension: "rejecter", conversationId: root.id },
		]);
		expect(setup.reports.map(String)).toEqual(["Error: thrown", "Error: rejected"]);
		await harness.close(context);
	});

	it("never waits for a hook: one that never settles delays no later end, no idle, and no close", async () => {
		const contexts: Context[] = [];
		const setup = chatSetup();
		setup.registry.install(
			defineExtension({
				name: "hanging",
				hooks: [
					hook(GenerationTask, {
						onRunEnd: (_end, _api, ctx) => {
							contexts.push(ctx);
							return new Promise<void>(() => {});
						},
					}),
				],
			}),
		);
		setup.faux.setResponses([fauxAssistantMessage("one"), fauxAssistantMessage("two")]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await (await root.submit({ type: "input", content: "1" }, context)).wait(context);
		await (await root.submit({ type: "input", content: "2" }, context)).wait(context);
		await root.waitForIdle(context);
		expect(contexts).toHaveLength(2);
		expect(contexts[0]!.abortSignal?.aborted).toBe(false);
		await harness.close(context);
		// Its context ends when the Harness closes.
		expect(contexts[0]!.abortSignal?.aborted).toBe(true);
	});

	it("reports a synchronous throw though the Session fails right after the end's publication", async () => {
		const setup = chatSetup();
		const aborts: boolean[] = [];
		setup.registry.install(
			defineExtension({
				name: "throwing",
				hooks: [
					hook(GenerationTask, {
						onRunEnd: (_end, _api, ctx) => {
							aborts.push(ctx.abortSignal!.aborted);
							throw new Error("thrown");
						},
					}),
				],
			}),
		);
		setup.faux.setResponses([fauxAssistantMessage("hello")]);
		// Storage stores the run's end, then rejects: the commit is published, and the Session fails.
		const storage = new MemoryStorage();
		const commit = storage.commit.bind(storage);
		storage.commit = async (...args: Parameters<Storage["commit"]>) => {
			const receipt = await commit(...args);
			if (
				args[0].some((batch) => batch.some((write) => write.type === "submission" && write.value.status === "done"))
			)
				throw new Error("storage failed");
			return receipt;
		};
		const { harness, root } = await openChat(storage, setup);
		await root.submit({ type: "input", content: "hi" }, context);
		expect((await harness.closed).kind).toBe("failed");
		await flush();
		expect(aborts).toEqual([false]);
		expect(setup.infos).toContainEqual({ kind: "extension_error", extension: "throwing", conversationId: root.id });
	});

	it("reports no rejection of a hook that honours its context's abort at close", async () => {
		const setup = chatSetup();
		setup.registry.install(
			defineExtension({
				name: "polite",
				hooks: [
					hook(GenerationTask, {
						onRunEnd: (_end, _api, ctx) => aborted(ctx.abortSignal!),
					}),
				],
			}),
		);
		setup.faux.setResponses([fauxAssistantMessage("one")]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await (await root.submit({ type: "input", content: "1" }, context)).wait(context);
		await harness.close(context);
		await flush();
		expect(setup.infos).toEqual([]);
	});

	it("reports a registry that throws while the hooks are resolved once, and calls none", async () => {
		for (const callback of ["snapshot", "installed", "extension"] as const) {
			const seen: Seen[] = [];
			const setup = observed(seen);
			const registry = setup.registry;
			const snapshot = registry.snapshot.bind(registry);
			// Armed when the ending commit is stored: the next call of `callback` throws, once.
			let armed = false;
			const storage = new MemoryStorage();
			const commit = storage.commit.bind(storage);
			storage.commit = async (...args: Parameters<Storage["commit"]>) => {
				const stored = await commit(...args);
				if (
					args[0].some((batch) =>
						batch.some((write) => write.type === "submission" && write.value.status === "done"),
					)
				)
					armed = true;
				return stored;
			};
			const check = (name: string): void => {
				if (!armed || name !== callback) return;
				armed = false;
				throw new Error(`${name} failed`);
			};
			registry.snapshot = () => {
				check("snapshot");
				const current = snapshot();
				return {
					...current,
					task: current.task.bind(current),
					tasks: current.tasks.bind(current),
					tools: current.tools.bind(current),
					sections: current.sections.bind(current),
					installed: () => {
						check("installed");
						return current.installed();
					},
					extension: (name) => {
						check("extension");
						return current.extension(name);
					},
				};
			};
			setup.faux.setResponses([fauxAssistantMessage("hello")]);
			const { harness, root } = await openChat(storage, setup);
			await (await root.submit({ type: "input", content: "hi" }, context)).wait(context);
			await flush();
			expect(seen, callback).toEqual([]);
			expect(setup.infos, callback).toEqual([{ kind: "host_error", callback: "registry" }]);
			expect(setup.reports.map(String), callback).toEqual([`Error: ${callback} failed`]);
			await harness.close(context);
		}
	});

	it("calls only the hooks of the extensions the conversation selects", async () => {
		const seen: Seen[] = [];
		const setup = chatSetup();
		const Observer = observer(seen);
		setup.registry.install(Observer);
		setup.faux.setResponses([fauxAssistantMessage("one"), fauxAssistantMessage("two")]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await root.configure({ extensions: { remove: [Observer] } }, context);
		await (await root.submit({ type: "input", content: "1" }, context)).wait(context);
		await flush();
		expect(seen).toEqual([]);
		await root.configure({ extensions: null }, context);
		await (await root.submit({ type: "input", content: "2" }, context)).wait(context);
		expect(seen).toHaveLength(1);
		await harness.close(context);
	});

	it("gives the hook committed reads of the conversation: the run's entries from first to last, the ended run", async () => {
		const read: { kinds: string[]; live: Readonly<LiveState> | undefined }[] = [];
		const setup = chatSetup();
		setup.registry.install(
			defineExtension({
				name: "reader",
				hooks: [
					hook(GenerationTask, {
						onRunEnd: async (end, api, ctx) => {
							const range = { minEntryId: end.first, maxEntryId: end.last, order: "ascending" } as const;
							const { items } = await api.entries(range, 100, undefined, ctx);
							const live = await api.snapshot(LiveDoc, api.conversationId, ctx);
							read.push({ kinds: items.map((entry) => entry.kind), live });
						},
					}),
				],
			}),
		);
		setup.faux.setResponses([fauxAssistantMessage("hello")]);
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		await (await root.submit({ type: "input", content: "hi" }, context)).wait(context);
		await waitFor(() => read.length === 1);
		expect(read).toEqual([{ kinds: ["pi.user", "pi.assistant"], live: {} }]);
		await harness.close(context);
	});
});

describe("onRunEnd: crashes and restarts", () => {
	it("is called by the process that published the end only: a reopened Harness never calls it again", async () => {
		const path = await sqlitePath();
		const seen: Seen[] = [];
		const setup = observed(seen);
		setup.faux.setResponses([fauxAssistantMessage("hello")]);
		let opened = await openKillable(path, setup);
		await (await opened.root.submit({ type: "input", content: "hi" }, context)).wait(context);
		expect(seen).toHaveLength(1);
		opened.kill();
		opened = await openKillable(path, setup);
		opened.harness.resume();
		await opened.root.waitForIdle(context);
		await flush();
		expect(seen).toHaveLength(1);
		await opened.harness.close(context);
	});

	it("is called once by the process that ends a run a crash cut off, and never for an end that was not stored", async () => {
		const path = await sqlitePath();
		const seen: Seen[] = [];
		const setup = observed(seen);
		setup.settings.retry = { enabled: false };
		const gate = deferred();
		const reached = deferred();
		setup.faux.setResponses([
			async () => {
				reached.resolve();
				await gate.promise;
				return fauxAssistantMessage("lost");
			},
		]);
		let opened = await openKillable(path, setup);
		const id = (await opened.root.submit({ type: "input", content: "hi" }, context)).id;
		await reached.promise;
		opened.kill();
		// The answer's commit never lands: nothing is called for it.
		gate.resolve();
		await flush();
		expect(seen).toEqual([]);
		opened = await openKillable(path, setup);
		opened.harness.resume();
		await (await opened.harness.submission(id, context))!.wait(context);
		expect(seen.map(({ end }) => end)).toEqual([
			expect.objectContaining({
				kind: "unanswered",
				reason: "interrupted",
				detail: "The host stopped while the model was answering, on attempt 1",
			}),
		]);
		await opened.harness.close(context);
	});

	it("is called once after a close in the middle of a run, by the process that resends and answers", async () => {
		const path = await sqlitePath();
		const seen: Seen[] = [];
		const setup = observed(seen);
		const busy = unanswered();
		setup.faux.setResponses([busy.step, fauxAssistantMessage("answer")]);
		let opened = await openKillable(path, setup);
		const id = (await opened.root.submit({ type: "input", content: "hi" }, context)).id;
		await busy.reached;
		await opened.harness.close(context);
		expect(seen).toEqual([]);
		opened = await openKillable(path, setup);
		opened.harness.resume();
		await (await opened.harness.submission(id, context))!.wait(context);
		expect(seen.map(({ end }) => end)).toEqual([expect.objectContaining({ kind: "answered", reason: "answer" })]);
		await opened.harness.close(context);
	});

	it("reports a generation cut off restartLimit times, answered or not", async () => {
		for (const answeredFirst of [false, true]) {
			const path = await sqlitePath();
			const seen: Seen[] = [];
			const setup = observed(seen);
			setup.settings.restartLimit = 1;
			const reached = deferred();
			if (answeredFirst) {
				// The run answered; its `afterRun` hook never finishes, as one that exhausts the host's memory would not.
				setup.registry.install(
					defineExtension({
						name: "after-run",
						hooks: [
							hook(GenerationTask, {
								afterRun: async (_run, _api, ctx) => {
									reached.resolve();
									return aborted(ctx.abortSignal!);
								},
							}),
						],
					}),
				);
				setup.faux.setResponses([fauxAssistantMessage("answer")]);
			} else {
				// Preparation never finishes.
				addSection(setup.registry, "preamble", async (_input, ctx) => {
					reached.resolve();
					return aborted(ctx.abortSignal!);
				});
			}
			let opened = await openKillable(path, setup);
			opened.harness.resume();
			await opened.root.submit({ type: "input", content: "hi" }, context);
			await reached.promise;
			opened.kill();
			opened = await openKillable(path, setup);
			opened.harness.resume();
			await opened.root.waitForIdle(context);
			const entries = await allEntries(opened.root);
			expect(seen.map(({ end }) => end)).toEqual([
				answeredFirst
					? {
							kind: "answered",
							reason: "answer",
							taskId: expect.any(Number),
							first: entries[0]!.id,
							answer: newest(entries, "pi.assistant").id,
							last: newest(entries, "pi.assistant").id,
							cut: "restart_limit",
						}
					: {
							kind: "unanswered",
							reason: "restart_limit",
							detail: "The generation was interrupted once in its prepare phase",
							taskId: expect.any(Number),
							first: entries[0]!.id,
							last: entries[0]!.id,
						},
			]);
			await opened.harness.close(context);
		}
	});

	it("reports a run someone aborted as aborted when its abort handler is cut off restartLimit times", async () => {
		const path = await sqlitePath();
		const seen: Seen[] = [];
		const setup = chatSetup({ deferred: { pollAfterMs: 3_600_000 } });
		setup.registry.install(observer(seen));
		setup.settings.restartLimit = 1;
		setup.settings.stream = { deferred: true };
		setup.faux.setResponses([fauxAssistantMessage("never")]);
		let cancels = 0;
		// The abort handler of a polling generation cancels its response: make that hang.
		setup.models.cancelDeferred = () => {
			cancels++;
			return new Promise(() => {});
		};
		let opened = await openKillable(path, setup);
		opened.harness.resume();
		const id = (await opened.root.submit({ type: "input", content: "hi" }, context)).id;
		const taskId = (await live(opened.harness, opened.root.id)).run!.taskId;
		await waitFor(async () => (await opened.harness.getTask(taskId, context))?.state.status === "sleeping");
		void opened.root.abort(context).catch(() => {});
		await waitFor(() => cancels === 1);
		opened.kill();
		opened = await openKillable(path, setup);
		opened.harness.resume();
		await (await opened.harness.submission(id, context))!.wait(context);
		expect(seen.map(({ end }) => end)).toEqual([
			expect.objectContaining({
				kind: "unanswered",
				reason: "aborted",
				detail: `Abort handler of task ${taskId} (pi.generation) was cut off 1 times`,
				taskId,
			}),
		]);
		await opened.harness.close(context);
	});

	it("opens runs held for their after-run tasks by an earlier version: the summary their checkpoint keeps", async () => {
		for (const stage of ["drain", "finish, no tasks", "finish, tasks"] as const) {
			const path = await sqlitePath();
			const seen: Seen[] = [];
			const setup = observed(seen);
			const gate = deferred();
			const started = deferred();
			const Gate = gateTask(gate, started);
			// Before the reopen, the hook never finishes in `finish`; after it, it asks for the gate task, or for none.
			let before = stage !== "drain";
			setup.registry.install(
				defineExtension({
					name: "after-run",
					tasks: [Gate],
					tools: [noop("stop", { terminate: true })],
					hooks: [
						hook(GenerationTask, {
							afterRun: (_run, _api, ctx) => {
								if (before) {
									started.resolve();
									return aborted(ctx.abortSignal!);
								}
								return stage === "finish, no tasks" ? undefined : { tasks: [hookTask(Gate, null)] };
							},
						}),
					],
				}),
			);
			// A `terminate` round, whose summary only `finish`'s checkpoint keeps.
			setup.faux.setResponses([call("stop")]);
			let opened = await openKillable(path, setup);
			await (await opened.root.submit({ type: "input", content: "go" }, context)).wait(context);
			await started.promise;
			// An earlier version kept no summary in `pi.live.run.afterRun`.
			await opened.harness.commit(async (tx) => {
				delete (await tx.doc(LiveDoc, opened.root.id)).run!.afterRun!.summary;
			}, context);
			await opened.harness.close(context);
			before = false;
			opened = await openKillable(path, setup);
			expect((await live(opened.harness, opened.root.id)).run?.afterRun).not.toHaveProperty("summary");
			gate.resolve();
			opened.harness.resume();
			await opened.root.waitForIdle(context);
			const entries = await allEntries(opened.root);
			const answer = newest(entries, "pi.assistant").id;
			// `drain`'s checkpoint keeps only the answer: reason `answer`, the answer as the last entry.
			const kept =
				stage === "drain"
					? { reason: "answer", last: answer }
					: { reason: "terminate", last: newest(entries, "pi.tool-result").id };
			expect(
				seen.map(({ end }) => end),
				stage,
			).toEqual([{ kind: "answered", taskId: expect.any(Number), first: entries[0]!.id, answer, ...kept }]);
			await opened.harness.close(context);
		}
	});
});

describe("onRunEnd: at the ending commit's publication", () => {
	/** Whether a storage call stores a run's end: an input settled `done`. */
	function ending(batches: Parameters<Storage["commit"]>[0]): boolean {
		return batches.some((batch) =>
			batch.some((write) => write.type === "submission" && write.value.status === "done"),
		);
	}

	/**
	 * A chat over SQLite at `path` whose storage call that stores the run's end waits at `gate` once stored (Storage's
	 * receipt, before the Session publishes it), telling `stored`; `fail` makes that call reject before or after storing.
	 * `order` gets `published <calls so far>` when an `observeCommits()` observer gets the ending commit.
	 */
	async function gated(path: string, setup: ChatSetup, seen: Seen[], fail?: "before" | "after") {
		const storage = await openNodeSqliteStorage(path);
		const gate = deferred();
		const stored = deferred();
		const commit = storage.commit.bind(storage);
		storage.commit = async (...args: Parameters<Storage["commit"]>) => {
			if (!ending(args[0])) return commit(...args);
			if (fail === "before") throw new Error("storage failed");
			const receipt = await commit(...args);
			stored.resolve();
			await gate.promise;
			if (fail === "after") throw new Error("storage failed");
			return receipt;
		};
		const opened = await openChat(storage, setup);
		const order: string[] = [];
		opened.harness.observeCommits({
			advance: (publication) => {
				if (publication.changes.some((change) => change.type === "submission" && change.value.status === "done"))
					order.push(`published ${seen.length}`);
			},
			end() {},
		});
		return { ...opened, storage, gate, stored, order };
	}

	/** An observer recording each call's end and whether its context was already aborted. */
	function recording(seen: Seen[], aborts: boolean[], name = "observer"): Extension {
		return defineExtension({
			name,
			hooks: [
				hook(GenerationTask, {
					onRunEnd: (end, api, ctx) => {
						seen.push({ end, conversationId: api.conversationId });
						aborts.push(ctx.abortSignal!.aborted);
					},
				}),
			],
		});
	}

	it("calls the hooks before the commit's observeCommits() observers, once Storage stored it", async () => {
		const path = await sqlitePath();
		const seen: Seen[] = [];
		const aborts: boolean[] = [];
		const setup = chatSetup();
		setup.registry.install(recording(seen, aborts));
		setup.faux.setResponses([fauxAssistantMessage("hello")]);
		const opened = await gated(path, setup, seen);
		await opened.root.submit({ type: "input", content: "hi" }, context);
		await opened.stored.promise;
		await flush();
		// Stored, not published: nothing yet.
		expect(seen).toEqual([]);
		opened.gate.resolve();
		await opened.root.waitForIdle(context);
		expect(opened.order).toEqual(["published 1"]);
		expect(aborts).toEqual([false]);
		await opened.harness.close(context);
	});

	it("calls nothing in any process for an end stored but never published: a crash between the two", async () => {
		const path = await sqlitePath();
		const seen: Seen[] = [];
		const setup = chatSetup();
		setup.registry.install(recording(seen, []));
		setup.faux.setResponses([fauxAssistantMessage("hello")]);
		const opened = await gated(path, setup, seen);
		const id = (await opened.root.submit({ type: "input", content: "hi" }, context)).id;
		await opened.stored.promise;
		// The process dies here: the end is durable, its publication never comes.
		killed.add(opened.storage);
		const next = await openKillable(path, setup);
		next.harness.resume();
		expect((await (await next.harness.submission(id, context))!.wait(context)).status).toBe("done");
		await next.root.waitForIdle(context);
		await flush();
		expect(seen).toEqual([]);
		await next.harness.close(context);
	});

	it("calls the hooks of a commit admitted before close, published during it, with their context aborted", async () => {
		const path = await sqlitePath();
		const seen: Seen[] = [];
		const aborts: boolean[] = [];
		const setup = chatSetup();
		setup.registry.install(recording(seen, aborts));
		setup.faux.setResponses([fauxAssistantMessage("hello")]);
		const opened = await gated(path, setup, seen);
		await opened.root.submit({ type: "input", content: "hi" }, context);
		await opened.stored.promise;
		const closing = opened.harness.close(context);
		opened.gate.resolve();
		await closing;
		expect(opened.order).toEqual(["published 1"]);
		expect(aborts).toEqual([true]);
	});

	it("calls the hooks of an end Storage made durable before its call rejected, and none for one it never stored", async () => {
		for (const fail of ["after", "before"] as const) {
			const path = await sqlitePath();
			const seen: Seen[] = [];
			const aborts: boolean[] = [];
			const setup = chatSetup();
			setup.registry.install(recording(seen, aborts));
			setup.faux.setResponses([fauxAssistantMessage("hello")]);
			const opened = await gated(path, setup, seen, fail);
			await opened.root.submit({ type: "input", content: "hi" }, context);
			if (fail === "after") {
				await opened.stored.promise;
				opened.gate.resolve();
			}
			expect((await opened.harness.closed).kind).toBe("failed");
			await flush();
			// Published before the failure took effect: called, its context not aborted yet.
			if (fail === "after") expect([opened.order, aborts]).toEqual([["published 1"], [false]]);
			else expect(seen).toEqual([]);
		}
	});

	it("resolves the hooks when they are called: an extension installed again meanwhile is the one called", async () => {
		const path = await sqlitePath();
		const seen: Seen[] = [];
		const setup = chatSetup();
		setup.registry.install(recording(seen, []));
		setup.faux.setResponses([fauxAssistantMessage("hello")]);
		const replaced: Seen[] = [];
		// The publication counts the replacement's calls.
		const opened = await gated(path, setup, replaced);
		await opened.root.submit({ type: "input", content: "hi" }, context);
		await opened.stored.promise;
		setup.registry.install(recording(replaced, []));
		opened.gate.resolve();
		await opened.root.waitForIdle(context);
		expect([seen.length, replaced.length]).toEqual([0, 1]);
		expect(opened.order).toEqual(["published 1"]);
		await opened.harness.close(context);
	});
});
