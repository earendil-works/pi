// The uploads a person with Read alone may make: one per address `Files.attach` answered them (a new file in the
// place's uploads folder, under a name no file had), proven by a secret only that address carries (`SLOT_PARAM`), used
// up by the upload route's first landing there, gone after the address's own minute. A Read upload is refused anywhere
// else and without the secret (a plain bearer or cookie request to the same path too): Read never lands over a file.
// Kept in memory for the server's life: a reload or a restart lets them go, and the page asks `attach` again.

import { randomBytes } from "node:crypto";
import {
	bool,
	type EpochMs,
	epochNow,
	epochPlus,
	type FacetHost,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	str,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { filesPlugin } from "./plugin.ts";

/** A target issued, then taken by its landing: `take` answers whether `person` may land at `path` on `machine` now. */
export const AttachSlots = filesPlugin.local("attach-slots", {
	version: 1,
	params: {},
	members: {
		/**
		 * Lets `person` land one file at `path` (full, placed) on `machine` within the minute; the secret the upload's
		 * address carries.
		 */
		issue: method(obj({ machine: MachineId, path: str(), person: PersonId }), str()),
		/**
		 * Uses up `person`'s slot at `path` on `machine` when `secret` is its: whether one was there, theirs, with that
		 * secret, and not expired.
		 */
		take: method(obj({ machine: MachineId, path: str(), person: PersonId, secret: str() }), bool()),
	},
});

/** How long a slot lasts: the upload address's own single use within 60 s. */
const SLOT_MS = 60_000;

/** One slot: whose, its secret, and until when. */
type Slot = { readonly person: PersonId; readonly secret: string; readonly expiresAt: EpochMs };

/** Serves `AttachSlots` on `host`. */
export function serveAttachSlots(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AttachSlots, () => {
		// By machine, then by path: a path is one machine's spelling.
		const slots = new Map<MachineId, Map<string, Slot>>();
		return {
			issue: async ({ machine, path, person }) => {
				const now = epochNow();
				const ofMachine = slots.get(machine) ?? new Map<string, Slot>();
				sweep(ofMachine, now);
				const secret = randomBytes(16).toString("hex");
				ofMachine.set(path, { person, secret, expiresAt: epochPlus(now, SLOT_MS) });
				slots.set(machine, ofMachine);
				return secret;
			},
			take: async ({ machine, path, person, secret }) => {
				const ofMachine = slots.get(machine);
				if (ofMachine === undefined) return false;
				sweep(ofMachine, epochNow());
				const slot = ofMachine.get(path);
				if (slot?.person !== person || slot.secret !== secret) return false;
				ofMachine.delete(path);
				return true;
			},
		};
	});
}

/** Drops the slots expired by `now`: memory holds only those still valid. */
function sweep(slots: Map<string, Slot>, now: EpochMs): void {
	// Kept in the order issued, each lasting as long as the others: the expired ones come first.
	for (const [path, { expiresAt }] of slots) {
		if (expiresAt > now) return;
		slots.delete(path);
	}
}
