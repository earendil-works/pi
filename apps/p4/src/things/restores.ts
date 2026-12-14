// A restore of the Pi under way (target §19, "Restoring a new Pi"): from the moment a restore begins until it ends, the
// things layer takes no change, so the Pi a restore replaces at its restart is the one it checked. Every write of the
// things store (makes, removes, moves, renames, roles, people, marks) is refused, and so is every method of a thing but
// those of the restoring kind (the backup thing: its progress and its cancel); reads go on. One restore at a time, in
// memory: a restore that ends in a restart never ends it here, the process goes with it. The things store begins one on
// its transaction line (`ThingsStore.beginRestore`), so every write before it has committed and every one after it is
// refused; its facet holds the one gate of the process and serves it base-internal (`ThingRestores`).

import { ChordError, type KindName, uuidv7 } from "@earendil-works/p4/v1";
import type { RestoreId } from "./contract.server.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";

/** The process's restore under way, if any (see the file's head). */
export class RestoreGate {
	#under: { readonly restore: RestoreId; readonly kind: KindName } | undefined;

	/**
	 * Begins a restore by the thing kind `kind` (its methods stay open); answers its id. Refused while another is under
	 * way.
	 */
	begin(kind: KindName): RestoreId {
		if (this.#under !== undefined) {
			throw new ChordError({
				code: "unavailable",
				message: "things: a restore is already under way",
				details: { message: messages.message("restoreUnderway") },
			});
		}
		// A restore's id is made here.
		const restore = uuidv7() as RestoreId;
		this.#under = { restore, kind };
		return restore;
	}

	/** Ends restore `restore`; one ended already, or not the one under way, changes nothing. */
	end(restore: RestoreId): void {
		if (this.#under?.restore === restore) this.#under = undefined;
	}

	/** Refuses while a restore is under way, unless `kind` is the restoring kind (a thing's method of that kind). */
	refuse(kind?: KindName): void {
		const under = this.#under;
		if (under === undefined || kind === under.kind) return;
		throw new ChordError({
			code: "unavailable",
			message: "things: a restore is under way: the Pi takes no changes until it is done",
			details: { message: messages.message("restoreInProgress") },
		});
	}
}

/** The things layer's one `RestoreGate` for the process, served by its facet; no plugin reads it (target §19). */
export const ThingRestores = thingsPlugin.registry<never, RestoreGate>("restores", { version: 1 });
