// The `subagent` tool's names the worker and the page share: the tool's, the main agent's, a one-shot's reply tool's.

/** The tool's name: every conversation's, and every subagent keeps it whatever its allowlist (harness/tool-allowlist.ts). */
export const SUBAGENT_TOOL = "subagent";

/** The main agent's name in the tool's calls: no subagent takes it. */
export const MAIN_NAME = "main";

/** The harness's one-shot reply tool (harness/reply.ts): its result's `details` carry `{ reply }`. */
export const REPLY_TOOL = "reply";
