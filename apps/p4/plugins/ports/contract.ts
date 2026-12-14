// The ports plugin's contract (`@earendil-works/p4/v1/ports`): port forwards, a program listening on a port of a
// machine (a dev server on 5173) reached at an address of its own through whatever carries the machine's forwards (a
// relay; the carriers are `contract.server.ts`'s, by machine kind). What a forward is as everyone sees it (`Forward`:
// its id, port, name, whether anyone may open it without signing in, how it was opened, its addresses), a machine's
// forwards with whether it can forward now (`MachineForwards`), the kind that lets people see and manage them and the
// agents use them (`PortsKind`, `pi.ports.forwards`, one seeded in Pi), and a machine's forwards live for a person
// who may see them at a place (`ForwardsOn`). The plugin knows no carrier: a forward's id and addresses are its
// carrier's. Data only: every facet imports it.

import {
	admin,
	arr,
	type Brand,
	bool,
	editor,
	type IdOf,
	int,
	KindName,
	listOf,
	lit,
	method,
	nul,
	obj,
	opt,
	PersonId,
	Problem,
	Server,
	SessionId,
	type Static,
	str,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { MachineId } from "@earendil-works/p4/v1/environments";
import { ConversationKey } from "@earendil-works/p4/v1/harness";
import { messages } from "./messages.ts";
import { portsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** A forward's id, its carrier's: lowercase letters and digits, 1 to 24 (Radius puts it in a DNS label). */
export type ForwardId = Brand<string, "pi.ports.forward">;
export const ForwardId = str<ForwardId>({ pattern: "^[a-z0-9]{1,24}$" });

/** A port of a machine. */
export const Port = int({ min: 1, max: 65535 });

/** The most characters a forward's name has (pi-env's limit, so every carrier takes it). */
export const NAME_MAX = 40;

/** A forward's name: at most `NAME_MAX` characters, no control characters; `""` clears it. */
export const ForwardName = str({ max: NAME_MAX, pattern: "^[^\\u0000-\\u001f\\u007f]*$" });

/**
 * How a forward was opened, kept with it by its carrier: by an agent's tool in a session (its conversation), or by a
 * person in Settings. What a later cleanup reads to know what it may close.
 */
export const Opened = union([
	obj({ kind: lit("agent"), session: SessionId, conversation: ConversationKey }),
	obj({ kind: lit("person"), person: PersonId }),
]);

/** How a forward was opened (see `Opened`). */
export type Opened = Static<typeof Opened>;

/**
 * A forward as everyone sees it: its id, the port it reaches, its name (`""`: none), whether anyone may open it
 * without signing in (`public`), how this Pi opened it (`null`: this Pi didn't, as one made on a machine by hand), its
 * address (`null` while its carrier doesn't know it yet) and its public address (`null` unless public and known).
 */
export const Forward = obj({
	forward: ForwardId,
	port: Port,
	name: str(),
	public: bool(),
	opened: union([Opened, nul()]),
	url: union([str(), nul()]),
	publicUrl: union([str(), nul()]),
});

/** A forward (see `Forward`). */
export type Forward = Static<typeof Forward>;

/**
 * Whether a machine can forward now: ready, unavailable and why (signed out, remote access off, the machine offline),
 * or never: its kind carries no forwards (an SSH host).
 */
export const ForwardStatus = union([
	obj({ kind: lit("ready") }),
	obj({ kind: lit("unavailable"), problem: Problem }),
	obj({ kind: lit("none") }),
]);

/** Whether a machine can forward now (see `ForwardStatus`). */
export type ForwardStatus = Static<typeof ForwardStatus>;

/** A machine's forwards as its carrier knows them, by port, and whether it can forward now. */
export const MachineForwards = obj({ status: ForwardStatus, forwards: arr(Forward) });

/** A machine's forwards (see `MachineForwards`). */
export type MachineForwards = Static<typeof MachineForwards>;

/**
 * Port forwards: one seeded in Pi, an `override` kind (as the coding tools: the nearest in effect at a place applies;
 * people at Editor and agents at Admin make one nearer, Override here), with no data of its own. Its ticks say who sees
 * the forwards of the machines at a place (Read, a flag `ForwardsOn` admits by), who opens, makes public and closes
 * them in Settings (Manage: people, an Admin's, and only an owner's, as the forwards go through the owner's relay), and
 * whether the agents have the tools (Use: forwarding a port of the machine their conversation works on; an owner takes
 * the agents' Use away to keep them from forwarding). Every method names the machine, checked for the caller where the
 * thing is held (the machine rule: a person's Use, the agents' Work).
 */
export const PortsKind = portsPlugin.thing("forwards", {
	version: 1,
	// Override here: people at Editor make one nearer, agents only at Admin (it changes what agents may do).
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	methods: {
		/** Forwards `port` of `machine` as the calling person; answers the forward (one per port). */
		open: method(obj({ machine: MachineId, port: Port, name: opt(ForwardName), public: opt(bool()) }), Forward),
		/** Makes forward `forward` of `machine` public or private. */
		setPublic: method(obj({ machine: MachineId, forward: ForwardId, public: bool() }), Forward),
		/** Closes forward `forward` of `machine`; nothing happens for one gone. */
		close: method(obj({ machine: MachineId, forward: ForwardId })),
		/** `machine`'s forwards now, for the agents. */
		forwardsOn: method(obj({ machine: MachineId }), MachineForwards),
		/** Forwards `port` of `machine` as the agents of `conversation`; answers the forward (one per port). */
		forwardPort: method(
			obj({
				machine: MachineId,
				conversation: ConversationKey,
				port: Port,
				name: opt(ForwardName),
				public: opt(bool()),
			}),
			Forward,
		),
		/** Closes the forward of `port` of `machine` for the agents; answers it, `null` when there was none. */
		closePort: method(obj({ machine: MachineId, port: Port }), union([Forward, nul()])),
	},
	ticks: {
		// A flag: `ForwardsOn` admits a person by it.
		read: { label: messages.message("tickRead"), atLeast: viewer },
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: ["forwardsOn", "forwardPort", "closePort"],
			atLeast: viewer,
		},
		// An Admin's, and an owner's only (checked in the methods: a declaration policy the rungs can't express).
		manage: { label: messages.message("tickManage"), for: "people", gives: ["read", "open", "setPublic", "close"] },
	},
	input: obj({}),
	seed: { name: "Port forwards", input: {} },
});

/** A port forwards thing's id. */
export type PortsId = IdOf<typeof PortsKind>;
export const PortsId = str<PortsId>();

/**
 * Machine `machine`'s forwards, live, for a person at `workspace` with Read on port forwards `forwards` there who sees
 * the machine there: whether it can forward now (`status`) and its forwards, a whole list by port (a forward opened,
 * made public or closed tells its row alone). Its admission carries the machine's kind.
 */
export const ForwardsOn = portsPlugin.remote("forwards-on", {
	// 2: `status` and `forwards` (a list), not one `machine` value.
	version: 2,
	params: { workspace: WorkspaceId, forwards: PortsId, machine: MachineId },
	hostAddress: () => Server(),
	admission: obj({ kind: KindName }),
	state: { status: ForwardStatus, forwards: listOf(Forward) },
});
