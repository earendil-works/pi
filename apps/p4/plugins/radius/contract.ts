// The Radius plugin's data (target §7, §15): the Pi's one Radius sign-in, the owner's, as the thing seeded in Pi
// (`RadiusAccount`: Manage, an Admin's, shows it, signs in and out, and the owner's machines at Radius with whether each
// is in Pi), what its page shows of it (`AccountState`, `MachineListing`), the Radius machine (`RadiusMachine`, a
// machine running `pi-env agent` enrolled with that Radius, implementing `pi.environments.machine`, made only by this
// plugin's sync), the owner's machines at Radius (`RadiusMachines`: list, enroll, remove), a session's worker's way to a
// Radius machine (`RadiusTargets`, the server's relay: the worker never gets the bearer), and the Radius model provider
// that uses the sign-in (`RadiusModelProvider`, a model provider kind with no sign-in of its own). Every other use of
// Radius on the server reads the sign-in through the base's `RadiusAccess`. Data (and the machines' file namespace)
// only: every facet imports it.

import {
	arr,
	bool,
	EpochMs,
	editor,
	type IdOf,
	lit,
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
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { ModelProviderV1, type ProviderTypeId } from "@earendil-works/p4/v1/providers";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/**
 * What went wrong signing in, refreshing, or with a request to Radius or a connection through it: in plain words with
 * what to do (`message`), and what Radius or pi-env said for the person to expand or copy (`details`, `""`: none).
 */
export const Problem = obj({ message: MessageSchema, details: str() });

/** What went wrong (see `Problem`). */
export type Problem = Static<typeof Problem>;

/** The account as Radius names it: the gateway, its organization and the person signed in (names, ids without). */
const Account = { gateway: str(), organization: str(), user: str() };

/**
 * The Pi's Radius sign-in as its page shows it: signed out (why the last attempt failed, `null`: it didn't), signing
 * in (the device code the owner enters at `uri` before `expiresAt`; `null` for anyone but an owner, who could approve
 * it with their own Radius account), signed in, or signed in but refused by Radius (its refresh was refused or its
 * credential can't be read: sign in again).
 */
export const AccountState = union([
	obj({ status: lit("signedOut"), problem: union([Problem, nul()]) }),
	obj({ status: lit("signingIn"), code: union([str(), nul()]), uri: union([str(), nul()]), expiresAt: EpochMs }),
	obj({ status: lit("signedIn"), ...Account }),
	obj({ status: lit("signInAgain"), ...Account }),
]);

/** The Pi's Radius sign-in as its page shows it (see `AccountState`). */
export type AccountState = Static<typeof AccountState>;

/** A machine's Radius server id (a UUID, as Radius gives it). */
export const RadiusServerId = str({
	pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
});

/** A listed machine's fields (see `ListedMachine`). */
const Listed = {
	server: RadiusServerId,
	name: opt(str()),
	status: oneOf("online", "offline", "unknown"),
	lastSeenAt: str(),
};

/** One of the owner's machines as Radius lists it: its id, its name, whether its agent is connected, when last seen. */
export const ListedMachine = obj(Listed);

/** One of the owner's machines at Radius (see `ListedMachine`). */
export type ListedMachine = Static<typeof ListedMachine>;

/**
 * Where a machine Radius lists is in Pi: `made` (a Radius machine of it is in Pi, wherever it lives now), `deleted` (one
 * was deleted by hand: the sync makes none again until an owner adds it back), `none` (not yet: the sync is off, or
 * hasn't run since Radius listed it).
 */
export const InPi = oneOf("made", "deleted", "none");

/** One of the owner's machines as the Radius thing shows it: Radius's listing, and where it is in Pi (`InPi`). */
export const AccountMachine = obj({ ...Listed, inPi: InPi });

/** One of the owner's machines as the Radius thing shows it (see `AccountMachine`). */
export type AccountMachine = Static<typeof AccountMachine>;

/**
 * The owner's machines as the Radius thing shows them: none (signed out, or not listed yet since the sign-in), Radius's
 * last listing, or why the last listing failed.
 */
export const MachineListing = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("listed"), machines: arr(AccountMachine) }),
	obj({ kind: lit("failed"), problem: Problem }),
]);

/** The owner's machines as the Radius thing shows them (see `MachineListing`). */
export type MachineListing = Static<typeof MachineListing>;

