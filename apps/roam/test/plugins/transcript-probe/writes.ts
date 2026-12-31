// The probe's writes (`TranscriptProbe`'s methods but `letAnswer`, which answers the probe's model), over any Durable
// harness: the main conversation written as Durable would (a fixture of entries, a streaming answer and a run in
// `pi.live`, messages by their senders, a follow-up queued through Durable while a run goes on, a compaction, a stop, a
// failure, the probe's own entry kind, a chat message, tool calls with their results or live slots, a script's calls, an
// answer's spend in any conversation). The probe's worker facet writes through the session's open harness; a server test's
// conversations (`test/memory-conversations.ts`) through a Durable harness in memory. Test code: no plugin's files.

import type { Harness } from "@earendil-works/pi-durable";
import {
	AssistantEntry,
	CompactionEntry,
	type Context,
	epochOf,
	type Implementation,
	type JsonObject,
	ResetEntry,
	SystemEntry,
	ToolResultEntry,
	UserEntry,
} from "@earendil-works/pi-roam/v1";
import { conversationId, conversationKey, type InputAuthor, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import { LiveDoc, ROOT_CONVERSATION_ID, recordUsage, type Tx } from "@earendil-works/pi-roam/v1/worker";
import { ProbeNote, type TranscriptProbe } from "./contract.ts";

/** The main conversation. */
const MAIN = ROOT_CONVERSATION_ID;

/** What the writes do: `TranscriptProbe`'s methods but `letAnswer` (the probe's model's, on its worker). */
export type ProbeWrites = Omit<Implementation<typeof TranscriptProbe>, "letAnswer">;

/**
 * The writes over the Durable harness `durable` answers (the session's open one, or a stand-in's), their times from
 * `now` (one clock for every writer of a conversation: two messages never share a time, as two responses never do).
 */
export function probeWrites(durable: (context: Context) => Promise<Harness>, now: () => number): ProbeWrites {
	return {
		queueReplies: async (_args, context) => {
			const harness = await durable(context);
			const root = await harness.root(context);
			const { ask, reply, content, status } = requestEntries();
			await root.submit({ type: "write", entry: ask }, context);
			await harness.commit(async (tx) => {
				const live = await tx.doc(LiveDoc, MAIN);
				live.run = { taskId: 1 as never, inputs: [], turns: 0 };
			}, context);
			const queued = await root.submit({ type: "input", entry: reply, content, whenBusy: "steer" }, context);
			const statusNotice = await root.submit({ type: "input", entry: status, content, whenBusy: "steer" }, context);
			return { reply: queued.id, status: statusNotice.id };
		},
		placeReplies: async (queued, context) => {
			const harness = await durable(context);
			const root = await harness.root(context);
			const { reference, ask, reply, content, status } = requestEntries();
			await harness.abortSubmission(queued.reply, context, root.id);
			await harness.abortSubmission(queued.status, context, root.id);
			await harness.commit(async (tx) => {
				await tx.appendEntry(root.id, { kind: ask.kind, data: { request: true, toolCall: "another-call" } });
				await tx.appendEntry(root.id, {
					...reply,
					model: [{ role: "user", content, timestamp: 1 }],
				});
				await tx.appendEntry(root.id, { kind: reply.kind, data: { ...reference, status: "declined" } });
				await tx.appendEntry(root.id, { ...status, model: [{ role: "user", content, timestamp: 2 }] });
				await tx.appendEntry(root.id, {
					kind: reply.kind,
					data: { ...reference, status: "resolved", answer: { text: 10 } },
				});
			}, context);
			return null;
		},
		revealWindow: async (_args, ctx) => revealWindow(await durable(ctx), ctx),
		markers: async ({ entries }, ctx) =>
			(await durable(ctx)).commit(async (tx) => {
				const ids = [];
				for (const { kind, text } of entries) {
					const timestamp = now();
					const entry =
						kind === "reset"
							? await tx.appendEntry(ResetEntry, MAIN, {
									head: "self",
									...(text === undefined ? {} : { model: [{ role: "user", timestamp, content: text }] }),
								})
							: await tx.appendEntry(CompactionEntry, MAIN, {
									data: { reason: kind },
									model: [
										{ role: "user", timestamp, content: kind === "manual" ? [{ type: "text", text }] : text },
									],
								});
					ids.push(entry.id);
				}
				return ids;
			}, ctx),
		spend: async ({ conversation, cost }, ctx) => {
			const id = conversation === undefined ? MAIN : conversationId(conversation);
			const usage = {
				input: 1000,
				output: 500,
				cacheRead: 4000,
				cacheWrite: 100,
				totalTokens: 5600,
				cost: {
					input: cost / 10,
					output: cost / 2,
					cacheRead: (cost * 3) / 10,
					cacheWrite: cost / 10,
					total: cost,
				},
			};
			return (await durable(ctx)).commit(async (tx) => {
				const entry = await tx.appendEntry(AssistantEntry, id, {
					model: [{ ...answer(`It cost ${cost}.`, now()), usage }],
				});
				await recordUsage(tx, id, "models", "faux/m1", usage);
				return entry.id;
			}, ctx);
		},
		fork: async ({ at }, ctx) => {
			const root = await (await durable(ctx)).root(ctx);
			return conversationKey((await root.fork(at, { ownership: { kind: "ownerless" } }, ctx)).id);
		},
		seed: async ({ count, images = 0, callsPerTurn = 2, from }, ctx) => {
			const harness = await durable(ctx);
			const shot = images > 0 ? png(200_000) : "";
			let written = 0;
			let call = 0;
			// In commits of 200 entries: a long conversation, as Durable keeps it.
			while (written < count) {
				await harness.commit(async (tx) => {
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
			const harness = await durable(ctx);
			await harness.commit(async (tx) => {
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
				await harness.commit(async (tx) => {
					const live = await tx.doc(LiveDoc, MAIN);
					live.generation = { attempt: 1, message: partial as never };
				}, ctx);
			}
			if (!commit) return null;
			await harness.commit(async (tx) => {
				await tx.appendEntry(AssistantEntry, MAIN, { model: [answer(text, at, [], thinking)] });
				const live = await tx.doc(LiveDoc, MAIN);
				delete live.generation;
				delete live.run;
			}, ctx);
			return null;
		},
		busy: async ({ on }, ctx) => {
			await (await durable(ctx)).commit(async (tx) => {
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
			await (await durable(ctx)).commit((tx) => said(tx, from, content, now()), ctx);
			return null;
		},
		foreign: async ({ text, queued }, ctx) => {
			const harness = await durable(ctx);
			const entry = { kind: "probe.foreign", data: { text } };
			if (queued) {
				const root = await harness.root(ctx);
				await root.submit({ type: "input", content: text, entry, whenBusy: "followUp" }, ctx);
				return null;
			}
			await harness.commit(
				(tx) => tx.appendEntry(MAIN, { ...entry, model: [{ role: "user", content: text, timestamp: now() }] }),
				ctx,
			);
			return null;
		},
		drawn: async ({ from, note, text, queued }, ctx) => {
			const draft = inputDraft(from, text, [], { kind: ProbeNote.kind, data: { from: note, text } });
			const harness = await durable(ctx);
			if (queued) {
				await (await harness.root(ctx)).submit({ ...draft, whenBusy: "followUp" }, ctx);
				return null;
			}
			await harness.commit(
				(tx) =>
					tx.appendEntry(MAIN, {
						...draft.entry,
						model: [{ role: "user", content: draft.content, timestamp: now() }],
					}),
				ctx,
			);
			return null;
		},
		queue: async ({ text, from, whenBusy }, ctx) => {
			const root = await (await durable(ctx)).root(ctx);
			return (await root.submit({ ...inputDraft(from, text, []), whenBusy: whenBusy ?? "followUp" }, ctx)).id;
		},
		compaction: async ({ step, task }, ctx) => {
			await (await durable(ctx)).commit(async (tx) => {
				const live = await tx.doc(LiveDoc, MAIN);
				if (step === "start") {
					live.compactions = [{ taskId: (task ?? 7) as never, trigger: "threshold", blocking: true, attempt: 1 }];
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
			await (await durable(ctx)).commit(
				(tx) =>
					tx.appendEntry(AssistantEntry, MAIN, {
						model: [{ ...answer(text, now()), stopReason: "aborted" as const }],
					}),
				ctx,
			);
			return null;
		},
		failed: async ({ error }, ctx) => {
			await (await durable(ctx)).commit(
				(tx) =>
					tx.appendEntry(AssistantEntry, MAIN, {
						model: [{ ...answer("", now()), stopReason: "error" as const, errorMessage: error }],
					}),
				ctx,
			);
			return null;
		},
		note: async ({ from, text }, ctx) => {
			await (await durable(ctx)).commit(async (tx) => {
				await tx.appendEntry(ProbeNote, MAIN, { data: { from, text } });
				await tx.appendEntry(MAIN, { kind: "probe.unknown", data: { nothing: true } });
			}, ctx);
			return null;
		},
		chat: async ({ from, text }, ctx) => {
			if (from.kind !== "person") throw new Error("probe: a chat message is a person's");
			const data = { author: from, said: text, mentions: [], sentAt: epochOf(now()) };
			await (await durable(ctx)).commit((tx) => tx.appendEntry(ChatEntry, MAIN, { data }), ctx);
			return null;
		},
		call: async ({ tool, what, result: output, isError = false, code }, ctx) => {
			const id = `call-${now()}`;
			await (await durable(ctx)).commit(async (tx) => {
				await tx.appendEntry(AssistantEntry, MAIN, {
					model: [answer("", now(), [{ id, name: tool, arguments: { what } }])],
				});
				if (output !== undefined) await result(tx, id, output, isError, code);
			}, ctx);
			return null;
		},
		slot: async ({ tool, what, status, output, thinking, text = "", startedAt }, ctx) => {
			const id = `call-${now()}`;
			await (await durable(ctx)).commit(async (tx) => {
				await tx.appendEntry(AssistantEntry, MAIN, {
					model: [answer(text, startedAt ?? now(), [{ id, name: tool, arguments: { what } }], thinking)],
				});
				const live = await tx.doc(LiveDoc, MAIN);
				if (startedAt !== undefined) delete live.generation;
				live.run = { taskId: 1 as never, inputs: [], turns: 1 };
				live.tools = [{ callId: id, name: tool, status: status as "running", output }];
			}, ctx);
			return id;
		},
		orphan: async ({ tool, result: output }, ctx) => {
			await (await durable(ctx)).commit((tx) => result(tx, `orphan-${now()}`, output, false, undefined, tool), ctx);
			return null;
		},
		script: async ({ code, calls }, ctx) => {
			const id = `call-${now()}`;
			await (await durable(ctx)).commit(async (tx) => {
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
		settle: async ({ toolCall, result: output, goesOn = false }, ctx) => {
			await (await durable(ctx)).commit(async (tx) => {
				await result(tx, toolCall, output, false);
				const live = await tx.doc(LiveDoc, MAIN);
				delete live.tools;
				if (!goesOn) delete live.run;
			}, ctx);
			return null;
		},
	};
}

/** A clock for `probeWrites`: the time now, or a millisecond after the last it gave. */
export function probeClock(): () => number {
	let clock = Date.now();
	return () => {
		clock = Math.max(clock + 1, Date.now());
		return clock;
	};
}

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

/** A request the server has no longer, with a follow-up reply and its status notice. */
function requestEntries() {
	const reference = { request: "request-only-on-disk", toolCall: "call-only-on-disk" };
	const ask = { kind: "pi.things.request", data: reference };
	const reply = {
		kind: "pi.things.reply",
		data: { ...reference, status: "resolved", answer: { text: "<em>Tuesday</em>" } },
	};
	const content = 'Question status update (JSON): {"serverOnly": "never display"}';
	const status = { kind: "pi.things.request-status", data: { request: reference.request, status: "resolved" } };
	return { reference, ask, reply, content, status };
}

/** A message, a note, a purged request, and two gaps of system entries around another message before the live tail. */
async function revealWindow(harness: Harness, ctx: Context) {
	const root = await harness.root(ctx);
	const [first, second] = await harness.commit(async (tx) => {
		const first = await tx.appendEntry(AssistantEntry, MAIN, { model: [answer("The outgoing answer.", 1)] });
		const second = await tx.appendEntry(AssistantEntry, MAIN, {
			model: [answer("The destination note.", Date.now(), [{ id: "step-1", name: "read", arguments: {} }])],
		});
		return [first.id, second.id] as const;
	}, ctx);
	await root.submit(
		{
			type: "write",
			entry: { kind: "pi.things.request", data: { request: "purged-request", toolCall: "earlier-call" } },
		},
		ctx,
	);
	const ask = (await root.entries({ order: "descending" }, 1, undefined, ctx)).items[0]!.id;
	return harness.commit(async (tx) => {
		const blank = async (timestamp: number) =>
			(await tx.appendEntry(SystemEntry, MAIN, { model: [{ role: "system", content: "", timestamp }] })).id;
		await blank(3);
		const invisible = await blank(4);
		for (let i = 5; i < 250; i++) await blank(i);
		const middle = await tx.appendEntry(AssistantEntry, MAIN, {
			model: [answer("A committed message midway through the gap.", 250)],
		});
		for (let i = 251; i < 510; i++) await blank(i);
		const tail = await tx.appendEntry(AssistantEntry, MAIN, { model: [answer("The live tail.", 1_000_000_000_000)] });
		return { first, second, ask, invisible, middle: middle.id, tail: tail.id };
	}, ctx);
}
