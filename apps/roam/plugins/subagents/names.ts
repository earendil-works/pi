// The subagent tools' names the worker and the page share: their namespace's, each tool's, the main agent's, a
// one-shot's reply tool's.

/**
 * The subagent tools' namespace: the subagent tools kind's agent form. A subagent given any tool keeps those it
 * may call, whatever its allowlist (harness/tool-allowlist.ts).
 */
export const SUBAGENTS_NAMESPACE = "pi__subagents__tools";

/** The subagent tools' actions, each a tool in the namespace (`pi__subagents__tools__spawn`). */
export const SUBAGENT_ACTIONS = ["spawn", "send", "answer", "update", "stop", "list"] as const;

/** One of the subagent tools' actions. */
export type SubagentAction = (typeof SUBAGENT_ACTIONS)[number];

/** The installed name of the subagent tool of `action`. */
export function subagentTool(action: SubagentAction): string {
	return `${SUBAGENTS_NAMESPACE}__${action}`;
}

/**
 * The main agent's name in the tools' calls: no subagent takes it. The tools' own word, kept apart from the sessions
 * store's name of the main conversation's row, which the agents never see.
 */
export const MAIN_NAME = "main";

/** The harness's one-shot reply tool (harness/reply.ts): its result's `details` carry `{ reply }`. */
export const REPLY_TOOL = "reply";
