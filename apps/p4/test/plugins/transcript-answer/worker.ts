// The answer writer's worker facet: `TranscriptAnswer`, appending a finished answer, a run's step, a finished tool
// call, or a script calling `open` step by step, through the session's open harness as Durable would.

import {
	AssistantEntry,
	type Context,
	defineFacet,
	INPUT_ENTRY,
	senderText,
	ToolResultEntry,
	until,
} from "@earendil-works/p4/v1";
import { LiveDoc, ROOT_CONVERSATION_ID, SessionHarness } from "@earendil-works/p4/v1/worker";
import { ADMIT, TranscriptAnswer } from "./contract.ts";

/** The main conversation. */
const MAIN = ROOT_CONVERSATION_ID;

/** No usage: a test's answer costs nothing. */
const NO_USAGE = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

export default defineFacet((host) => {
	host.serve(
		TranscriptAnswer,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const open = async (ctx: Context) => (await until(harness, (value) => value !== undefined, ctx))!;
			return {
				answer: async ({ text, thinking, at }, ctx) => {
					await (await open(ctx)).durable.commit(
						(tx) =>
							tx.appendEntry(AssistantEntry, MAIN, {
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
				step: async ({ text, tool }, ctx) => {
					await (await open(ctx)).durable.commit(
						(tx) =>
							tx.appendEntry(AssistantEntry, MAIN, {
								model: [
									{
										role: "assistant",
										content: [
											{ type: "text", text },
											{ type: "toolCall", id: `step-${Date.now()}`, name: tool, arguments: {} },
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
				call: async ({ tool, what, result, path }, ctx) => {
					const id = `call-${Date.now()}`;
					await (await open(ctx)).durable.commit(async (tx) => {
						await tx.appendEntry(AssistantEntry, MAIN, {
							model: [
								{
									role: "assistant",
									content: [
										{
											type: "toolCall",
											id,
											name: tool,
											arguments: path === undefined ? { what } : { what, path },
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
						await tx.appendEntry(ToolResultEntry, MAIN, {
							model: [
								{
									role: "toolResult",
									toolCallId: id,
									toolName: tool,
									content: [{ type: "text", text: result }],
									isError: false,
									timestamp: Date.now(),
								},
							],
							data: { diagnostics: [] },
						});
					}, ctx);
					return null;
				},
				shown: async ({ call, things, workspace, to, step }, ctx) => {
					const durable = (await open(ctx)).durable;
					const nested = (index: number) => `${call}/c${index + 1}`;
					const details = (thing: string) => ({
						thing,
						workspace,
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
					await durable.commit(async (tx) => {
						const live = await tx.doc(LiveDoc, MAIN);
						switch (step) {
							case "start":
							case "quick": {
								await tx.appendEntry(MAIN, {
									kind: INPUT_ENTRY,
									data: { author: to },
									model: [
										{
											role: "user",
											content: [
												{ type: "text", text: senderText(to) },
												{ type: "text", text: "show it" },
											],
											timestamp: Date.now(),
										},
									],
								});
								await tx.appendEntry(AssistantEntry, MAIN, {
									model: [
										{
											role: "assistant",
											content: [
												{ type: "toolCall", id: call, name: "codemode", arguments: { code: "open" } },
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
								await tx.appendEntry(ToolResultEntry, MAIN, {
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
					return null;
				},
			};
		},
		ADMIT,
	);
});

/** The agents' `open` tool's name (the things plugin's `OPEN_TOOL`). */
const OPEN = "pi__things__workspace__open";
