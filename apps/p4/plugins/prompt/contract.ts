// The prompt plugin's kinds: what reaches the agent's prompt besides the harness's own. The instructions kind
// (`p4.prompt.instructions`, target §18): a text people write for the agents of a workspace. Made by people (an agent
// never writes its own instructions). It stacks `all`: every instructions thing from Pi down to a session reaches that
// session's agent, nearest last. Read gives the text: people see it, the agents get it in their prompt; Edit lets
// people change it (`set`). A new link gives Everyone here and the agents Read, guests nothing. The AGENTS.md files
// kind (`p4.prompt.agents-files`): while the agents hold one, `AGENTS.md` files reach their prompt, by its three
// switches; the plugin's one thing is fixed in Pi, and a nearer one replaces it for its subtree. Data only: every facet
// imports it, and `/v1` promises `InstructionsKind`.

import { bool, type IdOf, method, obj, opt, type Static, str } from "@earendil-works/p4/v1";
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

/** An AGENTS.md files thing's switches, each saying whether its files reach the agents' prompt. */
const SWITCHES = {
	/** The global file on the server's machine. */
	serverGlobal: bool(),
	/** The global file on the machine the session works on (its hands), when that is another machine than the server's. */
	machineGlobal: bool(),
	/** The files from `/` down to the working folder. */
	workingFolder: bool(),
};

/** An AGENTS.md files thing's switches, as one value (the store's, a make step's). */
export const AgentsFilesSwitches = obj(SWITCHES);

/** An AGENTS.md files thing's switches. */
export type AgentsFilesSwitches = Static<typeof AgentsFilesSwitches>;

/** Some of an AGENTS.md files thing's switches: those left out stay as they are (or start on, at a make). */
export const SomeSwitches = obj({
	serverGlobal: opt(bool()),
	machineGlobal: opt(bool()),
	workingFolder: opt(bool()),
});

/**
 * AGENTS.md files: while the agents hold one with Read, `AGENTS.md` files reach their prompt, read at each request: the
 * global file on the server's machine, the global file on the session's machine, and those from `/` down to the working
 * folder, each by its switch (all on unless set). Read gives the switches (people see them, the agents get the files);
 * Edit lets people change them (`set`). The plugin's one thing sits fixed in Pi; a nearer one, made by people, replaces
 * it for its subtree (`stacking: "nearest"`).
 */
export const AgentsFilesKind = promptPlugin.thing("agents-files", {
	version: 1,
	makers: "people",
	stacking: "nearest",
	one: { name: "AGENTS.md files", input: {} },
	state: SWITCHES,
	methods: {
		/** Sets the switches given; the others stay. */
		set: method(SomeSwitches),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["serverGlobal", "machineGlobal", "workingFolder"] },
		// An editing tick gives the reading one: nobody changes switches they can't see.
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "set"] },
	},
	defaultTicks: { everyone: ["read"], agents: ["read"] },
	/** The switches to start with: each left out is on. */
	input: SomeSwitches,
});

/** An AGENTS.md files thing's id. */
export type AgentsFilesId = IdOf<typeof AgentsFilesKind>;
export const AgentsFilesId = str<AgentsFilesId>();
