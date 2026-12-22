// The Radius plugin's contract (`@earendil-works/pi-roam/v1/radius`, target §7, §15): the Pi's one Radius sign-in, the
// owner's (`RadiusAccount`), the Radius machine (`RadiusMachine`) and Radius's models in Pi (`RadiusModels`).
// Manage, an Admin's, shows the sign-in; only an owner signs it in or out, turns its switches, enrolls a machine and
// adds This device to Radius (`DeviceAgent`: its pi-env agent).
// Radius machines are made only by this plugin's sync, `RadiusModels` only by this plugin. A session's worker reaches
// a Radius machine through the server's relay and never gets the bearer; that way and a machine's listing are the
// plugin's own (`own.ts`).

import {
	arr,
	bool,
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
} from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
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

/**
 * Where a machine Radius lists is in Pi: `made` (a Radius machine of it is in Pi, wherever it lives now), `deleted`
 * (one was deleted by hand: the sync makes none again until an owner adds it back), `none` (not yet: the sync is off,
 * or hasn't run since Radius listed it), `thisDevice` (it is This device's own agent: This device is in Pi already, so
 * the sync makes no Radius machine of it).
 */
export const InPi = oneOf("made", "deleted", "none", "thisDevice");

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

/**
 * One of the owner's machines as the Radius thing lists it: its Radius id, its name at Radius (its id where Radius names
 * it nothing), whether its agent is connected, when last seen, and where it is in Pi (`InPi`). Listed by name, then id.
 */
export const RadiusMachineRow = obj({ ...RowFields, inPi: InPi });

/** One of the owner's machines as the Radius thing lists it (see `RadiusMachineRow`). */
export type RadiusMachineRow = Static<typeof RadiusMachineRow>;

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

/** Why the Pi needs a fresh sign-in: the session ended, the identity changed, or Pi uses another gateway. */
export const SignInAgainWhy = oneOf("sessionEnded", "otherAccount", "otherGateway");

/** Why the Pi must sign in to Radius again (see `SignInAgainWhy`). */
export type SignInAgainWhy = Static<typeof SignInAgainWhy>;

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

/** Longest name of the Pi at Radius, in characters: Radius's bound on a server's name (a DNS label's 63). */
export const MAX_REMOTE_NAME_LENGTH = 63;

/**
 * The Pi's name at Radius: the one an owner gave it (`chosen`, `null`: none), else the device's host name
 * (`device`), read at the server's start.
 */
export const RemoteName = obj({ chosen: union([str(), nul()]), device: str() });

/** The Pi's name at Radius (see `RemoteName`). */
export type RemoteName = Static<typeof RemoteName>;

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

/** How This device's pi-env service stands: running, stopped, none installed, or a state Pi doesn't know. */
export const AgentService = oneOf("running", "stopped", "none", "unknown");

/** How This device's pi-env service stands (see `AgentService`). */
export type AgentService = Static<typeof AgentService>;

/** How This device's pi-env agent's link to Radius's relay stands (`revoked` is a state of its own, `DeviceAgent`). */
export const AgentRelay = oneOf("connecting", "connected", "retrying", "stopped", "unknown");

/** How This device's pi-env agent's link to Radius's relay stands (see `AgentRelay`). */
export type AgentRelay = Static<typeof AgentRelay>;

/** The states of `DeviceAgent` that show no agent (not read yet, unavailable, failed, off). */
const NO_AGENT_STATES = [
	obj({ kind: lit("reading") }),
	obj({ kind: lit("unavailable"), why: oneOf("platform", "signedOut") }),
	obj({ kind: lit("failed"), problem: Problem }),
	obj({ kind: lit("off") }),
] as const;

/** An agent of another account or gateway. */
const OTHER = obj({ kind: lit("other"), gateway: union([str(), nul()]), name: union([str(), nul()]) });

/** The fields of `on` and `revoked` in version 1. */
const REVOKED_V1 = { kind: lit("revoked"), managedBy: union([str(), nul()]) };
const ON_V1 = {
	kind: lit("on"),
	managedBy: union([str(), nul()]),
	version: union([str(), nul()]),
	service: AgentService,
	relay: AgentRelay,
	notes: arr(str()),
};

