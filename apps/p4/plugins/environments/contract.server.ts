// The machine rule (target §14), for server code of any plugin through `/v1/server`: the one place that says who may
// use a machine. A person needs Use on it, an agent Work, the server (trusted code) always may. The caller's answer on
// the machine comes from the things layer (`givesTo`, `Things.answerOf`), which lists every tick the given ones give
// (things-decisions 193), so a person let in only by a kind's own tick (an SSH host's Edit) sees the machine but may
// not use it (`machineAnswer` reads that answer as the rule does: none for a thing that is no machine). A session's
// start location and `requires`, a move, the machine picker (`Machines`) and later Files and Terminals ask it. And a
// machine's host on the server (target §7, §19): the interface's owner keeps a registry keyed by kind (`MachineHosts`,
// `@earendil-works/p4-environments.hosts`, served in `hosts.ts`): each machine kind's server facet contributes its
// connector. `reachMachine` finds a machine's host as the server reaches it in a workspace: its kind from the server's
// answer there, then that kind's connector. A connection never enters the machine interface: a remote reference carries
// data, not handles. Built for the backup's folder target; Files and Terminals add their parts (names, staged uploads,
// terminals) with ERNDL-1262.

import {
	type Caller,
	type Context,
	forbidden,
	idOf,
	type KindName,
	type Reference,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { ExecutionEnv } from "@earendil-works/p4/v1/server";
import type { Things } from "../things/contract.server.ts";
import { callerKeyOf } from "../things/contract.ts";
import { type MachineId, MachineV1 } from "./contract.ts";
import { messages } from "./messages.ts";
import { environmentsPlugin } from "./plugin.ts";

/** A caller's answer on a machine in a workspace, as the things layer gives it: absent when it gets nothing there. */
export type MachineAnswer = { readonly ticks: readonly string[] } | undefined;

/**
 * `caller`'s answer on `machine` in `workspace` as the machine rule reads it (`Things.answerOf`): none when it gets
 * nothing there or the thing is no machine.
 */
export async function machineAnswer(
	things: Reference<typeof Things>,
	workspace: WorkspaceId,
	machine: ThingId,
	caller: Caller,
	context: Context,
): Promise<MachineAnswer> {
	const answer = await things.answerOf({ workspace, thing: machine, callerKey: callerKeyOf(caller) }, context);
	return answer !== null && answer.implements === MachineV1.name ? answer : undefined;
}

/**
 * The tick the machine rule asks of `caller`: Use of a person, Work of an agent; none of the server (it always may).
 */
export function machineTick(caller: Caller): "use" | "work" | undefined {
	switch (caller.kind) {
		case "person":
			return "use";
		case "agent":
			return "work";
		case "server":
			return undefined;
	}
}

/** Whether `caller` may use a machine, given its answer on it in a workspace: the server always; else `machineTick`. */
export function machineAvailable(caller: Caller, answer: MachineAnswer): boolean {
	const tick = machineTick(caller);
	return tick === undefined || answer?.ticks.includes(tick) === true;
}

/**
 * Refuses `caller` machine `machine` unless `machineAvailable`, with the message the person or agent reads: not
 * available here (no answer), no Use (a person let in otherwise), no Work (an agent let in otherwise).
 */
export function checkMachine(machine: ThingId, caller: Caller, answer: MachineAnswer): void {
	if (machineAvailable(caller, answer)) return;
	const key = answer === undefined ? "notHere" : caller.kind === "agent" ? "noWork" : "noUse";
	throw forbidden(`environments: machine ${machine} is not available to the caller here (${key})`, {
		message: messages.message(key),
	});
}

/** A machine's host: its files and commands, and the folders it never shows (Pi's own data). */
export type MachineHost = {
	readonly env: ExecutionEnv;
	/** Full paths, resolved: a path at or below one of them is the machine's own, never another plugin's to use. */
	readonly hidden: readonly string[];
};

/** A machine kind's connector: its kind, and how to reach the host of one machine thing of it. */
export type MachineConnector = {
	readonly kind: KindName;
	/** The host of machine `machine`; rejects when it can't be reached now. */
	connect(machine: MachineId, context: Context): Promise<MachineHost>;
};

/** The machine kinds' connectors, by kind: each machine kind's server facet contributes its own. */
export const MachineHosts = environmentsPlugin.registry<MachineConnector, ReadonlyMap<KindName, MachineConnector>>(
	"hosts",
	{ version: 1 },
);

/**
 * The host of machine `machine` as the server reaches it in `workspace`: none when it isn't there, is no machine, or
 * its kind has no connector; a connector's rejection (not reachable now) passes on.
 */
export async function reachMachine(
	things: Reference<typeof Things>,
	hosts: ReadonlyMap<KindName, MachineConnector>,
	workspace: WorkspaceId,
	machine: ThingId,
	context: Context,
): Promise<MachineHost | undefined> {
	const answer = await things.answerOf(
		{ workspace, thing: machine, callerKey: callerKeyOf({ kind: "server" }) },
		context,
	);
	if (answer === null) return undefined;
	const id = idOf(MachineV1, { thing: machine, kind: answer.kind, implements: answer.implements });
	return id === undefined ? undefined : hosts.get(answer.kind)?.connect(id, context);
}
