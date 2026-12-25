// The tally kind on a session's worker: its tools in its kind's code-mode namespace `acme__tally__tally`, given through
// the tally tools in effect where the session sits, each while its switch is on: `make` a tally in the session or a
// place with a role, `read` one's count and goal, `add` to one the agents may count; each opens its tally for the call
// (no tally is held) and checks its tick then (`getThingWith`). The agent finds tallies with
// `pi__things__workspace__things`. A gate on `add`, always installed: a big count waits for a person's yes. A mentioned tally's expansion: its count and goal, read as the agents (the tally opened for
// the call, as a tool opens it).
import {
	agentKind,
	agentTool,
	bool,
	defineFacet,
	int,
	obj,
	opt,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord, defineSignal, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	switchedTools,
	switchesTools,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import { ADD_TOOL, TALLY_SWITCHES, TallyId, TallyKind, TallyToolsKind } from "./contract.ts";
import { tallyPlugin } from "./plugin.ts";

/** Where a tally's id comes from, as the tools' descriptions say it. */
const TALLY_FROM = `\`tally\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** The tools' namespace, the tally kind's: its one line in every request. */
const TALLIES = { name: agentKind(TallyKind.name), description: "Tallies: numbers people count up, with goals." };

export default defineFacet((_host, self) => {
	switchedTools(self, TallyToolsKind, ({ here }) => [read(), add(), make(here)], TALLIES);
	// The set's own make, config and switch, listed in the same namespace: no second line in every request.
	switchesTools(self, TallyToolsKind, {
		namespace: TALLIES,
		makes: "a tally",
		names: TALLY_SWITCHES,
		seed: "Tally tools",
	});
	// The gate, on the kind: whichever set gives `add`.
	thingTools(self, TallyKind, { description: TALLIES.description, tools: () => [], hooks: BIG_COUNTS });
	// A tally mentioned in an input: what the model reads of it, within the mention's budget (a line here).
	thingMention(self, TallyKind, {
		expand: async (tally) => {
			// Read, as it is now: without it the agents may not read the tally (its id, no content).
			const read = withTicks(tally, "read");
			if (read === undefined) return { kind: "unavailable" };
			return {
				kind: "expanded",
				content: [{ type: "text", text: `count ${read.count.value}, goal ${read.goal.value}` }],
			};
		},
	});
});

/** acme__tally__tally__make: a tally in the session, or in `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: agentTool(TallyKind.name, "make"),
		description:
			`Makes a tally in your session, or in a place (${WORKSPACE_FROM}), starting at \`start\`. ` +
			`Answers \`{ tally }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			name: str({ min: 1, max: 200 }),
			start: opt(int({ min: 0, max: 1_000_000 })),
		}),
		structuredOutputSchema: obj({ tally: TallyId }),
		execute: async ({ workspace, name, ...input }, _api, context) =>
			answered({
				tally: await chord((ctx) => makeAsAgents(here, workspace, TallyKind, { name, input }, ctx), context),
			}),
	});
}

/** acme__tally__tally__read: a tally's count and goal. */
function read() {
	return defineTool({
		name: agentTool(TallyKind.name, "read"),
		description: `Reads a tally's \`count\` and \`goal\` (0: none; ${TALLY_FROM}).`,
		parameters: obj({ tally: TallyId }),
		structuredOutputSchema: obj({ count: int(), goal: int() }),
		replay: "safe",
		execute: async ({ tally }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const reading = await getThingWith(TallyKind, tally, "read", ctx);
					return { count: reading.count.value, goal: reading.goal.value };
				}, context),
			),
	});
}

/** acme__tally__tally__add: counts a tally up. */
function add() {
	return defineTool({
		name: ADD_TOOL,
		description:
			`Adds \`by\` (1 to 1000) to a tally you may count (${TALLY_FROM}). More than 100 waits for a person's yes. ` +
			"Answers `{ count }`.",
		parameters: obj({ tally: TallyId, by: int({ min: 1, max: 1_000 }) }),
		structuredOutputSchema: obj({ count: int() }),
		execute: async ({ tally, by }, _api, context) =>
			answered({
				// Counted as the agents may now, at the call.
				count: await chord(
					async (ctx) => (await getThingWith(TallyKind, tally, "write", ctx)).add({ by }, ctx),
					context,
				),
			}),
	});
}

/**
 * A person's answer to a big count: whatever shows the question signals the parked call's task with it. Signal names
 * are every extension's, so the plugin's id.
 */
export const BigCount = defineSignal({
	name: tallyPlugin.id("big-count"),
	version: 1,
	schema: obj({ allow: bool() }),
});

/** The gate, made once: an `acme__tally__tally__add` of more than 100 waits for a yes, asked again on every wake. */
const BIG_COUNTS = [
	hook(ToolTask, {
		beforeTool: async (call, api, context) => {
			if (call.name !== ADD_TOOL || Number(call.arguments.by) <= 100) return undefined;
			const key = `${call.arguments.tally}:${call.arguments.by}`; // other arguments, another question
			const answer = await api.readSignal(BigCount, key, context);
			if (answer === undefined) return { sleep: { signals: [BigCount.key(key)] } }; // parked
			if (answer.kind === "value" && answer.value.allow) return undefined;
			return { block: "tally: the count was not approved" };
		},
	}),
];
