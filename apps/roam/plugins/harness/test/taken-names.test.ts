// What a plugin's author is told of a tool that can't have its name in a tool set (`tool-names.ts`): one named as the
// set's own `make`, `config` or `switch`, one whose switch would be the set's `manage`, one named by its verb alone. On a
// session's worker with the set held: each is left out and told once, in the log, with what to write instead; the set's
// other tools stay, its own among them. A switch named `manage` is refused as the author writes it, by the types.

import assert from "node:assert/strict";
import { it } from "node:test";
import { agentTool, BACKGROUND_CONTEXT as context, defineFacet, obj, plugin, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { defineTool, type HeldThing, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { eventually } from "../../../test/until.ts";
import { harnessWorld, holdingOf } from "./world.ts";

const kitPlugin = plugin("test-kit");
const SWITCHES = ["switch", "roll", "hammer"] as const;
const KitTools = kitPlugin.thing("tools", toolSwitches(SWITCHES, "Kit tools"));

/** The set held with every switch on, as a stand-in: the part reads only these members of its reference. */
const HELD = {
	thing: "kit",
	kind: KitTools.name,
	depth: 0,
	granted: new Set(["read", "use"]),
	ref: {
		state: { value: { kind: "live" } },
		granted: new Set(["read", "use"]),
		disabled: { value: [], watch: async () => ({ value: [], start: () => {}, stop: async () => ({}) }) },
	},
} as unknown as HeldThing;

/** A tool named `name` that answers nothing of use. */
const tool = (name: string) =>
	defineTool({
		name,
		description: "Does it.",
		parameters: obj({}),
		structuredOutputSchema: str(),
		execute: async () => ({ content: [], structuredOutput: "done" }),
	});

it("leaves out a tool with a taken or a bare name, says what to write instead, and keeps the set's others", async (t) => {
	const said: string[] = [];
	t.mock.method(console, "error", (...args: unknown[]) => void said.push(args.map(String).join(" ")));
	const w = await harnessWorld(context, {
		holding: holdingOf({ [KitTools.name]: [HELD] }),
		facets: [
			{
				name: kitPlugin.name,
				facet: defineFacet((_host, self) => {
					switchedTools(self, KitTools, [
						tool(agentTool(KitTools.name, "switch")),
						tool(agentTool(KitTools.name, "manage")),
						tool("roll"),
						tool(agentTool(KitTools.name, "hammer")),
					]);
					switchesTools(self, KitTools, { description: "A kit.", names: SWITCHES, seed: "Kit" });
				}),
			},
		],
	});
	try {
		const named = async () => {
			const root = await (await w.harness(context)).durable.conversation(ROOT_CONVERSATION_ID, context);
			return (await root!.agent(context)).callable
				.map(({ name }) => name)
				.filter((name) => name.startsWith("test_kit__") || name === "roll")
				.sort();
		};
		assert.deepEqual(
			await eventually(named, (names) => names.length > 0),
			["config", "hammer", "make", "switch"].map((verb) => `test_kit__tools__${verb}`),
		);
		const told = (words: string) => said.filter((line) => line.includes(words)).length;
		assert.deepEqual(
			[
				told("test_kit__tools__switch is taken by the set's own switch tool: name yours otherwise, for example"),
				told("test_kit__tools__manage ends in manage, the switch of the set's own tools"),
				told("the tool name roll is only the last part of one: write test_kit__tools__roll"),
			],
			[1, 1, 1],
			said.join("\n"),
		);
	} finally {
		await w.close(context);
	}
});

it("refuses a switch named `manage` in the types", () => {
	// @ts-expect-error: `manage` is the set's own switch.
	toolSwitches(["roll", "manage"], "Kit tools");
	toolSwitches(["roll", "make"], "Kit tools");
});
