// The code mode kind (`pi.harness.codemode`, target §6): whether the agents at and below its place get code mode (the
// `codemode` tool, its section and every tool behind it) and the token budget of a script's output when the script
// sets none. One per place (`override`); the nearest held with Use decides, none held or no Use: no code mode.
// Switched with Edit: people at Editor, agents only at Admin (it changes what agents may do). Data only: every facet
// imports it.

import { admin, bool, editor, type IdOf, int, method, obj, opt, type Static, str, viewer } from "@earendil-works/p4/v1";
import { AgentToolsV1 } from "./agent-tools-interface.ts";
import { messages } from "./messages.ts";
import { harnessPlugin } from "./plugin.ts";

/** A script's output budget when it sets none: Durable's own default (a test pins it). */
export const DEFAULT_MAX_OUTPUT_TOKENS = 10_000;

/** A script's default output budget, in tokens: bounded so one script can't fill a model's context. */
export const MaxOutputTokens = int({ min: 500, max: 200_000 });

/** Code mode's values (`configure`: each field given replaces its own, each left out is kept). */
export const CodemodeValues = obj({ maxOutputTokens: MaxOutputTokens });

/** Code mode's values (see `CodemodeValues`). */
export type CodemodeValues = Static<typeof CodemodeValues>;

/** The fields of a change of code mode's values (`CodemodeChange`), for a tool's parameters too. */
export const CODEMODE_CHANGE_FIELDS = { maxOutputTokens: opt(MaxOutputTokens) };

/** A change of code mode's values: each field given replaces its own. */
export const CodemodeChange = obj(CODEMODE_CHANGE_FIELDS);

/** What a make hands over: each field left out takes the kind's first value (on, Durable's budget). */
export const CodemodeInput = obj({ enabled: opt(bool()), maxOutputTokens: opt(MaxOutputTokens) });

/** Code mode: whether it is on and its default output budget (state), switched with Edit; Use gives it to agents. */
export const CodemodeKind = harnessPlugin.thing("codemode", {
	implements: AgentToolsV1,
	version: 1,
	// Override here: people at Editor make one nearer, agents only at Admin (it changes what agents may do).
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { enabled: bool(), maxOutputTokens: int() },
	methods: {
		// The switch flipped in the store's commit. Answers whether code mode is on then.
		switchCodemode: method(obj({ on: bool() }), bool()),
		// The values given changed in the store's commit, the others kept. Answers the values then.
		configure: method(CodemodeChange, CodemodeValues),
	},
	ticks: {
		read: { label: messages.message("tickCodemodeRead"), gives: ["enabled", "maxOutputTokens"], atLeast: viewer },
		use: { label: messages.message("tickCodemodeUse"), for: "agents", gives: ["read"], atLeast: viewer },
		// An editing tick gives the reading one (target §3).
		edit: {
			label: messages.message("tickCodemodeEdit"),
			gives: ["read", "switchCodemode", "configure"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: CodemodeInput,
	seed: { name: "Code mode", input: {} },
});

/** A code mode thing's id. */
export type CodemodeId = IdOf<typeof CodemodeKind>;

/** A code mode thing's id as a schema (see `CodemodeKind`). */
export const CodemodeId = str<CodemodeId>();
