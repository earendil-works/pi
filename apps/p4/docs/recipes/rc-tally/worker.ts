// The tally kind on a session's worker: `acme__tally__tally__list` while the agent holds a tally, `acme__tally__tally__add` while one gives Count,
// in its kind's code-mode namespace `acme__tally__tally`, a prompt section naming the tallies and their counts, a gate
// (a big count waits for a person's yes), and a mentioned tally's expansion: its count and goal, read as the agent.
import { agentTool, arr, bool, defineFacet, forbidden, int, invalid, obj, str, withTicks } from "@earendil-works/p4/v1";
import {
	defineSignal,
	defineTool,
	type HeldThing,
	hook,
	ToolTask,
	thingHarness,
	thingMention,
} from "@earendil-works/p4/v1/worker";
import { TallyId, TallyKind } from "./contract.ts";
import { tallyPlugin } from "./plugin.ts";

/** A tally the agent holds. */
type Tally = HeldThing<typeof TallyKind>;

export default defineFacet((_host, self) => {
	// A tally mentioned in an input: what the model reads of it, within the mention's budget (a line here).
	thingMention(self, TallyKind, {
		expand: async (held) => {
			// Read, as it is now: a tick withdrawn since the mention was checked makes it unavailable (no id, no content).
			const read = withTicks(held.ref, "read");
			if (read === undefined) return { kind: "unavailable" };
			return {
				kind: "expanded",
				content: [{ type: "text", text: `count ${read.count.value}, goal ${read.goal.value}` }],
			};
		},
	});
	thingHarness(self, TallyKind, (things) => {
		if (things.length === 0) return {};
		const writable = things.filter((tally) => tally.granted.has("write"));
		return {
			description: "Tallies: numbers people count up, with goals.",
			tools: [tallyList(things), ...(writable.length > 0 ? [tallyAdd(writable)] : [])],
			hooks: BIG_COUNTS,
			// Reads the held tallies, so it is made with them: the part reruns only when they or a grant change.
			prompt: {
				key: "tallies",
				render: () => things.map(({ ref }) => `${ref.name.value}: ${ref.count?.value ?? "?"}`).join("\n"),
			},
		};
	});
});

/** acme__tally__tally__list: the tallies the agent holds, with their counts and whether it may count. */
function tallyList(things: readonly Tally[]) {
	return defineTool({
		name: agentTool(TallyKind.name, "list"),
		description:
			"Lists your tallies: each one's `tally` (its id, what acme__tally__tally__add takes), `name`, `count`, `goal` and whether you may `add`.",
		parameters: obj({}),
		structuredOutputSchema: arr(obj({ tally: TallyId, name: str(), count: int(), goal: int(), add: bool() })),
		replay: "safe",
		execute: async () => {
			const rows = things.map(({ thing, ref, granted }) => ({
				tally: thing,
				name: ref.name.value,
				count: ref.count?.value ?? 0,
				goal: ref.goal?.value ?? 0,
				add: granted.has("write"),
			}));
			return { output: [{ type: "text", text: JSON.stringify(rows) }], structuredOutput: rows };
		},
	});
}

/** acme__tally__tally__add: counts a tally up. */
function tallyAdd(things: readonly Tally[]) {
	return defineTool({
		name: agentTool(TallyKind.name, "add"),
		description:
			"Adds `by` (1 to 1000) to a tally you may count (`tally` from acme__tally__tally__list). Answers `{ count }`.",
		parameters: obj({ tally: TallyId, by: int({ min: 1, max: 1_000 }) }),
		structuredOutputSchema: obj({ count: int() }),
		execute: async ({ tally, by }, _api, context) => {
			const held = things.find(({ thing }) => thing === tally);
			if (held === undefined) {
				throw invalid(
					"args",
					`tally: you have no tally ${JSON.stringify(tally)} you may count (see acme__tally__tally__list)`,
				);
			}
			const write = withTicks(held.ref, "write"); // Count as it is now, not as offered
			if (write === undefined) throw forbidden(`tally: you may not count ${tally}`);
			const result = { count: await write.add({ by }, context) };
			return { output: [{ type: "text", text: JSON.stringify(result) }], structuredOutput: result };
		},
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
			if (call.name !== agentTool(TallyKind.name, "add") || Number(call.arguments.by) <= 100) return undefined;
			const key = `${call.arguments.tally}:${call.arguments.by}`; // other arguments, another question
			const answer = await api.readSignal(BigCount, key, context);
			if (answer === undefined) return { sleep: { signals: [BigCount.key(key)] } }; // parked
			if (answer.kind === "value" && answer.value.allow) return undefined;
			return { block: "tally: the count was not approved" };
		},
	}),
];
