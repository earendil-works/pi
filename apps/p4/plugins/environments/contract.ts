// The machines (target §7, §14): the machine interface (`MachineV1`) and This device, the machine p4 runs on.
// Use (people) and Work (agents) give no member. A new link starts with Use for everyone there and Work for the agents;
// a share's guests get nothing.
// Data only (`@earendil-works/p4/v1/environments`): every facet imports it.

import {
	bool,
	type IdOf,
	listOf,
	obj,
	oneOf,
	participant,
	Server,
	str,
	viewer,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { environmentsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** Whether a machine can be used now. */
export const MachineStatus = oneOf("ready", "unavailable");

/**
 * What every machine is: its status (plain: everyone let in sees it), and the people's and the agents' ticks on it.
 * People's Read (Viewer) gives no member: it lets people in, so a settings section shows a machine that applies to them
 * without their using it.
 */
export const MachineV1 = environmentsPlugin.interface("machine", {
	version: 1,
	// Plain: everyone let in sees it.
	state: { status: MachineStatus },
	ticks: {
		// People see the machine (its plain status): Viewer.
		read: { label: messages.message("tickRead"), for: "people", atLeast: viewer },
		// May start sessions and work here; gives Read.
		// Participant: a thing from above is at most Participant through a place below it, so a project's Editor
		// without a role at Pi still starts sessions on Pi's This device.
		use: { label: messages.message("tickUse"), for: "people", gives: ["read"], atLeast: participant },
		// The agents run commands here (gives no member).
		work: { label: messages.message("tickWork"), for: "agents", atLeast: viewer },
	},
});

/**
 * A machine's fetch: a standard `fetch` whose requests leave from the machine, so they reach what only the machine
 * reaches (a server on its `localhost`, one inside a network it is on). This device's is the plain fetch; a machine
 * reached through pi-env sends them through `pi-env http` there. Generic: it knows HTTP, nothing on top of it.
 */
export type MachineFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** The plain fetch as a `MachineFetch` (This device's, the server's own), called without a receiver. */
export const plainFetch: MachineFetch = (input, init) => fetch(input, init);

/**
 * A program to start with plain pipes (one speaking a protocol on stdin and stdout, an MCP server): its program and
 * arguments, run directly without a shell (a batch file such as `npx.cmd` through `cmd.exe` where pi-env's daemon starts
 * it on Windows), variables added to the machine's environment variables (`env`), and where its output goes, raw bytes
 * in order. pi-env's `openProcess` options without the folder, so a kind passes them on as they are.
 */
export type MachineProcessOptions = {
	readonly argv: readonly string[];
	readonly env?: Readonly<Record<string, string>>;
	readonly onStdout: (bytes: Uint8Array) => void;
	readonly onStderr?: (bytes: Uint8Array) => void;
};

/**
 * A program running on a machine (pi-mcp's `McpPipe`, pi-env's `RemoteProcess`). When it exits, whatever it started
 * in its process group is killed with it, so a wrapper such as `npx` that exits leaves nothing running.
 */
export type MachineProcess = {
	/** Writes to its stdin, in order; dropped once stdin is closed or the program ended. */
	write(data: Uint8Array | string): void;
	/** Closes its stdin after what was written before. */
	closeStdin(): void;
	/** Kills it and its process group. */
	close(): void;
	/** Its exit code; rejects when it was lost (its machine's connection closed) and after `close()`. */
	readonly exited: Promise<number>;
};

/** A machine's id: a thing of any kind implementing `pi.environments.machine`. */
export type MachineId = IdOf<typeof MachineV1>;

/** A machine's id at the wire: what params and arguments naming a machine take. */
export const MachineId = str<MachineId>({ min: 1, max: 200 });

/** This device: the machine Pi Roam runs on, one per Pi, made by this plugin in Pi (made again if deleted). */
export const ThisDevice = environmentsPlugin.thing("this-device", {
	implements: MachineV1,
	version: 1,
	seed: { name: "This device", input: {} },
	input: obj({}),
	// None of its own: the interface's Use and Work.
	ticks: {},
});

/**
 * A machine as the picker shows it: its id (`machine`) and name, the name folded (`sortName`, `foldName`: the list's
 * order), whether the machine rule lets the caller use it there (`usable`), whether the agents may work there
 * (`agentsWork`: a new session's own agents' answer there, their rung giving Work), and its status as the keeper last
 * saw it (`unavailable`: offline, after a failed connect).
 */
export const MachineRow = obj({
	machine: MachineId,
	name: str(),
	sortName: str(),
	usable: bool(),
	agentsWork: bool(),
	status: MachineStatus,
});

/**
 * The machines a caller is let in on in `workspace`, of every kind implementing `pi.environments.machine`: a whole
 * list, live, by folded name, then id (a machine's status or name changing tells its row alone). For a person or an
 * agent present in `workspace`.
 */
export const Machines = environmentsPlugin.remote("machines", {
	// 2: a row's `status`. 3: a row's `machine` checked as `MachineId` (1 to 200 characters). 4: `machines` a list by
	// name, a row's `sortName`.
	version: 4,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	// A present caller's admission carries no data.
	admission: obj({}),
	state: { machines: listOf(MachineRow) },
});
