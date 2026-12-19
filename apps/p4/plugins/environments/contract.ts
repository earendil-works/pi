// The machines (target §7, §14): the machine interface (`MachineV1`; `MachineV2` adds the shell for commands) and This device, the machine p4 runs on.
// Use (people) and Work (agents) give no member. A new link starts with Use for everyone there and Work for the agents;
// a share's guests get nothing.
// Data only (`@earendil-works/p4/v1/environments`): every facet imports it.

import {
	arr,
	bool,
	evolveInterface,
	type IdOf,
	KindName,
	listOf,
	lit,
	MessageSchema,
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
	whileFollowed,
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

/** A machine's id: a thing of any kind implementing `pi.environments.machine`. */
export type MachineId = IdOf<typeof MachineV1>;

/** A machine's id at the wire: what params and arguments naming a machine take. */
export const MachineId = str<MachineId>({ min: 1, max: 200 });

/** This device, version 1: kept as the base of its history. */
const ThisDeviceV1 = environmentsPlugin.thing("this-device", {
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

/** A terminal profile's id, as its machine's daemon makes it: what `exec` and `pty` name a profile by. */
export const TerminalProfileId = str({ min: 1, max: 4096 });

/**
 * A shell or shell-like program of a machine, which terminals open and commands run in (pi-env's `TerminalProfile`, as
 * its daemon lists it): `id` names it (the program's path, or `wsl:<distribution>`: stable across lists), `name` is for
 * menus and unique on the machine, `language` what a command is written in (`bash`, `zsh`, `pwsh`, `powershell` for
 * Windows PowerShell 5.1, `cmd`, ...). Which program it is and how it starts are the daemon's alone: Pi Roam names a profile
 * by its id.
 */
export const TerminalProfile = obj({
	id: TerminalProfileId,
	name: str({ max: 200 }),
	language: str({ min: 1, max: 100 }),
});

/** A terminal profile (see `TerminalProfile`). */
export type TerminalProfile = Static<typeof TerminalProfile>;

/**
 * A machine's terminal profiles as its daemon knows them, the ids of its shell for commands (`execution`: what a
 * command runs in without a choice) and of the shell a terminal opens (`interactive`), and whether the lookup is
 * complete (the daemon lists what file checks find at once, what programs it starts find later; the defaults never
 * change).
 */
export const TerminalProfiles = obj({
	profiles: arr(TerminalProfile, { max: 500 }),
	execution: TerminalProfileId,
	interactive: TerminalProfileId,
	complete: bool(),
});

/** A machine's terminal profiles (see `TerminalProfiles`). */
export type TerminalProfiles = Static<typeof TerminalProfiles>;

/**
 * A machine's terminal profiles as followed: found, or why not (the environments plugin's words where it has them,
 * `message`, and the server's or the machine's own, `details`). A followed read answers its failure as a value, so a
 * holder shows it (and its refresh), never a load that doesn't end.
 */
export const ProfilesRead = union([
	obj({ kind: lit("found"), profiles: TerminalProfiles }),
	obj({ kind: lit("failed"), message: opt(MessageSchema), details: str() }),
]);

/** A machine's terminal profiles as followed (see `ProfilesRead`). */
export type ProfilesRead = Static<typeof ProfilesRead>;

/**
 * The machine interface, version 2: `shell`, the shell its commands run in: the machine's daemon's default, saved the
 * first time its list of shells is read, or the one a person chose in its Settings since (`null` only before that read).
 * Plain: everyone let in reads it, the agents too, whose worker holds the machine and runs their commands there in it.
 * Version 1's holders keep working without it.
 */
export const MachineV2 = evolveInterface(MachineV1, (e) => e.addState("shell", union([TerminalProfile, nul()])), {});

/**
 * What one of a machine's shells is for: the agents' commands (its shell for commands), or the terminals that open with
 * no shell named (its shell for terminals: New, the agents' `terminal__open`).
 */
export const ShellUse = union([lit("commands"), lit("terminals")]);

/** What one of a machine's shells is for (see `ShellUse`). */
export type ShellUse = Static<typeof ShellUse>;

/** A machine's shells, each `null` before its list was first read. */
const ChosenShells = obj({
	commands: union([TerminalProfile, nul()]),
	terminals: union([TerminalProfile, nul()]),
});

/**
 * One machine's shells as reached from `workspace`, for a person with Use there (its Settings, the Terminals pane) and
 * the agents with Work (their terminals and commands): the machine rule, live; admitted with the machine's kind.
 * `listed` is the machine's list (one source for every workspace: a refresh reaches them all), told again when the
 * lookup completes; `refresh` has the daemon look again; `chosen` the machine's shell for commands and its shell for
 * terminals: its daemon's defaults (`execution`, `interactive`), saved by the first read of its list, or what people
 * chose since (each `null` before that read); `execution` and `terminal` answer one of them, reading the list first
 * while none is saved (`null` where the machine can't list its shells); `choose`, for people, sets one of them by its
 * id. The agents' worker reads the shell for commands from the machine itself (`MachineV2`'s `shell`), asking
 * `execution` only while none is saved.
 */
export const MachineProfiles = environmentsPlugin.remote("machine-profiles", {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId },
	hostAddress: () => Server(),
	admission: obj({ kind: KindName }),
	state: { chosen: ChosenShells, listed: whileFollowed(ProfilesRead) },
	methods: {
		refresh: method(obj({})),
		execution: method(obj({}), union([TerminalProfile, nul()])),
		terminal: method(obj({}), union([TerminalProfile, nul()])),
		choose: method(obj({ use: ShellUse, profile: TerminalProfileId })),
	},
});

/**
 * This device: the machine Pi Roam runs on, one per Pi, made by this plugin in Pi (made again if deleted). Version 2
 * implements the machine interface's version 2 (`shell`).
 */
export const ThisDevice = ThisDeviceV1.evolve((e) => e, { implements: MachineV2 });
