// The model's handoff starts a fresh context in its own conversation without losing the transcript.

import { checkValue, obj, type Static, str } from "@earendil-works/p4/v1";
import { defineExtension, defineTool } from "@earendil-works/p4/v1/worker";
import { HANDOFF_TOOL } from "./own.ts";
import { harnessPlugin } from "./plugin.ts";

const HandoffArgs = obj({ text: str({ min: 1, max: 100_000, pattern: "\\S" }) });

/** A harness-owned extension: only the model can request a context change between rounds. */
export const HANDOFF = defineExtension({
	name: harnessPlugin.id("handoff"),
	tools: [
		defineTool({
			name: HANDOFF_TOOL,
			description:
				"Hand off to a fresh context in this conversation, only when the person asks for a handoff: never on your " +
				"own (a long context is no reason; compaction handles that). After this tool round, the run continues with your " +
				"text as its first message and none of the earlier messages in context. The transcript stays intact. " +
				"Write a self-contained continuation: the goal, current state, decisions, open items and relevant files. " +
				"Call this tool directly, not from a Code Mode script.",
			parameters: HandoffArgs,
			// Check before Durable's coercion: a scalar such as null must not become the entire new context.
			prepareArguments(args) {
				if (checkValue(HandoffArgs, args) !== undefined)
					throw new Error("Pass { text } with a non-blank string of at most 100,000 characters.");
				return args as Static<typeof HandoffArgs>;
			},
			callers: ["model"],
			// No separate write: Durable applies the control at the end of the round.
			replay: "safe",
			execute: async ({ text }) => ({
				output: [{ type: "text", text: "Handing off: a new context starts with your text." }],
				control: { handoff: text },
			}),
		}),
	],
});
