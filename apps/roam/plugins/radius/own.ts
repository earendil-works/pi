// The radius plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import {
	bool,
	listOf,
	lit,
	method,
	nul,
	obj,
	Server,
	type Static,
	str,
	ThingId,
	union,
	WorkspaceId,
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import type { ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { DeviceAgent, Listing, RadiusAccount, RadiusMachineId, RadiusMachineRow, RadiusServerId } from "./contract.ts";
import { radiusPlugin } from "./plugin.ts";

/** The file namespace of machine `machine`'s environments (`FileSystem.id`): the same on the server and workers. */
export function filesOf(machine: RadiusMachineId): string {
	return `pi.radius:${machine}`;
}

/**
 * The owner's machines at Radius (servers of kind `env`, each running `pi-env agent`), for a machine's Settings:
 * `machines`, the sync's last listing as the Radius thing lists it (live: each pass of the sync, about once a minute
 * and after an enrollment or a removal; read whole, an unchanged row keeping its object), how that listing stands
 * (`listing`: why it failed, when it did), `remove` one (Radius forgets it and disconnects its agent; the sync then
 * deletes its thing). Owners only. Enrolling one is the Radius thing's (`RadiusAccount.enroll`).
 */
export const RadiusMachines = radiusPlugin.remote("machines", {
	// 2: `machines`, what owners' pages show (they called `list` once before). 3: `machines` a list, its state
	// `listing`; no `list` (the sync lists). 4: no `enroll` (the Radius thing's). 5: a row's `inPi` may be `thisDevice`.
	version: 5,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { listing: Listing, machines: listOf(RadiusMachineRow) },
	methods: {
		remove: method(obj({ server: RadiusServerId }), nul()),
	},
});

/**
 * This device's pi-env agent for This device's Settings: This device's thing (`machine`, `""` while it is made: the
 * part draws only on its Settings), how the agent stands (`device`), and the Radius thing's `setDevice` and
 * `replaceDevice` (`RadiusAccount`). Owners only.
 */
export const RadiusThisDevice = radiusPlugin.remote("this-device", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { machine: ThingId, device: DeviceAgent },
	methods: {
		setDevice: method(obj({ on: bool() }), nul()),
		replaceDevice: method(obj({}), nul()),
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

/** pi-ai's id of the Radius provider: the Pi's sign-in's, and the request code of Radius's models in Pi. */
// pi-ai's provider id, written out here once: the brand is made here.
export const RADIUS_PROVIDER = "radius" as ProviderTypeId;

/**
 * Auth resumes attempts by flow. Home must never adopt an attempt meant for a Radius model provider with its own
 * sign-in.
 */
export const LOGIN_FLOW = flowOf(RadiusAccount);

/** The Settings face, as a view host takes it. */
export const SETTINGS = { kind: "settings" } as const;

/**
 * The caller's own link to Radius: none, or linked (one of their identities is a Radius account at this Pi's gateway)
 * with the address of that account's settings at Radius (`null` where the Pi knows no Radius shell of its gateway).
 */
export const RadiusLink = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("linked"), account: union([str(), nul()]) }),
]);

/** The caller's own link to Radius (see `RadiusLink`). */
export type RadiusLink = Static<typeof RadiusLink>;

/**
 * A person's own link to Radius, for their profile (`link`, live while followed). One object per person, whichever
 * device holds it. A person's only: a worker or the server is refused.
 */
export const MyRadiusLink = radiusPlugin.remote("my-link", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { link: whileFollowed(RadiusLink) },
});
