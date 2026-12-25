// Tool switches (target §6, §18): the declaration of an agent tools kind that only switches tools on and off, one switch
// per tool and one more, `manage`, for the kind's own tools (make, config, switch). The plugin declares its kind with
// it (`docsPlugin.thing("tools", toolSwitches(["list", "read"], "Documentation tools"))`) and its switches as a value per thing
// (`docsPlugin.thingValue(DocsToolsKind, "switches", switchesValue(DOCS_SWITCHES))`), seeds one in Pi, and serves,
// gives and draws it with the harness's helpers (`serveToolSwitches`, `switchedTools`, `switchesPage`): a place
// overrides Pi's, a switch flips one tool in the value's transaction, and the nearest held with Use decides what the
// agents get. Data only: every facet imports it.

import {
	admin,
	arr,
	bool,
	editor,
	method,
	obj,
	oneOf,
	type ThingValueOptions,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools } from "./agent-tools-interface.ts";
import { messages } from "./messages.ts";

/** The switch of a tool switches kind's own tools (make, config, switch): on, the agents may manage these switches. */
export const MANAGE = "manage";

/**
 * The declaration of a tool switches kind over `tools` (the switches, in the order Settings shows them) and `manage`,
 * seeded in Pi as `seed` with every switch on: state `disabled` (the switches off), `switchTool` (one switch, in its
 * value's transaction), Read (Viewer), Use (the agents', Viewer: Read and the tools) and Edit (people at Editor, agents
 * at Admin: it changes what agents may do); made the same way (Override here). None of `tools` is `manage`: that is the
 * set's own.
 */
export function toolSwitches<const N extends string>(
	tools: readonly [N, ...N[]] &
		(typeof MANAGE extends N ? { readonly manage: "is the set's own switch: name yours otherwise" } : unknown),
	seed: string,
) {
	const { Tool, Disabled } = switchSchemas(tools);
	return {
		implements: AgentTools,
		version: 1,
		make: { atLeast: { people: editor, agents: admin } },
		// An agent deletes or moves no set it could not have made: it would undo what a person switched off.
		placeAtLeast: { people: editor, agents: admin },
		override: true,
		state: { disabled: Disabled },
		methods: { switchTool: method(obj({ tool: Tool, on: bool() }), Disabled) },
		ticks: {
			read: { label: messages.message("tickSwitchesRead"), gives: ["disabled"], atLeast: viewer },
			use: { label: messages.message("tickSwitchesUse"), for: "agents", gives: ["read"], atLeast: viewer },
			edit: {
				label: messages.message("tickSwitchesEdit"),
				gives: ["read", "switchTool"],
				atLeast: { people: editor, agents: admin },
			},
		},
		input: obj({ disabled: Disabled }),
		seed: { name: seed, input: { disabled: [] as (N | typeof MANAGE)[] } },
	} as const;
}

/** The schemas of a tool switches kind over `tools` and `manage`: one switch (`Tool`), the switches off (`Disabled`). */
export function switchSchemas<const N extends string>(tools: readonly [N, ...N[]]) {
	const Tool = oneOf(...tools, MANAGE);
	return { Tool, Disabled: arr(Tool) };
}

/**
 * The options of a tool switches kind's value per thing over `tools` and `manage`: the switches off, every switch on
 * until written (`<plugin>Plugin.thingValue(Kind, "switches", switchesValue(TOOLS))`). The switches are in the schema,
 * so a new one changes the stored value's fingerprint: a new version of the value (data.md).
 */
export function switchesValue(tools: readonly [string, ...string[]]): ThingValueOptions<string[]> {
	return { version: 1, schema: switchSchemas(tools).Disabled, empty: [] };
}

/** The switches off of a settings kind that switches no tools: only `manage`, which its own tools for the agents go by. */
export const ManageOff = arr(oneOf(MANAGE));

/** The switches off of such a kind (see `ManageOff`). */
export type ManageOff = (typeof MANAGE)[];

/**
 * What such a kind (session defaults, skills, ...) adds to its members: `disabled` (its Read's) and `switchTool` (its
 * Edit's). Kept beside its own values, a value per thing (`manageValue`, served by `serveManage`): on until switched.
 */
export const MANAGED = {
	state: { disabled: ManageOff },
	methods: { switchTool: method(obj({ tool: oneOf(MANAGE), on: bool() }), ManageOff) },
} as const;

/** The options of such a kind's value per thing (`<plugin>Plugin.thingValue(Kind, "<short>", manageValue)`). */
export const manageValue: ThingValueOptions<ManageOff> = { version: 1, schema: ManageOff, empty: [] };

/** A tool's switch: the last part of its name (`pi__docs__tools__list`'s is `list`). */
export function switchOf(tool: string): string {
	return tool.slice(tool.lastIndexOf("__") + 2);
}
