// The harness probe on a session's worker: in its kind's code-mode namespace `roam_test_harness_probe__counter`, its
// `list` while the agent holds a counter and its `add` while one gives Count (each named under the kind's agent form,
// `agentTool`), `counter__peek` (direct: offered to the model too, keeping its name) answering one count, and a prompt
// section naming each held counter's count.

import { agentTool, arr, bool, defineFacet, forbidden, int, invalid, obj, withTicks } from "@earendil-works/pi-roam/v1";
import { defineTool, type HeldThing, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { CounterId, CounterKind } from "./contract.ts";

/** A counter the agent holds. */
type Counter = HeldThing<typeof CounterKind>;

export default defineFacet((_host, self) => {
	thingHarness(self, CounterKind, (things) => {
		if (things.length === 0) return {};
		const countable = things.filter((counter) => counter.granted.has("count"));
		return {
			description: "Counters: numbers people and agents count up.",
			tools: [counterList(things), counterPeek(things), ...(countable.length > 0 ? [counterAdd(countable)] : [])],
			// Reads the held counters, so it is made with them: the part reruns only when they or a grant change.
			prompt: [
				{
					key: "counters",
					render: () => things.map(({ thing, ref }) => `${thing}: ${ref.value?.value ?? "?"}`).join("\n"),
				},
			],
		};
	});
});

/** The list tool: the counters the agent holds, with their counts and whether it may count. */
function counterList(things: readonly Counter[]) {
	return defineTool({
		name: agentTool(CounterKind.name, "list"),
		description: "Lists your counters: each one's `counter` (its id), `count` and whether you may `add`.",
		parameters: obj({}),
		structuredOutputSchema: arr(obj({ counter: CounterId, count: int(), add: bool() })),
		replay: "safe",
		execute: async () => {
			const rows = things.map(({ thing, ref, granted }) => ({
				counter: thing,
				count: ref.value?.value ?? 0,
				add: granted.has("count"),
			}));
			return { output: [{ type: "text", text: JSON.stringify(rows) }], structuredOutput: rows };
		},
	});
}

/** counter__peek: one counter's count, offered to the model directly. */
function counterPeek(things: readonly Counter[]) {
	return defineTool({
		name: "counter__peek",
		description: "Answers a counter's count (`counter` from roam_test_harness_probe__counter__list).",
		parameters: obj({ counter: CounterId }),
		structuredOutputSchema: obj({ count: int() }),
		replay: "safe",
		direct: true,
		execute: async ({ counter }) => {
			const result = { count: heldOf(things, counter).ref.value?.value ?? 0 };
			return { output: [{ type: "text", text: `count: ${result.count}` }], structuredOutput: result };
		},
	});
}

/** The add tool: counts a counter up. */
function counterAdd(things: readonly Counter[]) {
	return defineTool({
		name: agentTool(CounterKind.name, "add"),
		description:
			"Adds `by` (1 to 1000) to a counter you may count (`counter` from roam_test_harness_probe__counter__list). Answers `{ count }`.",
		parameters: obj({ counter: CounterId, by: int({ min: 1, max: 1_000 }) }),
		structuredOutputSchema: obj({ count: int() }),
		execute: async ({ counter, by }, _api, context) => {
			const count = withTicks(heldOf(things, counter).ref, "count"); // Count as it is now, not as offered
			if (count === undefined) throw forbidden(`harness-probe: you may not count ${counter}`);
			const result = { count: await count.add({ by }, context) };
			return { output: [{ type: "text", text: JSON.stringify(result) }], structuredOutput: result };
		},
	});
}

/** The held counter `counter`; one the agent doesn't hold is refused, naming the list. */
function heldOf(things: readonly Counter[], counter: CounterId): Counter {
	const held = things.find(({ thing }) => thing === counter);
	if (held === undefined) {
		throw invalid(
			"args",
			`harness-probe: you have no counter ${JSON.stringify(counter)} (see roam_test_harness_probe__counter__list)`,
		);
	}
	return held;
}
