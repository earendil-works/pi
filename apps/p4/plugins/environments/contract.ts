// The machines (target §7, §14): the interface `pi.environments.machine` (`MachineV1`), which every machine kind
// implements, and this plugin's own kind, This device (`pi.environments.this-device`), the machine p4 runs on. A
// machine has a plain `status`; people use it with Use (start sessions there, later reach its files and terminals), the
// agents run commands there with Work, neither giving a member. A new link starts with Use for everyone there and Work
// for the agents; a share's guests get nothing (things-decisions 126). This device has no data and no tick of its own:
// the things layer makes its one thing in Pi. `Machines { workspace }` is the machine picker's projection: the machines
// a caller is let in on there, a whole list by name, each with whether the machine rule lets them use it and whether
// the agents may work there. Data only (`@earendil-works/p4/v1/environments`): every facet imports it.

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

/** A machine's id: a thing of any kind implementing `pi.environments.machine`. */
export type MachineId = IdOf<typeof MachineV1>;

/** A machine's id at the wire: what params and arguments naming a machine take. */
export const MachineId = str<MachineId>({ min: 1, max: 200 });

/** This device: the machine p4 runs on, one per Pi, made by this plugin in Pi (made again if deleted). */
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
