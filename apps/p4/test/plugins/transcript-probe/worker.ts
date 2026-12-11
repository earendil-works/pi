// The probe's worker facet: `TranscriptProbe`, writing the main conversation as Durable would, through the session's
// open harness: entries appended in commits, the streaming answer and the run in `pi.live`.

import {
	AssistantEntry,
	allow,
	constant,
	defineFacet,
	type JsonObject,
	type Provider,
	ToolResultEntry,
	UserEntry,
	until,
} from "@earendil-works/p4/v1";
import { type InputAuthor, inputDraft } from "@earendil-works/p4/v1/harness";
import {
	fauxAssistantMessage,
	fauxProvider,
	LiveDoc,
	ROOT_CONVERSATION_ID,
	type Tx,
} from "@earendil-works/p4/v1/worker";
import { type OpenHarness, SessionHarness, thingHarness } from "@earendil-works/p4/v1/worker/harness";
import { ProbeNote, ProbeProvider, TranscriptProbe } from "./contract.ts";

/** The main conversation. */
const MAIN = ROOT_CONVERSATION_ID;

/** Answers' Markdown: a heading, a list, a code block, a paragraph. */
const ANSWER = [
	"## What changed",
	"",
	"The build failed because `scripts/build.mjs` still imported `./theme.css`, which moved to `src/ui/` last week.",
	"",
	"- fixed the import in **build.mjs**",
	"- removed the old file",
	"- checked that nothing else imports it",
	"",
	"```ts",
	'import theme from "../src/ui/theme.css";',
	"```",
	"",
	"Both builds pass now, locally and in CI.",
].join("\n");

/** A PNG's header as base64, 1280 by 720 (the rest padding): what the feed reads of an image. */
function png(bytes: number): string {
	const data = new Uint8Array(bytes);
	data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
	new DataView(data.buffer).setUint32(16, 1280);
	new DataView(data.buffer).setUint32(20, 720);
	let text = "";
	for (const byte of data) text += String.fromCharCode(byte);
	return btoa(text);
}

