// Elevations as the store writes them, inside its transactions (target §11, "Elevations"): a party's Admin at a
// workspace on top of its role row there, given by a person, until an optional end. One per party and place: a grant
// replaces the one there (its end and its approver). A grant to a session's agents outside their session makes the
// session Private in the same commit, as their role row there does (`closeOutside`), and it stays so while one stands
// (`openRefusal`). Take back and the end delete only the elevation: the role row underneath is as it was. The end is a
// write, never a reader's clock: the store's timer deletes every elevation at or past its `until` (`expire`, the
// nearest end found by `nextEnd`), so admissions change through the ordinary change path. None checks a caller: Take
// back is the store's write, checked by Share at the elevation's place, which the elevated agents hold there by it.

import {
	and,
	type EpochMs,
	epochNow,
	eq,
	gt,
	invalid,
	lte,
	NO_TIME,
	query,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { Reads } from "./caches.ts";
import { type Party, partyKey, type Source } from "./contract.ts";
import { messages } from "./messages.ts";
import type { RequestId } from "./request-contract.ts";
import { closeOutside } from "./role-rows.ts";
import { type Changes, Elevations, NOT_ARCHIVED, type Tables } from "./tables.ts";
import { liveRefusal } from "./tree.ts";

/** An elevation as a grant writes it: where, for whom, by which person, until when, through which request. */
export type ElevationArgs = {
	readonly at: WorkspaceId;
	readonly party: Party;
	readonly by: Source;
	readonly until: EpochMs;
	readonly request: RequestId;
};

/** An elevation as stored, live or archived. */
export type StoredElevation = ElevationArgs & { readonly grantedAt: EpochMs; readonly archivedAt: EpochMs };

/** The elevation writes of one store object. */
export class ElevationWrites {
	readonly #t: Tables;

	constructor(t: Tables) {
		this.#t = t;
	}

	/**
	 * Puts elevation `args`, granted now, replacing the party's one there (its check, `elevationRefusal`, finds the
	 * place and the party live, so the one it replaces is live too); one for a session's agents outside their session
	 * makes that session Private (target §11).
	 */
	async put(tx: Tx, args: ElevationArgs): Promise<null> {
		const { at, party } = args;
		tx.put(this.#t.elevations, { ...args, partyKey: partyKey(party), grantedAt: epochNow() });
		if (party.kind === "agent") await closeOutside(tx, this.#t, party.session, at);
		return null;
	}

	/** Every elevation at `at`, live or archived (the key's prefix). */
	async at(tx: Tx, at: WorkspaceId): Promise<readonly StoredElevation[]> {
		const rows: StoredElevation[] = [];
		for await (const row of tx.rows(
			this.#t.elevations,
			query(Elevations).where((e) => eq(e.at, at)),
		))
			rows.push(row);
		return rows;
	}

	/**
	 * Deletes `rows` (read by `at`), each by its key, never a bulk delete: a later read of the table in the same write
	 * (another root's cut) stays allowed.
	 */
	removeRows(tx: Tx, rows: readonly StoredElevation[]): void {
		for (const row of rows) tx.delete(this.#t.elevations, { at: row.at, partyKey: partyKey(row.party) });
	}

	/**
	 * Removes `party`'s live elevation at `at`, answering it; `undefined` (nothing removed) for none, or one an archive
	 * holds out (only an archive, a restore and a removal write archived rows: target §8).
	 */
	async remove(tx: Tx, at: WorkspaceId, party: Party): Promise<StoredElevation | undefined> {
		const key = { at, partyKey: partyKey(party) };
		const row = await tx.get(this.#t.elevations, key);
		if (row?.archivedAt !== NOT_ARCHIVED) return undefined;
		tx.delete(this.#t.elevations, key);
		return row;
	}

	/**
	 * Deletes every elevation whose end is at or before `now`, archived ones too (index `by_until`: the ends from the
	 * earliest up to `now`), each by its key (no bulk write: a restore reads the table after it), answering those
	 * deleted. An archived one changes what the archive lists at and above its place's parent judge, and those above
	 * its agents' session: noted in `changes.archivedUnder` (the caches tell nothing of archived rows).
	 */
	async expire(tx: Tx, now: EpochMs, changes: Pick<Changes, "archivedUnder">): Promise<readonly StoredElevation[]> {
		const ended: StoredElevation[] = [];
		for await (const row of tx.rows(this.#t.elevations, endedBy(now))) ended.push(row);
		for (const row of ended) {
			tx.delete(this.#t.elevations, { at: row.at, partyKey: partyKey(row.party) });
			if (row.archivedAt === NOT_ARCHIVED) continue;
			// The lists judging its place, and those judging its agents' session (an elevation outside it would close it).
			const at = (await tx.get(this.#t.workspaces, { workspace: row.at }))?.parent;
			if (at !== undefined) changes.archivedUnder.add(at);
			if (row.party.kind !== "agent") continue;
			const session = (await tx.get(this.#t.workspaces, { workspace: row.party.session }))?.parent;
			if (session !== undefined) changes.archivedUnder.add(session);
		}
		return ended;
	}

	/** The nearest end of any elevation (index `by_until`: its first end after none); `undefined` for none. */
	async nextEnd(tx: Tx): Promise<EpochMs | undefined> {
		const next = query(Elevations)
			.where((e) => gt(e.until, NO_TIME))
			.orderBy((e) => e.until, "asc");
		return (await tx.page(this.#t.elevations, next, 1)).items[0]?.until;
	}
}

/**
 * Throws why `party` may not be elevated until `until` now (`now`), over the caches through the write's step: an end
 * not ahead (`NO_TIME` is none: until taken back); a session's agents whose session isn't live (archived or removed: an
 * elevation would bring back a row its archive holds out, or outlive it), a person or group that doesn't exist. The
 * store's `elevate` and a request's approval share it.
 */
export function elevationRefusal(c: Reads, party: Party, until: EpochMs, now: EpochMs): void {
	if (until !== NO_TIME && until <= now)
		throw invalid("args", "things: an elevation ends in the future", { message: messages.message("elevationEnded") });
	switch (party.kind) {
		case "agent":
			liveRefusal(c, party.session);
			return;
		case "person":
			if (c.persons.get({ person: party.person }) === undefined)
				throw invalid("args", `things: no person ${party.person}`);
			return;
		case "group":
			if (c.groups.get({ group: party.group }) === undefined)
				throw invalid("args", `things: no group ${party.group}`);
	}
}

/** The elevations ended by `now`, earliest end first (index `by_until`). */
function endedBy(now: EpochMs) {
	return query(Elevations)
		.where((e) => and(gt(e.until, NO_TIME), lte(e.until, now)))
		.orderBy((e) => e.until, "asc");
}
