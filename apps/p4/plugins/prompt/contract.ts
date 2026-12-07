// The instructions kind (`p4.prompt.instructions`, target §18): a text people write for the agents of a workspace. Made
// by people (an agent never writes its own instructions). It stacks `all`: every instructions thing from Pi down to a
// session reaches that session's agent, nearest last. Read gives the text: people see it, the agents get it in their
// prompt; Edit lets people change it (`set`). A new link gives Everyone here and the agents Read, guests nothing. Data
// only: every facet imports it, and `/v1` promises it (`InstructionsKind`).

import { type IdOf, method, obj, opt, str } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { promptPlugin } from "./plugin.ts";

/** An instructions text: no limit of its own, so people may write as much as they want the agents to read. */
export const InstructionsText = str();

/** Instructions: Read gives the text, Edit gives it with `set`. */
export const InstructionsKind = promptPlugin.thing("instructions", {
	version: 1,
	makers: "people",
	state: { text: InstructionsText },
	methods: {
		/** Replaces the text. */
		set: method(obj({ text: InstructionsText })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["text"] },
		// An editing tick gives the reading one (target §3): nobody changes a text they can't see.
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "set"] },
	},
	defaultTicks: { everyone: ["read"], agents: ["read"] },
	/** The text to start with: `""` when left out. */
	input: obj({ text: opt(InstructionsText) }),
});

/** An instructions thing's id. */
export type InstructionsId = IdOf<typeof InstructionsKind>;
export const InstructionsId = str<InstructionsId>();
