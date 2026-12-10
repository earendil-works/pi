// A one-shot subagent's reply (target §9, "Subagents"; ERNDL-726: "single shot codemode agent() should get a tool to
// return its structured response that automatically terminates the run"): a conversation whose settings carry a
// `reply` schema gets a direct tool `reply` whose parameters are that schema, in an extension of its own that only
// that conversation selects (every other conversation's selection leaves it out). Durable checks a call's arguments
// against the schema as for every tool, so a wrong shape comes back to the model as the usual argument error; a call
// that passes keeps the value in its result's `details` (`{ reply }`, where the subagents plugin reads it back), and the
// run ends after that round without another request, whatever else the round called: the extension's `afterTools` hook
// asks for `ReplyGiven`, which ends it (Durable's tool `terminate` ends a round only when every call of it asks to).

import {
	type AfterToolsDecision,
	defineExtension,
	defineTask,
	type Extension,
	GenerationTask,
	hook,
	hookTask,
} from "@earendil-works/p4/v1/worker";
import type { ConversationKey } from "./contract.ts";
import { harnessPlugin } from "./plugin.ts";
import { defineTool } from "./things-worker.ts";

/** The reply tool's name: every one-shot subagent's own. */
export const REPLY_TOOL = "reply";

/** The prefix of the reply extensions' names: one per conversation. */
const REPLY_EXTENSION = `${harnessPlugin.id("reply")}.`;

/** Whether `name` is a conversation's reply extension (left out of every other conversation's selection). */
export function isReplyExtension(name: string): boolean {
	return name.startsWith(REPLY_EXTENSION);
}

/** Ends the run its round's `afterTools` hook asked it for: a round in which a `reply` call passed. */
const ReplyGiven = defineTask<null, { phase: "done" }, AfterToolsDecision>({
	name: harnessPlugin.id("reply-given"),
	version: 1,
	initial: () => ({ phase: "done" }),
	phases: {
		done: (_task, runtime, context) =>
			runtime.commit(
				() => ({ status: "terminal", outcome: { status: "completed", result: { terminate: true } } }),
				context,
			),
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

/** The harness's extension with `ReplyGiven`, installed once for every conversation's reply extension's hook. */
export const REPLIES = defineExtension({ name: harnessPlugin.id("replies"), tasks: [ReplyGiven] });

/**
 * Conversation `conversation`'s reply extension: its `reply` tool over `schema` (a JSON Schema of an object), and the
 * hook that ends the run after a round in which it passed.
 */
export function replyExtension(conversation: ConversationKey, schema: object): Extension {
	return defineExtension({
		name: `${REPLY_EXTENSION}${conversation}`,
		tools: [
			defineTool({
				name: REPLY_TOOL,
				// Installed as it is (never through the harness's install): offered to the model in its one conversation.
				direct: true,
				description:
					"Gives your result to the agent that started you, in the shape it asked for, and ends your work after " +
					"this step. Call it once, when you are done.",
				// The schema the main agent gave at the spawn: Durable checks the arguments against it.
				parameters: schema as never,
				// The value as Durable checked it, in the result's details: where the subagents plugin reads it back.
				execute: async (args) => ({ output: [{ type: "text", text: "Replied." }], details: { reply: args } }),
			}),
		],
		hooks: [
			hook(GenerationTask, {
				afterTools: async (_assistant, results, api, context) => {
					for (const id of results) {
						const result = (await api.entry(id, context))?.model?.[0];
						if (result?.role === "toolResult" && result.toolName === REPLY_TOOL && !result.isError)
							return { tasks: [hookTask(ReplyGiven, null)] };
					}
					return undefined;
				},
			}),
		],
	});
}
