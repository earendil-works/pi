// The MCP files kind (`pi.mcp.files`): while the agents hold one, the `mcp.json` files' servers run where they work.
// The project's file is off unless set: a folder's file starts programs as soon as a session works there, so it is
// turned on per place. The agents change the switches only at Admin: it changes what programs start. The servers its
// files name by URL sign in to the thing in effect, in its Secrets by the server's key: Pi's seeded one serves every
// project and, for a public address, every machine a session reaches it from (a loopback address's is the machine's
// own); a nearer one has its own; only people sign in. Data only: every facet imports it.

import {
	admin,
	bool,
	editor,
	type IdOf,
	map,
	method,
	nul,
	obj,
	opt,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { MANAGED, ManageOff } from "@earendil-works/pi-roam/v1/harness";
import { McpAlias, McpServerKey, McpUrl } from "./contract.ts";
import { messages } from "./messages.ts";
import { mcpPlugin } from "./plugin.ts";

/** An MCP files thing's switches, each saying whether its file's servers run (also what Pi's takes from the files). */
export const SWITCHES = {
	/** The machine's own file, `~/.config/pi/mcp.json` on the session's machine. */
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

/**
 * MCP files (see the file's head). Read gives the switches and the sign-ins kept for the servers its files name by URL
 * (`signIns`: each server's key, `serverKey`, to a revision that changes when its sign-in is replaced; keys are no
 * secret); Edit sets the switches (`set`), signs a person in to one (`startSignIn` starts the caller's, its attempt
 * their page follows, for the server named `alias` at `url` as reached from `machine`, which the caller must be allowed
 * to use there; `signIn` keeps their finished one) and drops one (`signOut`). Only people sign in.
 */
const McpFilesKindV1 = mcpPlugin.thing("files", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	placeAtLeast: { people: editor, agents: admin },
	override: true,
	state: { ...SWITCHES, signIns: map(str()) },
	methods: {
		/** Sets the switches given; the others stay. */
		set: method(SomeFilesSwitches),
		startSignIn: method(
			obj({ method: str({ min: 1, max: 100 }), alias: McpAlias, url: McpUrl, machine: MachineId }),
			AttemptId,
		),
		signIn: method(obj({ attempt: AttemptId }), nul()),
		signOut: method(obj({ key: McpServerKey }), nul()),
	},
	ticks: {
		read: {
			label: messages.message("filesTickRead"),
			gives: ["machineFile", "projectFile", "signIns"],
			atLeast: viewer,
		},
		// An editing tick gives the reading one: nobody changes switches they can't see.
		edit: {
			label: messages.message("filesTickEdit"),
			gives: ["read", "set", "startSignIn", "signIn", "signOut"],
			atLeast: { people: editor, agents: admin },
		},
	},
	/** The switches to start with: each left out as `FIRST_SWITCHES` has it. */
	input: SomeFilesSwitches,
	seed: { name: "mcp.json", input: {} },
});

/** MCP files (`McpFilesKindV1`), version 2: with the switch whether agents in its place can change it (`MANAGED`). */
export const McpFilesKind = McpFilesKindV1.evolve(
	(e) =>
		e
			.addMembers(MANAGED)
			.changeTick("read", { gives: ["machineFile", "projectFile", "signIns", "disabled"] })
			.changeTick("edit", { gives: ["read", "set", "startSignIn", "signIn", "signOut", "switchTool"] }),
	{ input: obj({ machineFile: opt(bool()), projectFile: opt(bool()), disabled: opt(ManageOff) }) },
);

/** An MCP files thing's id. */
export type McpFilesId = IdOf<typeof McpFilesKind>;
export const McpFilesId = str<McpFilesId>();
