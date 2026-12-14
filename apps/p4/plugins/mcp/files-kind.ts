// The MCP files kind (`pi.mcp.files`, "mcp.json" to people: its title and its seeded thing's name): while the agents
// hold one with Read, the stdio servers of `mcp.json` files run where the agents work, on the machine and in the folder
// of each conversation of the session (the worker's `file-servers.ts`), their tools in code mode beside those of the
// MCP server things. Two switches choose the files: the machine's own file (`machineFile`, `~/.pi/p4/mcp.json` on the
// session's machine, on unless set) and the project's (`projectFile`, `.pi/mcp.json` in the working folder, off unless
// set: a folder's file starts programs as soon as a session works there, so it is turned on per place, with Override
// here on a project). Read (people and agents, Viewer) gives the switches; Edit changes them (`set`), a person's at
// Editor, the agents' only at Admin (it changes what programs start). The plugin seeds one in Pi; a nearer one, made as
// Edit says, replaces it for its subtree (`override`). Data only: every facet imports it.

import { admin, bool, editor, type IdOf, method, obj, opt, type Static, str, viewer } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { mcpPlugin } from "./plugin.ts";

/** An MCP files thing's switches, each saying whether its file's servers run. */
const SWITCHES = {
	/** The machine's own file, `~/.pi/p4/mcp.json` on the session's machine. */
	machineFile: bool(),
	/** The project's file, `.pi/mcp.json` in the working folder. */
	projectFile: bool(),
};

/** An MCP files thing's switches, as one value (the store's, a make step's). */
export const McpFilesSwitches = obj(SWITCHES);

/** An MCP files thing's switches. */
export type McpFilesSwitches = Static<typeof McpFilesSwitches>;

/** Some of an MCP files thing's switches: those left out stay as they are (or start as `FIRST_SWITCHES`, at a make). */
export const SomeFilesSwitches = obj({ machineFile: opt(bool()), projectFile: opt(bool()) });

/** The switches a thing starts with: the machine's file on, the project's off. */
export const FIRST_SWITCHES: McpFilesSwitches = { machineFile: true, projectFile: false };

/** MCP files: see the file's head. */
export const McpFilesKind = mcpPlugin.thing("files", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: SWITCHES,
	methods: {
		/** Sets the switches given; the others stay. */
		set: method(SomeFilesSwitches),
	},
	ticks: {
		read: { label: messages.message("filesTickRead"), gives: ["machineFile", "projectFile"], atLeast: viewer },
		// An editing tick gives the reading one: nobody changes switches they can't see.
		edit: {
			label: messages.message("filesTickEdit"),
			gives: ["read", "set"],
			atLeast: { people: editor, agents: admin },
		},
	},
	/** The switches to start with: each left out as `FIRST_SWITCHES` has it. */
	input: SomeFilesSwitches,
	seed: { name: "mcp.json", input: {} },
});

/** An MCP files thing's id. */
export type McpFilesId = IdOf<typeof McpFilesKind>;
export const McpFilesId = str<McpFilesId>();
