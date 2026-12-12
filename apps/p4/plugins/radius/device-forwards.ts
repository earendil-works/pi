// This device's port forwards (`DeviceForwardsStore`, server code of this plugin only): one row per forward of a port
// of the machine p4 runs on, which this Pi's host link carries (`remote-link.ts`, `remote-forward.ts`): its id (random,
// lowercase letters and digits, as Radius puts it in a DNS label), its port, name and whether anyone may open it
// without signing in, and how it was opened (`Opened`, a versioned `json` column). One forward per port: opening a port
// already forwarded changes the name or `public` given and keeps the rest. At most `MAX_FORWARDS`, as pi-env allows on
// a machine. It checks no caller: the carrier (`device-carrier.ts`) decides who opens.

import { randomInt } from "node:crypto";
import {
	bool,
	eq,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	nul,
	obj,
	opt,
	type P4Principal,
	queries,
	query,
	type Static,
	str,
} from "@earendil-works/p4/v1";
import { ForwardId, ForwardName, Opened, Port } from "@earendil-works/p4/v1/ports";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";

/** The most forwards this device has at once. */
export const MAX_FORWARDS = 50;

/** One forward of this device as stored (see the file's head; `name` `""`: none). */
export const StoredForward = obj({ forward: ForwardId, port: Port, name: str(), public: bool(), opened: Opened });

/** One forward of this device as stored (see `StoredForward`). */
export type StoredForward = Static<typeof StoredForward>;

/** The forwards, by id. Index `by_port`: one forward per port, and the list in port order. */
const Rows = radiusPlugin.table("forwards", {
	version: 1,
	columns: {
		forward: str<ForwardId>(),
		port: int(),
		name: str(),
		public: bool(),
		opened: json(Opened, { version: 1 }),
	},
	key: ["forward"],
	indexes: { by_port: ["port", "forward"] },
});

/** This device's forwards and their writes. */
export const DeviceForwardsStore = radiusPlugin.local("device-forwards", {
	version: 1,
	params: {},
	members: {
		/** Every forward, by port (at most `MAX_FORWARDS`). */
		forwards: queries(StoredForward, { all: obj({}) }),
		/**
		 * Forwards `port`: the forward of that port with the name and `public` given changed (`opened` kept), else a new
		 * one (no name: none; no `public`: private). Answers the forward stored.
		 */
		open: method(obj({ port: Port, name: opt(ForwardName), public: opt(bool()), opened: Opened }), StoredForward),
		/** Makes forward `forward` public or private; refused for one gone. Answers the forward stored. */
		setPublic: method(obj({ forward: ForwardId, public: bool() }), StoredForward),
		/** Closes forward `forward`. Safe to repeat. */
		close: method(obj({ forward: ForwardId }), nul()),
	},
});

/** Every forward in port order (index `by_port`, read whole). */
const byPort = (_args: Record<never, never>) => query(Rows).orderBy((row) => row.port, "asc");

/** Serves `DeviceForwardsStore` on `host`. */
export function serveDeviceForwards(host: FacetHost<P4Principal>): void {
	host.serve(DeviceForwardsStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			forwards: self.queries(rows, { map: (row) => row }, { all: byPort }),
			open: ({ port, name, public: open, opened }, ctx) =>
				self.tx(async (tx) => {
					// Index `by_port`: the port fixed.
					const ofPort = query(Rows).where((row) => eq(row.port, port));
					const [found] = (await tx.page(rows, ofPort, 1)).items;
					if (found !== undefined) {
						const changed = { ...found, name: name ?? found.name, public: open ?? found.public };
						tx.update(rows, { forward: found.forward }, { name: changed.name, public: changed.public });
						return changed;
					}
					// Index `by_port`: every forward, at most `MAX_FORWARDS`.
					const taken = new Set<string>();
					for await (const row of tx.rows(rows, byPort({}))) taken.add(row.forward);
					if (taken.size >= MAX_FORWARDS) throw tooMany();
					const row = { forward: newId(taken), port, name: name ?? "", public: open ?? false, opened };
					tx.put(rows, row);
					return row;
				}, ctx),
			setPublic: ({ forward, public: open }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(rows, { forward });
					if (found === undefined) throw noForward(forward);
					tx.update(rows, { forward }, { public: open });
					return { ...found, public: open };
				}, ctx),
			close: ({ forward }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { forward });
					return null;
				}, ctx),
		};
	});
}

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** An id's length: 10 of 36 characters, as pi-env makes its own. */
const ID_LENGTH = 10;

/** A random forward id none of `taken` has. */
function newId(taken: ReadonlySet<string>): ForwardId {
	for (;;) {
		let id = "";
		for (let at = 0; at < ID_LENGTH; at++) id += ID_ALPHABET[randomInt(ID_ALPHABET.length)];
		// Made here, of `ForwardId`'s alphabet and length: its one minting point on this device.
		if (!taken.has(id)) return id as ForwardId;
	}
}

/** The refusal of a forward this device doesn't have. */
export function noForward(forward: ForwardId) {
	return invalid("args", `radius: this device has no forward ${forward}`, { message: messages.message("noForward") });
}

/** The refusal of one forward more than `MAX_FORWARDS`. */
function tooMany() {
	return invalid("args", `radius: this device has ${MAX_FORWARDS} forwards already: close one first`, {
		message: messages.message("tooManyForwards", MAX_FORWARDS),
	});
}
