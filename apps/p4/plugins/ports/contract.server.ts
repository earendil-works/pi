// The ports plugin's contract for server code (`@earendil-works/p4/v1/server/ports`): the forward carriers, by machine
// kind (`ForwardCarriers`). A carrier keeps the forwards of the machines of its kind (where they live: its own store,
// the machine itself) and reaches them (a relay): for one machine it says whether it can forward now, follows and reads
// its forwards, and opens, makes public or private, and closes one. One forward per port per machine: opening a port
// already forwarded changes the name or `public` given and answers that forward, keeping how it was opened. The ports
// plugin owns the rest (the kind, the agents' tools, Settings); a machine kind without a carrier (an SSH host) can't
// forward.

import type { Context, FollowAttachment, FollowObserver, KindName, TableItem } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { Forward, ForwardId, MachineForwards, Opened } from "./contract.ts";
import { portsPlugin } from "./plugin.ts";

/** What opening a port asks: the port, a name and `public` when given (else kept, or none and private), the opener. */
export type ForwardOpen = {
	readonly port: number;
	readonly name?: string;
	readonly public?: boolean;
	readonly opened: Opened;
};

/** Making a forward public or private. */
export type ForwardPublic = { readonly forward: ForwardId; readonly public: boolean };

/**
 * A machine kind's forward carrier. Refusals (the machine can't forward now, an unknown forward, a port it never
 * forwards) are `invalid` errors with a message people read; every call takes the machine's id as the ports plugin
 * checked it (a thing of the carrier's kind the caller may use).
 */
export type ForwardCarrier = {
	readonly kind: KindName;
	/** Attaches `observer` to machine `machine`'s forwards (`self.follow`'s attach): the value now, and its detach. */
	follow(
		machine: MachineId,
		observer: FollowObserver<unknown>,
		context: Context,
	): Promise<FollowAttachment<MachineForwards>>;
	/** Machine `machine`'s forwards now. */
	read(machine: MachineId, context: Context): Promise<MachineForwards>;
	/** Opens `request.port` on machine `machine` (the one forward of that port, see the file's head). */
	open(machine: MachineId, request: ForwardOpen, context: Context): Promise<Forward>;
	/** Makes forward `request.forward` of machine `machine` public or private. */
	setPublic(machine: MachineId, request: ForwardPublic, context: Context): Promise<Forward>;
	/** Closes forward `forward` of machine `machine`; nothing happens for one gone. */
	close(machine: MachineId, forward: ForwardId, context: Context): Promise<void>;
};

/**
 * The forward carriers, by machine kind: each contribution a list of carriers (one per kind it carries); a kind
 * contributed twice is reported, the first in plugin order kept. Contributor: the Radius plugin (This device and the
 * Radius machine). Consumer: the ports plugin.
 */
export const ForwardCarriers = portsPlugin.registry<
	readonly ForwardCarrier[],
	ReadonlyMap<string, TableItem<ForwardCarrier>>
>("carriers", { version: 1 });
