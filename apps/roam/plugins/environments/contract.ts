// The machines (target §7, §14): the machine interface (`MachineV1`) and This device, the machine Pi Roam runs on.
// Read and Use (people) and Work (agents) give no member: other plugins read them (`machineAccess`) to decide what a
// caller does on the machine there.
// Data only (`@earendil-works/pi-roam/v1/environments`): every facet imports it.

import {
	bool,
	editor,
	type IdOf,
	listOf,
	obj,
	oneOf,
	Server,
	type Static,
	str,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { environmentsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** Whether a machine can be used now. */
export const MachineStatus = oneOf("ready", "unavailable");

/**
 * What every machine is: its status (plain: everyone let in sees it), and the people's and the agents' ticks on it.
 * No tick gives a member: Read (Viewer) lets people in, so they see the machine and other plugins let them watch what
 * happens there (its terminals, the place's folders in Files); Use (Editor, read at the place the machine is opened
 * through: target §11) is hands-on (terminals, every file, uploads, starting sessions there); Work lets a session's
 * agents run commands there.
 */
export const MachineV1 = environmentsPlugin.interface("machine", {
	version: 1,
	// Plain: everyone let in sees it.
	state: { status: MachineStatus },
	ticks: {
		// People see the machine (its plain status) and watch it: Viewer.
		read: { label: messages.message("tickRead"), for: "people", atLeast: viewer },
		// Hands-on: start sessions and work here; gives Read. Editor, read at the place the machine is opened through
		// (`here`): a thing from above is at most Participant through a place below it, so without `here` a project's
		// Editor without a role at Pi could not use Pi's This device, and a session's Participant would use it as its
		// Editor does.
		use: { label: messages.message("tickUse"), for: "people", gives: ["read"], atLeast: editor, here: true },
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
 * What a caller may do on a machine at a place (`machineAccess` in `/v1/server/environments`): `use` (hands-on: its
 * terminals, every file, uploads; an agent's Work), `read` (a person who sees it: watching its terminals, the place's
 * folders in Files), or `none`.
 */
export const MachineAccess = oneOf("use", "read", "none");

/** What a caller may do on a machine at a place (see `MachineAccess`). */
export type MachineAccess = Static<typeof MachineAccess>;

/**
 * A machine as the picker shows it: its id (`machine`) and name, the name folded (`sortName`, `foldName`: the list's
 * order), what the caller may do there (`access`: `use` where the machine rule lets them use it), whether the agents
 * may work there
 * (`agentsWork`: a new session's own agents' answer there, their rung giving Work), and its status as the keeper last
 * saw it (`unavailable`: offline, after a failed connect).
 */
export const MachineRow = obj({
	machine: MachineId,
	name: str(),
	sortName: str(),
	access: MachineAccess,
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
	// name, a row's `sortName`. 5: a row's `access` in place of `usable` (its `use`).
	version: 5,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	// A present caller's admission carries no data.
	admission: obj({}),
	state: { machines: listOf(MachineRow) },
});