/** The app that started this server, by its display name. */
const ThisApp = obj({ name: str() });

/** Who manages an agent that isn't this server's: none (installed by hand), the `pi-roam` command, or by name. */
const ManagedBy = union([
	obj({ kind: lit("hand") }),
	obj({ kind: lit("command") }),
	obj({ kind: lit("named"), name: str() }),
]);

/**
 * An `on` agent against this server's manager: `this` (it runs it), `loginItemOff` (this server's app runs it, but
 * macOS doesn't: the app's background item is off), or `other` (`handOver`: this server's app may take it over; `null`
 * on a server no app started).
 */
export const AgentManager = union([
	obj({ kind: lit("this") }),
	obj({ kind: lit("loginItemOff"), app: ThisApp }),
	obj({ kind: lit("other"), by: ManagedBy, handOver: union([ThisApp, nul()]) }),
]);

/** An `on` agent against this server's manager (see `AgentManager`). */
export type AgentManager = Static<typeof AgentManager>;

/**
 * This device's pi-env agent (one per user of the computer, shared by every Pi and install of that user) as `pi-env
 * status` reports it and the Pi's sign-in judges it: `reading` (not read yet since the server started), `unavailable`
 * (`platform`: no pi-env daemon for this computer, or Windows, whose service is not supported yet; `signedOut`: the Pi
 * isn't signed in to Radius), `failed` (the agent couldn't be read: why), `off` (not enrolled), `on` (enrolled with the
 * Pi's gateway, organization and principal: who installed it, `managedBy` (a Pi's manager, `null` when it was installed
 * by hand), its binary's version, its service and relay, and the notes of the last install a Pi ran, Linux's
 * lingering among them), `other` (enrolled with another account or gateway: that gateway and the agent's name there)
 * or `revoked` (of the Pi's account, and Radius revoked it: removed at Radius; left as it is when it was installed by
 * hand).
 */
const DeviceAgentV1 = union([...NO_AGENT_STATES, obj(ON_V1), OTHER, obj(REVOKED_V1)]);

/**
 * This device's pi-env agent (version 1 above), `on` also judged against this server's manager, `revoked` with whether
 * this server may remove it (`removable`: installed by hand; another manager's server removes its own).
 */
export const DeviceAgent = union([
	...NO_AGENT_STATES,
	obj({ ...ON_V1, manager: AgentManager }),
	OTHER,
	obj({ ...REVOKED_V1, removable: bool() }),
]);

/** This device's pi-env agent (see `DeviceAgent`). */
export type DeviceAgent = Static<typeof DeviceAgent>;

/** What Manage gives in version 1. */
const MANAGE_V1 = [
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
] as const;

/**
 * The Pi's Radius sign-in: one in Pi, seeded, fixed there, signed in by the owner (`account.ts`). Manage (people, an
 * Admin's) shows whom the Pi is signed in as (`account`); whether the owner's machines at Radius are added to Pi by
 * themselves (`sync`, on until an owner turns it off), how Radius's listing of them stands (`listing`) and those
 * machines, a list of their own with where each is in Pi (`machines`, every row read whole, an unchanged row keeping
 * its object; This device's own pi-env agent, enrolled with the Pi's account, is never a Radius machine: its row says
 * `thisDevice`); whether a Radius model provider over the sign-in is kept in Pi (`models`) and Radius's MCP server
 * (`tools`), each on until an owner turns it off or deletes it, so agents can use Radius's models and tools; whether
 * this Pi is registered with Radius (`remote`, off until an owner turns it on: it opens the Pi to the owner through
 * Radius), how remote access stands (`remoteStatus`) and the Pi's name at Radius (`remoteName`); and how This device's
 * agent stands (`device`). Only an owner signs the Pi in with a finished sign-in by browser or code (`signIn`) or out
 * (`signOut`), turns the switches (`setSync`, `setModels`, `setTools`, `setRemote`), adds a machine (back) to Pi
 * (`addMachine`), enrolls one at Radius (`enroll`: a new code with the install commands, the name a hint the agent may
 * override; the sync then looks at once), names the Pi at Radius (`setRemoteName`: one line of at most
 * `MAX_REMOTE_NAME_LENGTH` characters once trimmed; `null` or a blank name goes back to the device's), and adds This
 * device to Radius or removes it there (`setDevice`: on installs and enrolls the agent, off unregisters and uninstalls
 * it, an agent installed by hand too; `replaceDevice`: an agent of another account or gateway removed and this
 * account's installed).
 */