export default defineFacet((host, self) => {
	// One faux provider per provider thing: its answer waits until its run is aborted (a test's Stop) or the probe's
	// `letAnswer` lets it ("released"). One with no answer waiting is kept for the next request.
	const providers = new Map<string, Provider>();
	const waiting: (() => void)[] = [];
	let released = 0;
	thingHarness(self, ProbeProvider, (things) => ({
		providers: things.map(({ thing }) => {
			let provider = providers.get(thing);
			if (provider === undefined) {
				const faux = fauxProvider({ provider: thing, models: [{ id: "m1" }] });
				const waitingAnswer = (_context: unknown, options: { signal?: AbortSignal } | undefined) =>
					new Promise<ReturnType<typeof fauxAssistantMessage>>((resolve) => {
						if (released > 0) {
							released--;
							resolve(fauxAssistantMessage("released"));
							return;
						}
						const answer = () => resolve(fauxAssistantMessage("released"));
						waiting.push(answer);
						const stop = () => {
							// A stopped request takes no release.
							const at = waiting.indexOf(answer);
							if (at !== -1) waiting.splice(at, 1);
							resolve(fauxAssistantMessage("stopped"));
						};
						options?.signal?.addEventListener("abort", stop, { once: true });
					});
				faux.setResponses(Array.from({ length: 8 }, () => waitingAnswer));
				provider = faux.provider;
				providers.set(thing, provider);
			}
			return provider;
		}),
	}));
	// One clock for every probe object of the worker (each test's writer call holds one anew): two messages never share
	// a time, as two responses never do (the transcript tells a streaming answer from its committed entry by its time).
	let clock = Date.now();
	const now = () => {
		clock = Math.max(clock + 1, Date.now());
		return clock;
	};
	host.serve(
		TranscriptProbe,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const open = async (ctx: Parameters<typeof until>[2]): Promise<OpenHarness> =>
				(await until(harness, (value) => value !== undefined, ctx))!;
			return {
				seed: async ({ count, images = 0, callsPerTurn = 2, from }, ctx) => {
					const durable = (await open(ctx)).durable;
					const shot = images > 0 ? png(200_000) : "";
					let written = 0;
					let call = 0;
					// In commits of 200 entries: a long conversation, as Durable keeps it.
					while (written < count) {
						await durable.commit(async (tx) => {
							for (let i = 0; i < 200 && written < count; i++) {
								const kind = written % 10;
								if (kind < 3) {
									const content =
										written < images * 10 && kind === 0
											? [
													{ type: "text" as const, text: `a screenshot ${written}` },
													{ type: "image" as const, data: shot, mimeType: "image/png" },
												]
											: `Message ${written}: please look at the build again, it fails on CI but not here.`;
									await said(tx, from, content, now());
									written++;
								} else if (kind < 6) {
									await tx.appendEntry(AssistantEntry, MAIN, { model: [answer(ANSWER, now())] });
									written++;
								} else {
									const ids = Array.from({ length: callsPerTurn }, () => `call-${++call}`);
									await tx.appendEntry(AssistantEntry, MAIN, {
										model: [
											answer(
												"",
												now(),
												ids.map((id) => ({ id, name: "bash", arguments: { command: `ls ${id}` } })),
											),
										],
									});
									written++;
									// Every call of the turn gets its result, also past `count`: a call cut from its result
									// would show pending while a run goes on, so a run's start would draw its row again.
									for (const id of ids) {
										await result(
											tx,
											id,
											Array.from({ length: (call % 200) + 1 }, (_, n) => `line ${n}`).join("\n"),
											false,
										);
										written++;
									}
								}
							}
						}, ctx);
					}
					return null;
				},
				stream: async ({ text, thinking = "", deltas, commit = true, startedAt, every }, ctx) => {
					const at = startedAt ?? now();
					const durable = (await open(ctx)).durable;
					await durable.commit(async (tx) => {
						const live = await tx.doc(LiveDoc, MAIN);
						live.run = { taskId: 1 as never, inputs: [], turns: 0 };
					}, ctx);
					const started = Date.now();
					for (let i = 1; i <= deltas; i++) {
						// Paced from the first delta, so a slow commit doesn't push the later ones back.
						if (every !== undefined) await sleepUntil(started + (i - 1) * every);
						// The thinking first, then the text: the pieces cut both as one.
						const written = Math.ceil(((thinking.length + text.length) * i) / deltas);
						const partial = answer(
							text.slice(0, Math.max(written - thinking.length, 0)),
							at,
							[],
							thinking.slice(0, written),
						);
						await durable.commit(async (tx) => {
							const live = await tx.doc(LiveDoc, MAIN);
							live.generation = { attempt: 1, message: partial as never };
						}, ctx);
					}
					if (!commit) return null;
					await durable.commit(async (tx) => {
						await tx.appendEntry(AssistantEntry, MAIN, { model: [answer(text, at, [], thinking)] });
						const live = await tx.doc(LiveDoc, MAIN);
						delete live.generation;
						delete live.run;
					}, ctx);
					return null;
				},
				busy: async ({ on }, ctx) => {
					await (await open(ctx)).durable.commit(async (tx) => {
						const live = await tx.doc(LiveDoc, MAIN);
						if (on) live.run = { taskId: 1 as never, inputs: [], turns: 0 };
						else delete live.run;
					}, ctx);
					return null;
				},
				say: async ({ text, images, from }, ctx) => {
					const shot = images === undefined ? "" : png(2_000);
					const content =
						images === undefined
							? text
							: [
									...Array.from({ length: images }, () => ({
										type: "image" as const,
										data: shot,
										mimeType: "image/png",
									})),
									{ type: "text" as const, text },
								];
					await (await open(ctx)).durable.commit((tx) => said(tx, from, content, now()), ctx);
					return null;
				},
				foreign: async ({ text, queued }, ctx) => {
					const durable = (await open(ctx)).durable;
					const entry = { kind: "probe.foreign", data: { text } };
					if (queued) {
						const root = await durable.root(ctx);
						await root.submit({ type: "input", content: text, entry, whenBusy: "followUp" }, ctx);
						return null;
					}
					await durable.commit(
						(tx) =>
							tx.appendEntry(MAIN, { ...entry, model: [{ role: "user", content: text, timestamp: now() }] }),
						ctx,
					);
					return null;
				},
				queue: async ({ text, from }, ctx) => {
					const root = await (await open(ctx)).durable.root(ctx);
					await root.submit({ ...inputDraft(from, text, []), whenBusy: "followUp" }, ctx);
					return null;
				},
				compaction: async ({ step }, ctx) => {
					await (await open(ctx)).durable.commit(async (tx) => {
						const live = await tx.doc(LiveDoc, MAIN);
						if (step === "start") {
							live.compactions = [{ taskId: 7 as never, trigger: "threshold", blocking: true, attempt: 1 }];
							return;
						}
						delete live.compactions;
						await tx.appendEntry(MAIN, {
							kind: "pi.compaction",
							data: { reason: "threshold" },
							model: [{ role: "user", content: [{ type: "text", text: "The summary." }], timestamp: now() }],
						});
					}, ctx);
					return null;
				},
				stopped: async ({ text }, ctx) => {
					await (await open(ctx)).durable.commit(
						(tx) =>
							tx.appendEntry(AssistantEntry, MAIN, {
								model: [{ ...answer(text, now()), stopReason: "aborted" as const }],
							}),
						ctx,
					);
					return null;
				},
				failed: async ({ error }, ctx) => {
					await (await open(ctx)).durable.commit(
						(tx) =>
							tx.appendEntry(AssistantEntry, MAIN, {
								model: [{ ...answer("", now()), stopReason: "error" as const, errorMessage: error }],
							}),
						ctx,
					);
					return null;
				},
				note: async ({ from, text }, ctx) => {
					await (await open(ctx)).durable.commit(async (tx) => {
						await tx.appendEntry(ProbeNote, MAIN, { data: { from, text } });
						await tx.appendEntry(MAIN, { kind: "probe.unknown", data: { nothing: true } });
					}, ctx);
					return null;
				},
				call: async ({ tool, what, result: output, isError = false, code }, ctx) => {
					const id = `call-${now()}`;
					await (await open(ctx)).durable.commit(async (tx) => {
						await tx.appendEntry(AssistantEntry, MAIN, {
							model: [answer("", now(), [{ id, name: tool, arguments: { what } }])],
						});
						if (output !== undefined) await result(tx, id, output, isError, code);
					}, ctx);
					return null;
				},
				slot: async ({ tool, what, status, output }, ctx) => {
					const id = `call-${now()}`;
					await (await open(ctx)).durable.commit(async (tx) => {
						await tx.appendEntry(AssistantEntry, MAIN, {
							model: [answer("", now(), [{ id, name: tool, arguments: { what } }])],
						});
						const live = await tx.doc(LiveDoc, MAIN);
						live.run = { taskId: 1 as never, inputs: [], turns: 1 };
						live.tools = [{ callId: id, name: tool, status: status as "running", output }];
					}, ctx);
					return id;
				},
				orphan: async ({ tool, result: output }, ctx) => {
					await (await open(ctx)).durable.commit(
						(tx) => result(tx, `orphan-${now()}`, output, false, undefined, tool),
						ctx,
					);
					return null;
				},
				script: async ({ code, calls }, ctx) => {
					const id = `call-${now()}`;
					await (await open(ctx)).durable.commit(async (tx) => {
						await tx.appendEntry(AssistantEntry, MAIN, {
							model: [answer("", now(), [{ id, name: "codemode", arguments: { code } }])],
						});
						await tx.appendEntry(ToolResultEntry, MAIN, {
							model: [
								{
									role: "toolResult",
									toolCallId: id,
									toolName: "codemode",
									content: [{ type: "text", text: "done" }],
									details: { calls: calls.map((call, index) => ({ id: index + 1, ...call })) },
									isError: false,
									timestamp: Date.now(),
								},
							],
							data: { diagnostics: [] },
						});
					}, ctx);
					return null;
				},
				letAnswer: async () => {
					const answer = waiting.shift();
					if (answer === undefined) released++;
					else answer();
					return null;
				},
				settle: async ({ toolCall, result: output }, ctx) => {
					await (await open(ctx)).durable.commit(async (tx) => {
						await result(tx, toolCall, output, false);
						const live = await tx.doc(LiveDoc, MAIN);
						delete live.tools;
						delete live.run;
					}, ctx);
					return null;
				},
			};
		},
		{ admit: () => constant(allow({})) },
	);
});

