// The answer writer's worker facet: `TranscriptAnswer`, appending a finished answer through the session's open harness
// as Durable would.

import { AssistantEntry, defineFacet, until } from "@earendil-works/p4/v1";
import { ROOT_CONVERSATION_ID, SessionHarness } from "@earendil-works/p4/v1/worker";
import { ADMIT, TranscriptAnswer } from "./contract.ts";

/** The main conversation. */
const MAIN = ROOT_CONVERSATION_ID;

export default defineFacet((host) => {
	host.serve(
		TranscriptAnswer,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			return {
				answer: async ({ text, at }, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					await open.durable.commit(
						(tx) =>
							tx.appendEntry(AssistantEntry, MAIN, {
								model: [
									{
										role: "assistant",
										content: [{ type: "text", text }],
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
										stopReason: "stop",
										timestamp: at ?? Date.now(),
									},
								],
							}),
						ctx,
					);
					return null;
				},
			};
		},
		ADMIT,
	);
});
