// The coding tools kind (`p4.tools.coding`, target §3, §6, §18): the agent's read, write, edit and bash
// on the machine its conversation works on. The coding app's Coding makes one as a fixed thing (ERNDL-1275); a nearer
// one is made by people at Editor, agents only at Admin ("Override here"); nothing is made by this plugin. It stacks `nearest`: a nearer coding tools thing replaces a
// farther one whole, one per workspace. Its four ticks are for the agents only and give no member: each is named as
// Durable's tool it puts in the agent's hands (decision 120 addendum), so `granted.has(tool.name)` decides a tool. A
// new link gives the agents all four; nobody is let in as a person, the owner included (decision 162): managers see a
// bare row and Manage ticks holders its Who may (target §14). No state, no methods, no input: the tools act on the
// conversation's location, never on the thing. Data only: every facet imports it, and `/v1` promises it
// (`CodingToolsKind`).

import { admin, editor, type IdOf, viewer } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { toolsPlugin } from "./plugin.ts";

/** The coding tools: four agents-only ticks, each giving Durable's tool of its name. */
export const CodingToolsKind = toolsPlugin.thing("coding", {
	version: 1,
	makers: "plugin",
	// Override here: people at Editor make one nearer, agents only at Admin (it changes what agents may do).
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	ticks: {
		read: { label: messages.message("tickRead"), for: "agents", atLeast: viewer },
		write: { label: messages.message("tickWrite"), for: "agents", atLeast: viewer },
		edit: { label: messages.message("tickEdit"), for: "agents", atLeast: viewer },
		bash: { label: messages.message("tickBash"), for: "agents", atLeast: viewer },
	},
	defaultTicks: { agents: ["read", "write", "edit", "bash"] },
});

/** A coding tools thing's id. */
export type CodingToolsId = IdOf<typeof CodingToolsKind>;