/** A user message's content, as the probe writes it: a text, or parts. */
type Content = string | readonly ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[];

/**
 * Appends a message saying `content` at `at`: by `from`, an input entry as the harness places one (its sender block
 * first, `inputDraft`'s order); else Durable's own `pi.user`.
 */
async function said(tx: Tx, from: InputAuthor | undefined, content: Content, at: number): Promise<void> {
	const parts = typeof content === "string" ? [{ type: "text" as const, text: content }] : content;
	if (from === undefined) {
		await tx.appendEntry(UserEntry, MAIN, { model: [{ role: "user", content: [...parts], timestamp: at }] });
		return;
	}
	// The entry and its sender block as the harness writes them (`inputDraft`), then the parts said.
	const {
		entry,
		content: [sender],
	} = inputDraft(from, "", []);
	await tx.appendEntry(MAIN, { ...entry, model: [{ role: "user", content: [sender!, ...parts], timestamp: at }] });
}

/** Waits until `at` (a `Date.now()` time). */
function sleepUntil(at: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, Math.max(at - Date.now(), 0)));
}

/** An assistant message: its thinking first when given, its text, and tool calls (a tool-calling answer). */
function answer(
	text: string,
	timestamp: number,
	calls: readonly { id: string; name: string; arguments: JsonObject }[] = [],
	thinking = "",
) {
	return {
		role: "assistant" as const,
		content: [
			...(thinking === "" ? [] : [{ type: "thinking" as const, thinking }]),
			...(text === "" ? [] : [{ type: "text" as const, text }]),
			...calls.map((call) => ({ type: "toolCall" as const, ...call })),
		],
		api: "faux",
		provider: "faux",
		model: "m1",
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: calls.length > 0 ? ("toolUse" as const) : ("stop" as const),
		timestamp,
	};
}

/**
 * Appends call `id`'s result, a result of `tool` (ending with a diagnostic of `code`, as Durable ends an interrupted or
 * aborted call).
 */
async function result(
	tx: Tx,
	id: string,
	output: string,
	isError: boolean,
	code?: string,
	tool = "bash",
): Promise<void> {
	await tx.appendEntry(ToolResultEntry, MAIN, {
		model: [
			{
				role: "toolResult",
				toolCallId: id,
				toolName: tool,
				content: [{ type: "text", text: output }],
				isError,
				timestamp: Date.now(),
			},
		],
		data: { diagnostics: code === undefined ? [] : [{ severity: "error", code, message: code }] },
	});
}
