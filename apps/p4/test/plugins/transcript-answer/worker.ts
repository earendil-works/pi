// The answer writer's worker facet: `TranscriptAnswer`, appending a finished answer, or a finished tool call, through
// the session's open harness as Durable would.

import { AssistantEntry, type Context, defineFacet, ToolResultEntry, until } from "@earendil-works/p4/v1";
import { ROOT_CONVERSATION_ID, SessionHarness } from "@earendil-works/p4/v1/worker";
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
				answer: async ({ text, at }, ctx) => {
					await (await open(ctx)).durable.commit(
						(tx) =>
							tx.appendEntry(AssistantEntry, MAIN, {
								model: [
									{
										role: "assistant",
										content: [{ type: "text", text }],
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
			};
		},
		ADMIT,
	);
});