/**
 * Version 1 of the Pi's Radius sign-in: one in Pi, seeded, fixed there. Manage (people, an Admin's) shows it, whether the owner's
 * machines at Radius are added to Pi by themselves (`sync`, on until an owner turns it off), and those machines with
 * where each is in Pi, and whether a Radius model provider is kept in Pi while signed in (`models`, on until an owner
 * turns it off or deletes that provider); only an owner signs in, cancels, signs out, turns either switch on or off and
 * adds a machine (back) to Pi, as the sign-in is the owner's (`account.ts`).
 */
const RadiusAccountV1 = radiusPlugin.thing("account", {
	version: 1,
	seed: { name: "Radius", input: {} },
	input: obj({}),
	state: { account: AccountState, sync: bool(), machines: MachineListing, models: bool() },
	methods: {
		/** Starts a device-code sign-in, ending one under way; the code shows in `account`. */
		signIn: method(obj({})),
		/** Ends the sign-in under way. */
		cancel: method(obj({})),
		/** Signs the Pi out of Radius: its credential is removed, and everything using it stops. */
		signOut: method(obj({})),
		/** Turns adding the owner's machines at Radius to Pi by themselves on or off; on, they sync at once. */
		setSync: method(obj({ on: bool() })),
		/** Adds machine `server`, one Radius lists now, to Pi: one deleted by hand comes back, and syncs from then on. */
		addMachine: method(obj({ server: RadiusServerId })),
		/** Turns keeping a Radius model provider in Pi on or off: on, one is made while signed in; off, it is deleted. */
		setModels: method(obj({ on: bool() })),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: [
				"account",
				"sync",
				"machines",
				"models",
				"signIn",
				"cancel",
				"signOut",
				"setSync",
				"addMachine",
				"setModels",
			],
		},
	},
});

/**
 * The Pi's Radius sign-in (see version 1 above), version 2: also whether Radius's MCP server is kept in Pi while signed
 * in (`tools`, on until an owner turns it off or deletes that server; `setTools`, an owner's), so agents can use
 * Radius's tools. Version 1's holders are refused (a page from before reloads).
 */
export const RadiusAccount = RadiusAccountV1.evolve((e) =>
	e
		.addState("tools", bool())
		/** Turns keeping Radius's MCP server in Pi on or off: on, one is made while signed in; off, it is deleted. */
		.addMethod("setTools", obj({ on: bool() }), nul())
		.changeTick("manage", {
			gives: [
				"account",
				"sync",
				"machines",
				"models",
				"tools",
				"signIn",
				"cancel",
				"signOut",
				"setSync",
				"addMachine",
				"setModels",
				"setTools",
			],
		}),
);

/** The Radius sign-in's id: the one thing of `RadiusAccount` in Pi. */
export type RadiusAccountId = IdOf<typeof RadiusAccount>;

/** The machine a Radius machine is: its Radius server id. */
export const MachineFacts = obj({ server: RadiusServerId });

/**
 * What the sync hands a make over: the machine's Radius server id, the organization Radius listed it in, and its name
 * at Radius then (the thing's first name, what a later rename at Radius is compared with).
 */
export const RadiusMachineInput = obj({ server: RadiusServerId, organization: str(), name: str() });

/** What the sync hands a make over (see `RadiusMachineInput`). */
export type RadiusMachineInput = Static<typeof RadiusMachineInput>;

/**
 * A Radius machine: one of the owner's machines at Radius, made in Pi by this plugin's sync only (no make: it follows
 * Radius's listing). Edit gives the machine (its Radius id) and the last problem connecting to it.
 */
export const RadiusMachine = radiusPlugin.thing("machine", {
	implements: MachineV1,
	version: 1,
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

/**
 * The Radius model provider: Radius's models through the Pi's Radius sign-in, no credential of its own. Made by an
 * owner (its requests bill the owner's organization), by hand or by this plugin's provider sync (`provider-sync.ts`) in
 * the owner's name; the interface's ticks only.
 */
export const RadiusModelProvider = radiusPlugin.thing("model-provider", {
	implements: ModelProviderV1,
	version: 1,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	input: obj({}),
});

/** A Radius model provider's id. */
export type RadiusModelProviderId = IdOf<typeof RadiusModelProvider>;
export const RadiusModelProviderId = str<RadiusModelProviderId>();

/** pi-ai's id of the Radius provider, whose models and request code the Radius model provider uses. */
// pi-ai's provider id, written out here once: the brand is made here.
export const RADIUS_PROVIDER = "radius" as ProviderTypeId;
