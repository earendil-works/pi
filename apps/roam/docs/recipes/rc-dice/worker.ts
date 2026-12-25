// The dice plugin on a session's worker: its tools, each given while the dice tools in effect where the session sits
// have it on, and the set's own `make`, `config` and `switch` beside them, for agents that may change the set.
import { agentTool, arr, defineFacet, int, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { answered, defineTool, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { DICE_SWITCHES, DiceToolsKind } from "./contract.ts";

export default defineFacet((_host, self) => {
	switchedTools(self, DiceToolsKind, [roll(), pick()]);
	switchesTools(self, DiceToolsKind, {
		// The namespace's one line in every request: what the agent decides by whether to look the tools up.
		description: "Dice: roll dice, pick one of several at random.",
		names: DICE_SWITCHES,
		seed: "Dice tools",
	});
});

/** acme__dice__tools__roll: rolls dice. */
function roll() {
	return defineTool({
		name: agentTool(DiceToolsKind.name, "roll"), // the whole name; its last part is its switch
		description:
			"Rolls a die with `sides` sides (6 unless said) `times` times (once unless said). Answers `{ rolls }`.",
		parameters: obj({ sides: opt(int({ min: 2, max: 1_000 })), times: opt(int({ min: 1, max: 100 })) }),
		structuredOutputSchema: obj({ rolls: arr(int()) }),
		replay: "safe", // changes nothing: a restart may roll again
		execute: async ({ sides = 6, times = 1 }) =>
			answered({ rolls: Array.from({ length: times }, () => 1 + Math.floor(Math.random() * sides)) }),
	});
}

/** acme__dice__tools__pick: picks one of several texts. */
function pick() {
	return defineTool({
		name: agentTool(DiceToolsKind.name, "pick"),
		description: "Picks one of the texts in `from` at random. Answers `{ picked }`.",
		parameters: obj({ from: arr(str(), { min: 1, max: 1_000 }) }),
		structuredOutputSchema: obj({ picked: str() }),
		replay: "safe",
		execute: async ({ from }) => answered({ picked: from[Math.floor(Math.random() * from.length)]! }),
	});
}
