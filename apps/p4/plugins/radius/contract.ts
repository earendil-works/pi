// The Radius plugin's contract (`@earendil-works/p4/v1/radius`, target §7, §15): the Pi's one Radius sign-in, the
// owner's (`RadiusAccount`), the Radius machine (`RadiusMachine`) and Radius's models in Pi (`RadiusModels`).
// Manage, an Admin's, shows the sign-in; only an owner signs it in or out, turns its switches, enrolls a machine and
// adds This device to Radius (`DeviceAgent`: its pi-env agent).
// Radius machines are made only by this plugin's sync, `RadiusModels` only by this plugin. A session's worker reaches
// a Radius machine through the server's relay and never gets the bearer; that way and a machine's listing are the
// plugin's own (`own.ts`).

import {
	arr,
	bool,
	EpochMs,
	editor,
	type IdOf,
	listOf,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Problem,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { AttemptId } from "@earendil-works/p4/v1/auth";
import { MachineV1, MachineV2 } from "@earendil-works/p4/v1/environments";
import {
	ModelProviderV1,
	ModelProviderV2,
	ModelProviderV3,
	ModelProviderV4,
	ModelProviderV5,
	ProviderId,
} from "@earendil-works/p4/v1/providers";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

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

/** Where a machine Radius lists is in Pi as versions 1 to 9 of the Radius thing show it. Kept for their history. */
const InPiV9 = oneOf("made", "deleted", "none");

/**
 * Where a machine Radius lists is in Pi: `made` (a Radius machine of it is in Pi, wherever it lives now), `deleted`
 * (one was deleted by hand: the sync makes none again until an owner adds it back), `none` (not yet: the sync is off,
 * or hasn't run since Radius listed it), `thisDevice` (it is This device's own agent: This device is in Pi already, so
 * the sync makes no Radius machine of it).
 */
export const InPi = oneOf("made", "deleted", "none", "thisDevice");

/**
 * One of the owner's machines as versions 1 to 5 of the Radius thing show it: Radius's listing, and where it is in Pi
 * (`InPi`). Kept for those versions' history.
 */
const AccountMachineV5 = obj({ ...Listed, inPi: InPiV9 });

/**
 * The owner's machines as versions 1 to 5 of the Radius thing show them: none, Radius's last listing (its rows in one
 * value), or why the last listing failed. Kept for those versions' history.
 */
const MachineListingV5 = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("listed"), machines: arr(AccountMachineV5) }),
	obj({ kind: lit("failed"), problem: Problem }),
]);

/**
 * How Radius's listing of the owner's machines stands: none (signed out, or not listed yet since the sign-in), listed
 * (its rows are `RadiusMachineRow`s, a list of their own), or why the last listing failed.
 */
export const Listing = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("listed") }),
	obj({ kind: lit("failed"), problem: Problem }),
]);

/** How Radius's listing stands (see `Listing`). */
export type Listing = Static<typeof Listing>;

/** A listed machine's fields but where it is in Pi (see `RadiusMachineRow`). */
const RowFields = {
	server: RadiusServerId,
	name: str(),
	status: oneOf("online", "offline", "unknown"),
	lastSeenAt: str(),
};

/** One of the owner's machines as versions 6 to 9 of the Radius thing list it. Kept for their history. */
const RadiusMachineRowV9 = obj({ ...RowFields, inPi: InPiV9 });

/**
 * One of the owner's machines as the Radius thing lists it: its Radius id, its name at Radius (its id where Radius names
 * it nothing), whether its agent is connected, when last seen, and where it is in Pi (`InPi`). Listed by name, then id.
 */
export const RadiusMachineRow = obj({ ...RowFields, inPi: InPi });

/** One of the owner's machines as the Radius thing lists it (see `RadiusMachineRow`). */
export type RadiusMachineRow = Static<typeof RadiusMachineRow>;

/**
 * The Pi's own Radius sign-in as versions 1 to 3 show it (a device-code sign-in of the plugin's): signed out (why the
 * last attempt failed), signing in (the device code; `null` for anyone but an owner), signed in, or refused by Radius.
 * Kept for those versions' history.
 */
const AccountStateV1 = union([
	obj({ status: lit("signedOut"), problem: union([Problem, nul()]) }),
	obj({ status: lit("signingIn"), code: union([str(), nul()]), uri: union([str(), nul()]), expiresAt: EpochMs }),
	obj({ status: lit("signedIn"), gateway: str(), organization: str(), user: str() }),
	obj({ status: lit("signInAgain"), gateway: str(), organization: str(), user: str() }),
]);

