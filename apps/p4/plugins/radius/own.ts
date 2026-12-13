// The radius plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import {
	arr,
	method,
	nul,
	obj,
	opt,
	Server,
	type Static,
	str,
	type WithTicks,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { builtInKindOf, type ProviderTypeId } from "@earendil-works/p4/v1/providers";
import { ListedMachine, type RadiusAccount, RadiusMachineId, RadiusServerId } from "./contract.ts";
import { radiusPlugin } from "./plugin.ts";

/** The file namespace of machine `machine`'s environments (`FileSystem.id`): the same on the server and workers. */
export function filesOf(machine: RadiusMachineId): string {
	return `pi.radius:${machine}`;
}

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
 * code with the install commands, the name a hint the agent may override; the sync then looks at once), `remove` one
 * (Radius forgets it and disconnects its agent; the sync then deletes its thing). Owners only.
 */
export const RadiusMachines = radiusPlugin.remote("machines", {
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
export const RadiusTargets = radiusPlugin.remote("targets", {
	version: 1,
	params: { workspace: WorkspaceId, machine: RadiusMachineId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { target: method(undefined, RadiusTarget) },
});

/** pi-ai's id of the Radius provider: a Radius account's, whose sign-in the commands run. */
// pi-ai's provider id, written out here once: the brand is made here.
export const RADIUS_PROVIDER = "radius" as ProviderTypeId;

/**
 * A Radius account: the providers plugin's model provider kind of pi-ai's Radius provider (`pi.providers.radius`),
 * which the Pi's sign-in to Radius points at.
 */
// Radius is one of pi-ai's built-in providers (the providers plugin pins its list to pi-ai's).
export const RadiusLogin = builtInKindOf(RADIUS_PROVIDER)!;

/** A Radius account's sign-in flow (named as its kind). */
export const LOGIN_FLOW = flowOf(RadiusLogin);

/** The Radius thing as Manage gives it (its Settings parts' and Home's card's). */
export type Managed = WithTicks<typeof RadiusAccount.contract, ["manage"]>;

/** The Settings face, as a view host takes it. */
export const SETTINGS = { kind: "settings" } as const;
