// The model tools kind (`pi.model-tools.tools`, target §3, §6, §18): the agents' tools over the models their model
// providers offer beside chat: `classify` (a classifier model's answers) and `generate_images` (an image model's
// images, written to the session's machine), with `models` listing those models.
// A switch is no tick: Edit flips one in the store's commit (`switchTool`), so flips at once by several people or
// calls all hold. `disabled` holds only the switches the kind knows (`MODEL_SWITCHES`: the tools' and `manage`, the
// kind's own tools for the agents, last); one absent is on. Pi seeds one, all on (`seed`); a person makes one nearer to
// override it.
//
// Agents switch them only at Admin: it changes what agents may do. Data only: every facet imports it.

import { admin, arr, bool, editor, type IdOf, method, obj, oneOf, str, viewer } from "@earendil-works/pi-roam/v1";
import { AgentTools, MANAGE } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { modelToolsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/**
 * The switches by name, in the order the page shows them: `classifiers` gives `classify`, `images` gives
 * `generate_images` (`models` comes with either).
 */
export const MODEL_TOOLS = ["classifiers", "images"] as const;

/** A switch's name (one of `MODEL_TOOLS`). */
export const ModelTool = oneOf(...MODEL_TOOLS);

/** A switch's name (see `ModelTool`). */
export type ModelTool = (typeof MODEL_TOOLS)[number];

/**
 * The kind's switches in the order the page shows them: the tools' (`MODEL_TOOLS`), then `manage` (on, the agents get
 * the kind's own tools: `make`, `config`, `switch`).
 */
export const MODEL_SWITCHES = [...MODEL_TOOLS, MANAGE] as const;

/** A switch's name (one of `MODEL_SWITCHES`). */
export const ModelSwitch = oneOf(...MODEL_SWITCHES);

/** A switch's name (see `ModelSwitch`). */
export type ModelSwitch = (typeof MODEL_SWITCHES)[number];

/** The switches switched off (absent: on). */
export const Disabled = arr(ModelSwitch);

/** The model tools: which are switched off (state), switched with Edit; Read shows them, Use gives them to agents. */
export const ModelToolsKind = modelToolsPlugin.thing("tools", {
	// One of the agent tools, under their heading in Settings. No members of its own: implementing it at version 1
	// leaves the kind's contract as it was (a test pins it).
	implements: AgentTools,
	version: 1,
	// Override here: people at Editor make one nearer, agents only at Admin (it changes what agents may do).
	make: { atLeast: { people: editor, agents: admin } },
	placeAtLeast: { people: editor, agents: admin },
	override: true,
	state: { disabled: Disabled },
	methods: {
		// One switch flipped in the store's commit, the others kept: two at once both hold. Answers `disabled` then.
		switchTool: method(obj({ tool: ModelSwitch, on: bool() }), Disabled),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["disabled"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		// An editing tick gives the reading one (target §3).
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "switchTool"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ disabled: Disabled }),
	seed: { name: "Model tools", input: { disabled: [] } },
});

/** A model tools thing's id. */
export type ModelToolsId = IdOf<typeof ModelToolsKind>;

/** A model tools thing's id as a schema (see `ModelToolsKind`). */
export const ModelToolsId = str<ModelToolsId>();