export const RadiusAccountV1 = radiusPlugin.thing("account", {
	version: 1,
	seed: { name: "Radius", input: {} },
	input: obj({}),
	state: {
		account: AccountState,
		sync: bool(),
		listing: Listing,
		machines: listOf(RadiusMachineRow),
		models: bool(),
		tools: bool(),
		remote: bool(),
		remoteStatus: RemoteStatus,
		remoteName: RemoteName,
		device: DeviceAgentV1,
	},
	methods: {
		/** Signs the Pi in with the caller's finished sign-in `attempt` (by browser or code) of a Radius account. */
		signIn: method(obj({ attempt: AttemptId })),
		/** Signs the Pi out of Radius: its credential is removed, and everything using it stops. */
		signOut: method(obj({})),
		/** Turns adding the owner's machines at Radius to Pi by themselves on or off; on, they sync at once. */
		setSync: method(obj({ on: bool() })),
		/** Adds machine `server`, one Radius lists now, to Pi: one deleted by hand comes back, and syncs from then on. */
		addMachine: method(obj({ server: RadiusServerId })),
		/** Enrolls a machine at Radius: a new code with the commands that install the agent with it. */
		enroll: method(obj({ name: opt(str({ min: 1, max: 100 })) }), Enrollment),
		/** Turns keeping a Radius model provider in Pi on or off: on, one is made while signed in; off, it is deleted. */
		setModels: method(obj({ on: bool() })),
		/** Turns keeping Radius's MCP server in Pi on or off: on, one is made while signed in; off, it is deleted. */
		setTools: method(obj({ on: bool() })),
		/** Turns registering this Pi with Radius on or off: on, it connects to Radius's relay; off, it disconnects. */
		setRemote: method(obj({ on: bool() })),
		/** Names the Pi at Radius (`null` or a blank name: the device's). */
		setRemoteName: method(obj({ name: union([str({ max: 1024 }), nul()]) })),
		/** Adds This device to Radius (on: its agent installed and enrolled) or removes it there (off). */
		setDevice: method(obj({ on: bool() })),
		/** Removes This device's agent of another account or gateway, then adds This device with this Pi's account. */
		replaceDevice: method(obj({})),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: MANAGE_V1,
		},
	},
});

/** Version 2: `device` judged against this server's manager, and `manageDevice` (its app takes the agent over). */
export const RadiusAccount = RadiusAccountV1.evolve((e) =>
	e
		.state("device", DeviceAgent)
		.addMethod("manageDevice", obj({}), nul())
		.changeTick("manage", { gives: [...MANAGE_V1, "manageDevice"] }),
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
export const RadiusMachine = radiusPlugin.thing("machine", {
	implements: Machine,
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

/**
 * Radius's models in Pi (`pi.radius.models`, a model provider): the one thing of it is made by this plugin only, in
 * Global while the Pi is signed in to Radius and the Radius thing's `models` switch is on (no make). Its `models` list
 * Radius's models while the Pi is signed in (the gateway's list for the sign-in's organization; pi-ai's shipped Radius
 * list until it has one), none otherwise; Use's `authorize` gives the Pi's sign-in's fresh bearer, ignoring a request's
 * model and revision (its definitions have no configuration); `signInAgain` is refused: the Pi signs in under Global →
 * Radius. When the gateway's list was last fetched (`modelsRefreshedAt`, never until it was; none while the Pi has no
 * usable sign-in), and `refreshModels` fetching it now (refused without a usable sign-in); its prompt cache settings,
 * kept as a thing value (Radius serves Anthropic's models). It can be moved and shared as any model provider.
 */
export const RadiusModels = radiusPlugin.thing("models", {
	implements: ModelProvider,
	version: 1,
	ticks: {},
	input: obj({}),
});