/**
 * Version 1 of the Pi's Radius sign-in: one in Pi, seeded, fixed there. Manage (people, an Admin's) shows it, whether
 * the owner's machines at Radius are added to Pi by themselves (`sync`, on until an owner turns it off), and those
 * machines with where each is in Pi, and whether a Radius model provider is kept in Pi while signed in (`models`, on
 * until an owner turns it off or deletes that provider); only an owner signs in, cancels, signs out, turns either
 * switch on or off and adds a machine (back) to Pi, as the sign-in is the owner's (`account.ts`).
 */
const RadiusAccountV1 = radiusPlugin.thing("account", {
	version: 1,
	seed: { name: "Radius connection", input: {} },
	input: obj({}),
	state: { account: AccountStateV1, sync: bool(), machines: MachineListingV5, models: bool() },
	methods: {
		/** Starts a device-code sign-in, ending one under way; the code shows in `account`. */
		signIn: method(obj({})),
		/** Ends the sign-in under way. */
		cancel: method(obj({})),
		/** Signs the Pi out of Radius: its credential is removed, and everything using it stops. */
		signOut: method(obj({})),
		/** Turns adding the owner's machines at Radius to Pi by themselves on or off; on, they sync at once. */
		setSync: method(obj({ on: bool() })),
		/**
		 * Adds machine `server`, one Radius lists now, to Pi: one deleted by hand comes back, and syncs from then on.
		 *
		 */
		addMachine: method(obj({ server: RadiusServerId })),
		/**
		 * Turns keeping a Radius model provider in Pi on or off: on, one is made while signed in; off, it is deleted.
		 *
		 */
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
const RadiusAccountV2 = RadiusAccountV1.evolve((e) =>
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

/** The Pi's registration with Radius as version 3 shows it (`link`); kept for that version's history. */
const RemoteLinkV3 = union([
	obj({ status: lit("off") }),
	obj({ status: lit("connecting") }),
	obj({ status: lit("connected"), url: union([str(), nul()]) }),
	obj({ status: lit("retrying"), problem: Problem }),
]);

/**
 * The Pi's Radius sign-in (see versions 1 and 2 above), version 3: also whether this Pi is registered with Radius
 * (`remote`, off until an owner turns it on: it opens the Pi to the owner through Radius; `setRemote`, an owner's) and
 * how its link to Radius stands (`link`). Version 2's holders are refused (a page from before reloads).
 */
const RadiusAccountV3 = RadiusAccountV2.evolve((e) =>
	e
		.addState("remote", bool())
		.addState("link", RemoteLinkV3)
		/** Turns registering this Pi with Radius on or off: on, it connects to Radius's relay; off, it disconnects. */
		.addMethod("setRemote", obj({ on: bool() }), nul())
		.changeTick("manage", {
			gives: [
				"account",
				"sync",
				"machines",
				"models",
				"tools",
				"remote",
				"link",
				"signIn",
				"cancel",
				"signOut",
				"setSync",
				"addMachine",
				"setModels",
				"setTools",
				"setRemote",
			],
		}),
);

/** Version 4's sign-in points at a model provider and keeps it on sign-out. */
const SignedInFieldsV4 = { provider: ProviderId, gateway: str(), organization: str(), user: str() };
const AccountStateV4 = union([
	obj({ status: lit("signedOut"), last: union([ProviderId, nul()]) }),
	obj({ status: lit("signedIn"), ...SignedInFieldsV4 }),
	obj({
		status: lit("signInAgain"),
		why: oneOf("sessionEnded", "otherAccount", "apiKey", "otherGateway"),
		...SignedInFieldsV4,
	}),
]);

/**
 * Remote access as the Radius thing shows it: off (the switch is off, or the Pi is signed out), connecting, online (the
 * Pi's page in Radius, `null` while the gateway's Radius page is unknown), or offline and trying again (why).
 */
export const RemoteStatus = union([
	obj({ status: lit("off") }),
	obj({ status: lit("connecting") }),
	obj({ status: lit("online"), url: union([str(), nul()]) }),
	obj({ status: lit("offline"), problem: Problem }),
]);

/** Remote access as the Radius thing shows it (see `RemoteStatus`). */
export type RemoteStatus = Static<typeof RemoteStatus>;

/**
 * The Pi's Radius sign-in (see versions 1 to 3 above), version 4: the plugin keeps no credential of its own.
 * The Pi is signed in with a Radius account, a `pi.providers.radius` model provider in Pi (`account`: whom it is signed
 * in as); only an owner signs it in with a finished sign-in by browser or code of that provider's flow (`signIn`: the
 * plugin makes the Radius account, named "Radius", in the owner's name), with a Radius account in Pi the owner manages
 * (`signInWith`), or signs it out (`signOut`: the Radius account stays). Remote access says how it stands
 * (`remoteStatus`; `link` is removed). The device-code sign-in's Cancel and the switch keeping a model provider of the
 * plugin's own in Pi (`models`, `setModels`) are removed. Version 3's holders are refused (a page from before reloads).
 */
const RadiusAccountV4 = RadiusAccountV3.evolve((e) =>
	e
		.state("account", AccountStateV4)
		/** Signs the Pi in with the caller's finished sign-in `attempt` (by browser or code) of a Radius account. */
		.args("signIn", obj({ attempt: AttemptId }))
		.removeState("models")
		.removeState("link")
		.removeMethod("cancel")
		.removeMethod("setModels")
		.addState("remoteStatus", RemoteStatus)
		/** Signs the Pi in with Radius account `provider`, one in Pi the caller manages, signed in by browser or code. */
		.addMethod("signInWith", obj({ provider: ProviderId }), nul())
		.changeTick("manage", {
			gives: [
				"account",
				"sync",
				"machines",
				"tools",
				"remote",
				"remoteStatus",
				"signIn",
				"signInWith",
				"signOut",
				"setSync",
				"addMachine",
				"setTools",
				"setRemote",
			],
		}),
);

/** Why the Pi needs a fresh sign-in: the session ended, the identity changed, or Pi uses another gateway. */
export const SignInAgainWhy = oneOf("sessionEnded", "otherAccount", "otherGateway");

/** Why the Pi must sign in to Radius again (see `SignInAgainWhy`). */
export type SignInAgainWhy = Static<typeof SignInAgainWhy>;

/** Versions 5 to 8's sign-in: `user` always a text (the principal's id where Radius named nobody). */
const SignedInFieldsV5 = { gateway: str(), organization: str(), user: str() };
const AccountStateV5 = union([
	obj({ status: lit("signedOut") }),
	obj({ status: lit("signedIn"), ...SignedInFieldsV5 }),
	obj({ status: lit("signInAgain"), why: SignInAgainWhy, ...SignedInFieldsV5 }),
]);

/**
 * Version 5: Global Radius owns the OAuth credential. Only the owner can sign in or out and switch the model provider
 * over that sign-in on or off. Radius model providers with their own sign-in keep their credentials.
 */
const RadiusAccountV5 = RadiusAccountV4.evolve((e) =>
	e
		.state("account", AccountStateV5)
		.removeMethod("signInWith")
		.addState("models", bool())
		.addMethod("setModels", obj({ on: bool() }), nul())
		.changeTick("manage", {
			gives: [
				"account",
				"sync",
				"machines",
				"models",
				"tools",
				"remote",
				"remoteStatus",
				"signIn",
				"signOut",
				"setSync",
				"addMachine",
				"setModels",
				"setTools",
				"setRemote",
			],
		}),
);

/**
 * The Pi's Radius sign-in (see versions 1 to 5 above), version 6: the owner's machines at Radius are a list of their
 * own (`machines`, every row read whole, an unchanged row keeping its object), and how Radius's listing stands is
 * `listing`. Version 5's holders are refused (a page from before reloads).
 */
const RadiusAccountV6 = RadiusAccountV5.evolve((e) =>
	e
		.state("machines", listOf(RadiusMachineRowV9))
		.addState("listing", Listing)
		.changeTick("manage", {
			gives: [
				"account",
				"sync",
				"listing",
				"machines",
				"models",
				"tools",
				"remote",
				"remoteStatus",
				"signIn",
				"signOut",
				"setSync",
				"addMachine",
				"setModels",
				"setTools",
				"setRemote",
			],
		}),
);

/** An enrollment code, valid once until `expiresAt`, with the commands that install the agent with it. */
export const Enrollment = obj({
	code: str(),
	expiresAt: str(),
	install: obj({ sh: str(), ps1: str() }),
});

/** An enrollment code (see `Enrollment`). */
export type Enrollment = Static<typeof Enrollment>;

/** A switch of the Radius account device policy may lock (its `policy.value` fields). */
export type AccountSwitch = "sync" | "models" | "tools" | "remote";

/**
 * The Pi's Radius sign-in (see versions 1 to 6 above), version 7: an owner enrolls a machine at Radius beside adding
 * one to Pi (`enroll`: a new code with the install commands, the name a hint the agent may override; the sync then
 * looks at once), so Settings holds the one thing. Version 6's holders are refused (a page from before reloads).
 */
const RadiusAccountV7 = RadiusAccountV6.evolve((e) =>
	e.addMethod("enroll", obj({ name: opt(str({ min: 1, max: 100 })) }), Enrollment).changeTick("manage", {
		gives: [
			"account",
			"sync",
			"listing",
			"machines",
			"models",
			"tools",
			"remote",
			"remoteStatus",
			"signIn",
			"signOut",
			"setSync",
			"addMachine",
			"enroll",
			"setModels",
			"setTools",
			"setRemote",
		],
	}),
);

/** Longest name of the Pi at Radius, in characters: Radius's bound on a server's name (a DNS label's 63). */
export const MAX_REMOTE_NAME_LENGTH = 63;

/**
 * The Pi's name at Radius: the one an owner gave it (`chosen`, `null`: none), else the device's host name
 * (`device`), read at the server's start.
 */
export const RemoteName = obj({ chosen: union([str(), nul()]), device: str() });

/** The Pi's name at Radius (see `RemoteName`). */
export type RemoteName = Static<typeof RemoteName>;

/**
 * The Pi's Radius sign-in (see versions 1 to 7 above), version 8: the Pi's name at Radius (`remoteName`), which an
 * owner changes (`setRemoteName`: one line of at most `MAX_REMOTE_NAME_LENGTH` characters once trimmed; `null` or a
 * blank name goes back to the device's). Version 7's holders are refused (a page from before reloads).
 */
const RadiusAccountV8 = RadiusAccountV7.evolve((e) =>
	e
		.addState("remoteName", RemoteName)
		.addMethod("setRemoteName", obj({ name: union([str({ max: 1024 }), nul()]) }), nul())
		.changeTick("manage", {
			gives: [
				"account",
				"sync",
				"listing",
				"machines",
				"models",
				"tools",
				"remote",
				"remoteStatus",
				"remoteName",
				"signIn",
				"signOut",
				"setSync",
				"addMachine",
				"enroll",
				"setModels",
				"setTools",
				"setRemote",
				"setRemoteName",
			],
		}),
);

const SignedInFields = { gateway: str(), organization: str(), user: union([str(), nul()]) };

/**
 * The global sign-in, independent of any model provider: whom the Pi is signed in as, the organization's name and the
 * person's (`user`: their display name or email at Radius, `null` when Radius named nobody: never the user's id).
 */
export const AccountState = union([
	obj({ status: lit("signedOut") }),
	obj({ status: lit("signedIn"), ...SignedInFields }),
	obj({ status: lit("signInAgain"), why: SignInAgainWhy, ...SignedInFields }),
]);

/** The Pi's Radius sign-in as the Radius thing shows it (see `AccountState`). */
export type AccountState = Static<typeof AccountState>;

/**
 * The Pi's Radius sign-in (see versions 1 to 8 above), version 9: the sign-in's person may be unnamed (`account`'s
 * `user` is `null` where Radius named nobody, see `AccountState`). Version 8's holders are refused (a page from before
 * reloads).
 */
const RadiusAccountV9 = RadiusAccountV8.evolve((e) => e.state("account", AccountState));

/** How This device's pi-env service stands: running, stopped, none installed, or a state Pi doesn't know. */
export const AgentService = oneOf("running", "stopped", "none", "unknown");

/** How This device's pi-env service stands (see `AgentService`). */
export type AgentService = Static<typeof AgentService>;

/** How This device's pi-env agent's link to Radius's relay stands (`revoked` is a state of its own, `DeviceAgent`). */
export const AgentRelay = oneOf("connecting", "connected", "retrying", "stopped", "unknown");

/** How This device's pi-env agent's link to Radius's relay stands (see `AgentRelay`). */
export type AgentRelay = Static<typeof AgentRelay>;

/**
 * This device's pi-env agent (one per user of the computer, shared by every Pi and install of that user) as `pi-env
 * status` reports it and the Pi's sign-in judges it: `reading` (not read yet since the server started), `unavailable`
 * (`platform`: no pi-env daemon for this computer, or Windows, whose service is not supported yet; `signedOut`: the Pi
 * isn't signed in to Radius), `failed` (the agent couldn't be read: why), `off` (not enrolled), `on` (enrolled with the
 * Pi's gateway, organization and principal: who installed it, `managedBy` (`"pi-roam"` when a Pi did, `null` when it was
 * installed by hand), its binary's version, its service and relay, and the notes of the last install a Pi ran, Linux's
 * lingering among them), `other` (enrolled with another account or gateway: that gateway and the agent's name there)
 * or `revoked` (of the Pi's account, and Radius revoked it: removed at Radius; left as it is when it was installed by
 * hand).
 */
export const DeviceAgent = union([
	obj({ kind: lit("reading") }),
	obj({ kind: lit("unavailable"), why: oneOf("platform", "signedOut") }),
	obj({ kind: lit("failed"), problem: Problem }),
	obj({ kind: lit("off") }),
	obj({
		kind: lit("on"),
		managedBy: union([str(), nul()]),
		version: union([str(), nul()]),
		service: AgentService,
		relay: AgentRelay,
		notes: arr(str()),
	}),
	obj({ kind: lit("other"), gateway: union([str(), nul()]), name: union([str(), nul()]) }),
	obj({ kind: lit("revoked"), managedBy: union([str(), nul()]) }),
]);

/** This device's pi-env agent (see `DeviceAgent`). */
export type DeviceAgent = Static<typeof DeviceAgent>;

/** The `managedBy` a Pi installs This device's agent with: Pi Roam's (installed by hand: none). */
export const MANAGED_BY_PI = "pi-roam";

/**
 * The Pi's Radius sign-in (see versions 1 to 9 above), version 10: This device's own pi-env agent, enrolled with the
 * Pi's account, is never a Radius machine (its row in `machines` says `thisDevice`), and an owner adds This device to
 * Radius or removes it there (`device`, how its agent stands; `setDevice`: on installs and enrolls the agent, off
 * unregisters and uninstalls it, an agent installed by hand too; `replaceDevice`: an agent of another account or gateway
 * removed and this account's installed). Version 9's holders are refused (a page from before reloads).
 */
export const RadiusAccount = RadiusAccountV9.evolve((e) =>
	e
		.state("machines", listOf(RadiusMachineRow))
		.addState("device", DeviceAgent)
		/** Adds This device to Radius (on: its agent installed and enrolled) or removes it there (off). */
		.addMethod("setDevice", obj({ on: bool() }), nul())
		/** Removes This device's agent of another account or gateway, then adds This device with this Pi's account. */
		.addMethod("replaceDevice", obj({}), nul())
		.changeTick("manage", {
			gives: [
				"account",
				"sync",
				"listing",
				"machines",
				"models",
				"tools",
				"remote",
				"remoteStatus",
				"remoteName",
				"device",
				"signIn",
				"signOut",
				"setSync",
				"addMachine",
				"enroll",
				"setModels",
				"setTools",
				"setRemote",
				"setRemoteName",
				"setDevice",
				"replaceDevice",
			],
		}),
);

/** The Radius thing's id: the one thing of `RadiusAccount` in Pi. */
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
const RadiusMachineV1 = radiusPlugin.thing("machine", {
	implements: MachineV1,
	version: 1,
	state: { machine: MachineFacts, problem: union([Problem, nul()]) },
	ticks: {
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["machine", "problem"], atLeast: editor },
	},
	input: RadiusMachineInput,
});

/** A Radius machine, version 2: implements the machine interface's version 2 (`shell`, its shell for commands). */
export const RadiusMachine = RadiusMachineV1.evolve((e) => e, { implements: MachineV2 });

/** A Radius machine's id. */
export type RadiusMachineId = IdOf<typeof RadiusMachine>;
export const RadiusMachineId = str<RadiusMachineId>();

/**
 * Radius's models in Pi (`pi.radius.models`, a model provider): the one thing of it is made by this plugin only, in
 * Global while the Pi is signed in to Radius and the Radius thing's `models` switch is on (no make). Its `models` list
 * Radius's models while the Pi is signed in (the gateway's list for the sign-in's organization; pi-ai's shipped Radius
 * list until it has one), none otherwise; Use's `authorize` gives the Pi's sign-in's fresh bearer; `signInAgain` is
 * refused: the Pi signs in under Global → Radius. It can be moved and shared as any model provider. Version 2
 * implements `ModelProviderV2` (the models a list of their own). Version 3 implements `ModelProviderV3`: when the
 * gateway's list was last fetched (`modelsRefreshedAt`, never until it was; none while the Pi has no usable sign-in),
 * and `refreshModels` fetching it now (refused without a usable sign-in). Version 4 implements `ModelProviderV4`: its
 * prompt cache settings, kept as a thing value (Radius serves Anthropic's models). Version 5 implements
 * `ModelProviderV5`: its `authorize` ignores a request's model and revision (its definitions have no configuration).
 */
export const RadiusModels = radiusPlugin
	.thing("models", {
		implements: ModelProviderV1,
		version: 1,
		ticks: {},
		input: obj({}),
	})
	.evolve((e) => e, { implements: ModelProviderV2 })
	.evolve((e) => e, { implements: ModelProviderV3 })
	.evolve((e) => e, { implements: ModelProviderV4 })
	.evolve((e) => e, { implements: ModelProviderV5 });
