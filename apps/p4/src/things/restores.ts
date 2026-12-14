// A restore of the Pi under way (target §20, "The backup restores only a new Pi"): from the moment a restore begins until
// it ends, the things layer takes no change, so the Pi a restore replaces at its restart is the one it checked. Refused
// meanwhile (`refuseWrite`): every write of the things store, the records plugins bind to things included (makes,
// removes, moves, renames, roles, people, marks, facts, records), and a make before its preparation runs; and
// (`refuseCall`) every method of a thing but those of the restoring kind (the backup thing: its progress and its
// cancel), also one that only reads, also an older holder's replacement of a removed method. State and lists stay
// readable. Not refused: the store's own bookkeeping of what plugins register (a kind's recorded forms) and the cleanup
// of work begun before the restore. One restore at a time, in memory: a restore that ends in a restart never ends it
// here, the process goes with it. The things store begins one on its transaction line (`ThingsStore.beginRestore`), so
// every write before it has committed and every one after it is refused; its facet holds the one gate of the process
// and serves it base-internal (`ThingRestores`).

import { ChordError, isChordError, type KindName, uuidv7 } from "@earendil-works/p4/v1";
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

	/** Whether restore `restore` is the one under way. */
	underWay(restore: RestoreId): boolean {
		return this.#under?.restore === restore;
	}

	/** Ends restore `restore`; one ended already, or not the one under way, changes nothing. Whether it ended it. */
	end(restore: RestoreId): boolean {
		if (this.#under?.restore !== restore) return false;
		this.#under = undefined;
		return true;
	}

	/** Refuses a write of the things store while a restore is under way. */
	refuseWrite(): void {
		if (this.#under !== undefined) throw inProgress();
	}

	/** Refuses a method of a thing of kind `kind` while a restore is under way, unless `kind` is the restoring kind. */
	refuseCall(kind: KindName): void {
		if (this.#under !== undefined && this.#under.kind !== kind) throw inProgress();
	}
}

/** What a change refused while a restore is under way says. */
const IN_PROGRESS = messages.message("restoreInProgress");

/** Whether `error` is the refusal of a change while a restore is under way (`refuseWrite`, `refuseCall`). */
export function isRestoreRefusal(error: unknown): boolean {
	// The gate's own errors carry their message as their details (`inProgress`).
	return (
		isChordError(error, "unavailable") &&
		(error.details as { readonly message?: { readonly key?: unknown } } | undefined)?.message?.key === IN_PROGRESS.key
	);
}

/** The refusal of a change while a restore is under way. */
function inProgress(): ChordError {
	return new ChordError({
		code: "unavailable",
		message: "things: a restore is under way: the Pi takes no changes until it is done",
		details: { message: IN_PROGRESS },
	});
}

/** The things layer's one `RestoreGate` for the process, served by its facet; no plugin reads it (target §19). */
export const ThingRestores = thingsPlugin.registry<never, RestoreGate>("restores", { version: 1 });
