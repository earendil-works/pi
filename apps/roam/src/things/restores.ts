// A restore of the Pi under way (target §20): while it runs the things layer takes no change.
// Refused: every write, and every method call but the restoring kind's (the backup thing's), so the Pi a restore
// replaces at its restart is the one it checked. State and lists stay readable; the store's own bookkeeping of what
// plugins register and the cleanup of work begun before are not refused. One restore at a time, in memory: one that
// ends in a restart never ends here. It begins on the store's transaction line, so every write before it has committed
// and every one after is refused.

import { ChordError, isChordError, type KindName, uuidv7 } from "@earendil-works/pi-roam/v1";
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
		const restore = uuidv7() as RestoreId;
		this.#under = { restore, kind };
		return restore;
	}

	/** Whether a restore is under way. */
	active(): boolean {
		return this.#under !== undefined;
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
