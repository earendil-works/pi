// The `subagent` tool's names the worker and the page share: the tool's own (its calls in a transcript, its card) and
// the main agent's in its calls (`to: "main"`, the author of the main agent's messages to a subagent), and a one-shot's
// reply tool's.

/** The tool's name: every conversation's, and every subagent keeps it whatever its allowlist (harness/tool-allowlist.ts). */
export const SUBAGENT_TOOL = "subagent";

/** The main agent's name in the tool's calls: no subagent takes it. */
export const MAIN_NAME = "main";

/** The harness's one-shot reply tool (harness/reply.ts): its result's `details` carry `{ reply }`. */
export const REPLY_TOOL = "reply";
