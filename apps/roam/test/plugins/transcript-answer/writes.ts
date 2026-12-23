// The answer writer's writes (`TranscriptAnswer`'s methods), over any Durable harness: a finished answer, a run's step, a
// finished tool call, an input by an author (with its mentions), a run started or ended, a branch, a script calling `open` step by step, or
// a script's call whose output streams and goes as it ends (or that waits), as Durable writes them (its entries, and
// its live slots in `pi.live`). The writer's worker facet writes through the session's open harness; page stand-ins'
// conversations (`test/conversation-stand-in.ts`) through a Durable harness of their own, in memory. Test code: no
// plugin's files.

import type { Harness } from "@earendil-works/pi-durable";
import {
	AssistantEntry,
	type Context,
	type Implementation,
	type JsonObject,
	type JsonValue,
	ToolResultEntry,
} from "@earendil-works/pi-roam/v1";
import {
	conversationId,
	conversationKey,
	type ExpandedMention,
	type InputAuthor,
	inputDraft,
} from "@earendil-works/pi-roam/v1/harness";
import { LiveDoc, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import type { TranscriptAnswer } from "./contract.ts";

/** Durable's root conversation: where an answer (unless told another), a step, a call and a script are written. */
const ROOT = ROOT_CONVERSATION_ID;

/** A conversation no task owns: a branch of the session's tree. */
const OWNERLESS = { ownership: { kind: "ownerless" } } as const;

/** No usage: a test's answer costs nothing. */
const NO_USAGE = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

/** What the writes do: `TranscriptAnswer`'s methods. */
export type AnswerWrites = Implementation<typeof TranscriptAnswer>;

/**
 * The writes over the Durable harness `durable` answers (the session's open one, or a stand-in's); a script's `open`
 * shows its things through `show` as each call ends, as the tool does (the worker's `Shows`, or a stand-in's).
 */
export function answerWrites(
	durable: (context: Context) => Promise<Harness>,
	show: (things: readonly string[], context: Context) => Promise<void>,
): AnswerWrites {
	// Calls written within one millisecond still get ids of their own.
	let written = 0;
	// The scripts whose `open` calls showed their things already (as they ended): a settle shows the others'.
	const showed = new Set<string>();
	return {
		answer: async ({ text, thinking, at, conversation }, ctx) => {
			await (await durable(ctx)).commit(
				(tx) =>
					tx.appendEntry(AssistantEntry, conversation === undefined ? ROOT : conversationId(conversation), {
						model: [
							{
								role: "assistant",
								content: [
									...(thinking === undefined ? [] : [{ type: "thinking" as const, thinking }]),
									...(text === "" ? [] : [{ type: "text" as const, text }]),
								],
								api: "faux",
								provider: "faux",
								model: "m1",
								usage: NO_USAGE,
								stopReason: "stop",
								timestamp: at ?? Date.now(),
							},
						],
					}),
				ctx,
			);
			return null;
		},
		input: async ({ text, author, conversation, mentions = [], at }, ctx) => {
			await (await durable(ctx)).commit(
				(tx) =>
					tx.appendEntry(
						conversation === undefined ? ROOT : conversationId(conversation),
						inputEntry(author, text, mentions, at),
					),
				ctx,
			);
			return null;
		},
		run: async ({ conversation, running, turns = 1 }, ctx) => {
			await (await durable(ctx)).commit(async (tx) => {
				const live = await tx.doc(LiveDoc, conversationId(conversation));
				if (running) live.run = { taskId: 1 as never, inputs: [], turns };
				else delete live.run;
			}, ctx);
			return null;
		},
		failed: async ({ conversation, detail }, ctx) => {
			await (await durable(ctx)).commit(async (tx) => {
				const live = await tx.doc(LiveDoc, conversationId(conversation));
				delete live.run;
				live.runFailure = { taskId: 1 as never, inputs: [], reason: "model_error", detail };
			}, ctx);
			return null;
		},
		branch: async (_args, ctx) => conversationKey((await (await durable(ctx)).createConversation(OWNERLESS, ctx)).id),
		step: async ({ text, tool }, ctx) => {
			await (await durable(ctx)).commit(
				(tx) =>
					tx.appendEntry(AssistantEntry, ROOT, {
						model: [
							{
								role: "assistant",
								content: [
									{ type: "text", text },
									{ type: "toolCall", id: `step-${Date.now()}-${++written}`, name: tool, arguments: {} },
								],
								api: "faux",
								provider: "faux",
								model: "m1",
								usage: NO_USAGE,
								stopReason: "toolUse",
								timestamp: Date.now(),
							},
						],
					}),
				ctx,
			);
			return null;
		},
		call: async ({ tool, what, result, path, args, isError, details, image, diagnostics, durationMs }, ctx) => {
			const id = `call-${Date.now()}-${++written}`;
			// The test's own arguments, details and diagnostics, as JSON text: an object, a value and a list by
			// construction.
			const given = args === undefined ? undefined : (JSON.parse(args) as JsonObject);
			const kept = details === undefined ? undefined : (JSON.parse(details) as JsonValue);
			const noted = diagnostics === undefined ? [] : (JSON.parse(diagnostics) as Diagnostic[]);
			const content = [
				...(result === "" ? [] : [{ type: "text" as const, text: result }]),
				...(image === undefined ? [] : [{ type: "image" as const, data: image, mimeType: "image/png" }]),
				...(noted.length === 0 ? [] : [{ type: "text" as const, text: rendered(noted) }]),
			];
			await (await durable(ctx)).commit(async (tx) => {
				await tx.appendEntry(AssistantEntry, ROOT, {
					model: [
						{
							role: "assistant",
							content: [
								{
									type: "toolCall",
									id,
									name: tool,
									arguments: given ?? (path === undefined ? { what } : { what, path }),
								},
							],
							api: "faux",
							provider: "faux",
							model: "m1",
							usage: NO_USAGE,
							stopReason: "toolUse",
							timestamp: Date.now(),
						},
					],
				});
				await tx.appendEntry(ToolResultEntry, ROOT, {
					model: [
						{
							role: "toolResult",
							toolCallId: id,
							toolName: tool,
							content,
							...(kept === undefined ? {} : { details: kept }),
							isError: isError ?? false,
							...(durationMs === undefined ? {} : { durationMs }),
							timestamp: Date.now(),
						},
					],
					data: { diagnostics: noted },
				});
			}, ctx);
			return null;
		},
		shown: async ({ call, things, to, step }, ctx) => {
			const harness = await durable(ctx);
			const nested = (index: number) => `${call}/c${index + 1}`;
			// Each call's details as the `open` tool writes them (`OpenDetails`).
			const details = (thing: string) => ({
				thing,
				to: { person: to.kind === "person" ? to.person : "", name: to.name },
			});
			/** The script's calls' slots, running or (`done`) ended with their details. */
			const slots = (done: boolean) =>
				things.map((thing, index) => ({
					callId: nested(index),
					name: OPEN,
					status: done ? ("done" as const) : ("running" as const),
					parentCallId: call,
					parentTaskId: 2 as never,
					taskId: (3 + index) as never,
					arguments: { thing },
					...(done ? { details: details(thing), summary: { isError: false, durationMs: 3 } } : {}),
				}));
			await harness.commit(async (tx) => {
				const live = await tx.doc(LiveDoc, ROOT);
				switch (step) {
					case "start":
					case "quick": {
						await tx.appendEntry(ROOT, inputEntry(to, "show it"));
						await tx.appendEntry(AssistantEntry, ROOT, { model: [scriptAnswer(call, "open")] });
						live.run = { taskId: 1 as never, inputs: [], turns: 1 };
						live.tools = [{ callId: call, name: "codemode", status: "running", taskId: 2 as never }];
						// `quick`: the calls ended before the page saw them run (a script's calls take milliseconds).
						live.nestedTools = slots(step === "quick");
						return;
					}
					case "end": {
						live.nestedTools = slots(true);
						return;
					}
					case "settle": {
						await tx.appendEntry(ToolResultEntry, ROOT, {
							model: [
								{
									role: "toolResult",
									toolCallId: call,
									toolName: "codemode",
									content: [{ type: "text", text: "ok" }],
									details: {
										calls: things.map((thing, index) => ({
											id: index + 1,
											name: OPEN,
											args: JSON.stringify({ thing }),
											status: "ok",
											durationMs: 3,
										})),
									},
									isError: false,
									timestamp: Date.now(),
								},
							],
							data: { diagnostics: [] },
						});
						delete live.run;
						delete live.tools;
						delete live.nestedTools;
					}
				}
			}, ctx);
			// As the tool does once each call's checks passed: a call seen ending shows then; one seen only in the
			// script's result showed while the page didn't look.
			if (step === "quick" || step === "end" || (step === "settle" && !showed.has(call))) {
				showed.add(call);
				await show(things, ctx);
			}
			return null;
		},
		nested: async ({ call, tool, args, step }, ctx) => {
			await (await durable(ctx)).commit(async (tx) => {
				const live = await tx.doc(LiveDoc, ROOT);
				// The test's own arguments, as JSON text: an object by construction.
				const nested = {
					callId: `${call}/c1`,
					name: tool,
					parentCallId: call,
					parentTaskId: 2 as never,
					taskId: 3 as never,
					arguments: JSON.parse(args) as JsonObject,
				};
				if (step === "end") {
					// Durable's `finishSlot`: the slot done with its summary, its output dropped.
					live.nestedTools = [{ ...nested, status: "done", summary: { isError: false, durationMs: 3 } }];
					return;
				}
				await tx.appendEntry(AssistantEntry, ROOT, { model: [scriptAnswer(call, tool)] });
				live.run = { taskId: 1 as never, inputs: [], turns: 1 };
				live.tools = [{ callId: call, name: "codemode", status: "running", taskId: 2 as never }];
				live.nestedTools = [
					step === "wait"
						? { ...nested, status: "waiting" }
						: { ...nested, status: "running", output: "streamed bytes" },
				];
			}, ctx);
			return null;
		},
	};
}

/** The assistant's message calling code mode (call `call`) to run `code`. */
function scriptAnswer(call: string, code: string) {
	return {
		role: "assistant" as const,
		content: [{ type: "toolCall" as const, id: call, name: "codemode", arguments: { code } }],
		api: "faux",
		provider: "faux",
		model: "m1",
		usage: NO_USAGE,
		stopReason: "toolUse" as const,
		timestamp: Date.now(),
	};
}

/** The agents' `open` tool's name (the things plugin's `OPEN_TOOL`). */
const OPEN = "pi__things__workspace__open";

/**
 * An input entry by `author` saying `text` with `mentions` (none by default), as the harness writes one (`inputDraft`: its sender block
 * first, the mentions' expansions after the said text), written at `at` (now without).
 */
function inputEntry(author: InputAuthor, text: string, mentions: readonly ExpandedMention[] = [], at = Date.now()) {
	const draft = inputDraft(author, text, mentions);
	return { ...draft.entry, model: [{ role: "user" as const, content: [...draft.content], timestamp: at }] };
}

/** A diagnostic of a tool's result (Durable's `ToolDiagnostic`). */
type Diagnostic = { readonly severity: "info" | "warn" | "error"; readonly message: string; readonly code?: string };

/** Durable's rendering of a result's diagnostics, the text part it appends to the result's content. */
function rendered(diagnostics: readonly Diagnostic[]): string {
	return `<harness>\n${diagnostics.map((each) => `[${each.severity}] ${each.message}`).join("\n")}\n</harness>`;
}
