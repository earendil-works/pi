// The Radius machine (target §7): the radius-machines plugin's kind `pi.radius-machines.machine`, a machine running
// `pi-env agent`, enrolled with the Radius this Pi is signed in to and reached through it, implementing
// `pi.environments.machine`. A make hands over the machine's Radius server id, one of the owner's machines there (owners
// only: the connection uses the owner's Radius sign-in); Edit gives the machine (its id and name at the make) and the
// last connection problem. `RadiusMachines` is the owner's view of their machines at Radius (list, add with an
// enrollment code and the install commands, remove); `RadiusTargets { workspace, machine }` hands a session's worker the
// server's relay to the machine, for an agent with Work there (the worker never gets the Radius bearer). Data (and the
// machines' file namespace) only: every facet imports it.

import {
	arr,
	editor,
	type IdOf,
	MachineV1,
	MessageSchema,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { radiusMachinesPlugin } from "./plugin.ts";

/** A machine's Radius server id (a UUID, as Radius gives it). */
export const RadiusServerId = str({
	pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
});

/**
 * What went wrong with a connection or a request to Radius: in plain words with what to do (`message`), and what
 * Radius or pi-env said for the person to expand or copy (`details`, `""`: none).
 */
export const Problem = obj({ message: MessageSchema, details: str() });

/** What went wrong (see `Problem`). */
export type Problem = Static<typeof Problem>;

/** The machine a thing is: its Radius server id and its name at Radius when it was made. */
export const MachineFacts = obj({ server: RadiusServerId, name: str() });

/** What a make hands over: the Radius server id of one of the owner's machines. */
export const RadiusMachineInput = obj({ server: RadiusServerId });

/** What a make hands over (see `RadiusMachineInput`). */
export type RadiusMachineInput = Static<typeof RadiusMachineInput>;

/** A Radius machine: Edit gives the machine (id and name) and the last problem connecting to it. */
export const RadiusMachine = radiusMachinesPlugin.thing("machine", {
	implements: MachineV1,
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: { machine: MachineFacts, problem: union([Problem, nul()]) },
	ticks: {
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["machine", "problem"], atLeast: editor },
	},
	input: RadiusMachineInput,
});

/** A Radius machine's id. */
export type RadiusMachineId = IdOf<typeof RadiusMachine>;
export const RadiusMachineId = str<RadiusMachineId>();

/** The file namespace of machine `machine`'s environments (`FileSystem.id`): the same on the server and workers. */
export function filesOf(machine: RadiusMachineId): string {
	return `pi.radius-machines:${machine}`;
}

/** One of the owner's machines as Radius lists it: its id, its name, whether its agent is connected, when last seen. */
export const ListedMachine = obj({
	server: RadiusServerId,
	name: opt(str()),
	status: oneOf("online", "offline", "unknown"),
	lastSeenAt: str(),
});

/** One of the owner's machines at Radius (see `ListedMachine`). */
export type ListedMachine = Static<typeof ListedMachine>;

/** An enrollment code, valid once until `expiresAt`, with the commands that install the agent with it. */
export const Enrollment = obj({
	code: str(),
	expiresAt: str(),
	install: obj({ sh: str(), ps1: str() }),
});

/** An enrollment code (see `Enrollment`). */
export type Enrollment = Static<typeof Enrollment>;

/**
 * The owner's machines at Radius (servers of kind `env`, each running `pi-env agent`): `list` them, `enroll` one (a new
 * code with the install commands, the name a hint the agent may override), `remove` one (Radius forgets it and
 * disconnects its agent; the things made of it stay, unavailable). Owners only.
 */
export const RadiusMachines = radiusMachinesPlugin.remote("machines", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		list: method(undefined, arr(ListedMachine)),
		enroll: method(obj({ name: opt(str({ min: 1, max: 100 })) }), Enrollment),
		remove: method(obj({ server: RadiusServerId }), nul()),
	},
});

/** Where a worker reaches a machine: the server's relay socket and the machine's ticket on it. */
export const RadiusTarget = obj({ socket: str(), ticket: str() });

/** Where a worker reaches a machine (see `RadiusTarget`). */
export type RadiusTarget = Static<typeof RadiusTarget>;

/**
 * A session's worker's way to its Radius machines: for the session's agent with Work on `machine` in `workspace` (the
 * machine rule), `target` answers the server's relay, which opens each of the worker's connections through Radius.
 */
export const RadiusTargets = radiusMachinesPlugin.remote("targets", {
	version: 1,
	params: { workspace: WorkspaceId, machine: RadiusMachineId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { target: method(undefined, RadiusTarget) },
});
