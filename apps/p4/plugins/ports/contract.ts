// The ports plugin's contract (`@earendil-works/p4/v1/ports`): port forwards, a program listening on a port of a
// machine (a dev server on 5173) reached at an address of its own through whatever carries the machine's forwards (a
// relay; the carriers are `contract.server.ts`'s, by machine kind). What a forward is as everyone sees it (`Forward`:
// its id, port, name, whether anyone may open it without signing in, how it was opened, its addresses), and a
// machine's forwards with whether it can forward now (`MachineForwards`). The plugin knows no carrier: a forward's id
// and addresses are its carrier's. Data only: every facet imports it.

import {
	arr,
	type Brand,
	bool,
	int,
	lit,
	nul,
	obj,
	PersonId,
	Problem,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { ConversationKey } from "@earendil-works/p4/v1/harness";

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
