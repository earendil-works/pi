// The machines (target §7, §14): the interface `p4.environments.machine` (`MachineV1`), which every
// machine kind implements, and this plugin's own kind, This device (`p4.environments.this-device`), the
// machine p4 runs on. A machine has a plain `status`; people use it with Use (start sessions there, later reach its
// files and terminals), the agents run commands there with Work, neither giving a member. A new link starts with Use
// for everyone there and Work for the agents; a share's guests get nothing (things-decisions 126). This device has no
// data and no tick of its own: the things layer makes its one thing in Pi. `Machines { workspace }` is the machine
// picker's projection: the machines a caller is let in on there, whole, each with whether the machine rule lets them
// use it and whether the agents may work there. `Folders { workspace, machine }` lists a machine's folders for a
// caller the machine rule lets use it there (the folder picker's). Data only: every facet imports it, and `/v1`
// promises it.

import {
	arr,
	bool,
	FolderPath,
	type IdOf,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	Server,
	type Static,
	str,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { environmentsPlugin } from "./plugin.ts";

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

/** A machine's id: a thing of any kind implementing `p4.environments.machine`. */
export type MachineId = IdOf<typeof MachineV1>;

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
 * A machine as the picker shows it: its id (`machine`) and name, whether the machine rule lets the caller use it there
 * (`usable`), whether the agents may work there (`agentsWork`: a new session's own agents' answer there, their rung
 * giving Work), and its status as the keeper last saw it (`unavailable`: offline, after a failed connect).
 */
export const MachineRow = obj({
	machine: str<MachineId>(),
	name: str(),
	usable: bool(),
	agentsWork: bool(),
	status: MachineStatus,
});

/**
 * The machines a caller is let in on in `workspace`, of every kind implementing
 * `p4.environments.machine`, whole and live, in id order (`useMachines` sorts them by name). For a
 * person or an agent present in `workspace`.
 */
export const Machines = environmentsPlugin.remote("machines", {
	// 2: a row's `status`.
	version: 2,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	// A present caller's admission carries no data.
	admission: obj({}),
	state: { machines: arr(MachineRow) },
});

/** The most folders one page of a listing carries: a sheet's screenful or two; More asks the next page. */
export const FOLDERS_PAGE = 200;

/**
 * What `Folders.list` asks: a path (full, `~` or `~/…` from the machine's home, or relative to the home), and the name
 * the page goes on after (the previous page's `next`).
 */
export const FolderQuery = obj({ path: str({ min: 1, max: 4096 }), after: opt(str({ min: 1, max: 4096 })) });

/**
 * A page of a machine's folders: listed (the folder's full canonical path, its parent's (`null` at `/`), the machine's
 * home, the names of the folders in it in their folded names' order, at most `FOLDERS_PAGE`, and `next`, the name the
 * next page goes on after, `null` at the end), or why not: the path names nothing (`missing`), no folder
 * (`notFolder`), one the machine's account may not read (`denied`), or one inside the folders the machine never shows
 * (`hidden`, Pi's own data).
 */
export const FolderPage = union([
	obj({
		kind: lit("listed"),
		path: FolderPath,
		parent: union([FolderPath, nul()]),
		home: FolderPath,
		folders: arr(str()),
		next: union([str(), nul()]),
	}),
	obj({ kind: lit("failed"), path: str(), reason: oneOf("missing", "notFolder", "denied", "hidden") }),
]);

/** A page of a machine's folders (see `FolderPage`). */
export type FolderPage = Static<typeof FolderPage>;

/**
 * Machine `machine`'s folders as a caller in `workspace` may browse them: held while the machine rule lets the caller
 * use it there (a person's Use, an agent's Work), live; holding it reaches the machine (so the first listing doesn't
 * wait for its connection) and tells its home once reached (`home`); `list` answers one page, read now, nothing kept
 * between pages.
 */
export const Folders = environmentsPlugin.remote("folders", {
	version: 1,
	params: { workspace: WorkspaceId, machine: str<MachineId>({ min: 1, max: 200 }) },
	hostAddress: () => Server(),
	admission: obj({}),
	// The machine's home once reached (`null` until then, or when it can't be).
	state: { home: union([FolderPath, nul()]) },
	methods: { list: method(FolderQuery, FolderPage) },
});
