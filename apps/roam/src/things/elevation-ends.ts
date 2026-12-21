// Telling a session's agents their elevation ended (target §11, "Elevations"): the ends still to tell
// (`ElevationEnds`), written in the commit that deleted the elevations, each placed in its agents' session by the
// request deliveries' job (`request-delivery.ts`) and deleted once placed or found to have no place.

import { agentTool, query, type SessionRequestDelivery, type Tx, uuidv7, Workspace } from "@earendil-works/pi-roam/v1";
import type { StoredElevation } from "./elevations.ts";
import type { ListReads } from "./list-rows.ts";
import type { ElevationEnding } from "./request-contract.ts";
import type { RequestDeliveries } from "./request-delivery.ts";
import { ElevationEnds, NOT_ARCHIVED, type Tables } from "./tables.ts";

/** Where an end to tell stands (`ElevationEndWrites.chosen`). */
export type EndConversation =
	| { readonly kind: "told" }
	| { readonly kind: "unchosen" }
	| { readonly kind: "chosen"; readonly conversation: string };

const TOLD: EndConversation = { kind: "told" };
const UNCHOSEN: EndConversation = { kind: "unchosen" };

/** The ends to tell and their deliveries, as the store writes and the deliveries' job reads them. */
export class ElevationEndWrites {
	readonly #t: Tables;
	readonly #deliveries: () => RequestDeliveries;

	constructor(t: Tables, deliveries: () => RequestDeliveries) {
		this.#t = t;
		this.#deliveries = deliveries;
	}

	/**
	 * Records the ends of `ended` (deleted in `tx`; those of a session's agents whose session is live as `tx` reads it,
	 * an elevation's archived place or not) as `end` says, starting each one's delivery in `tx` when `live` (the store's
	 * open records them only: `startAll` once live), with their place's name as it is now (`named`: a removed place's,
	 * whose line its cut deleted; none known: `""`).
	 */
	async tell(
		tx: Tx,
		ended: readonly StoredElevation[],
		end: ElevationEnding,
		live: boolean,
		named?: string,
	): Promise<void> {
		for (const { party, at } of ended) {
			if (party.kind !== "agent") continue;
			// An archived (or removed) session takes no notice, not even once a restore in this same write brings it back
			// (target §13, "Deliver"); a live session is told of an end at an archived place too.
			const session = await tx.get(this.#t.workspaces, { workspace: party.session });
			if (session?.archivedAt !== NOT_ARCHIVED) continue;
			const id = uuidv7();
			// Its name now, archived or about to be cleared (read before the clear deletes its line).
			const place = (await tx.get(this.#t.workspaces, { workspace: at }))?.name ?? named ?? "";
			tx.put(this.#t.elevationEnds, { id, session: party.session, at, place, end });
			if (live) this.#deliveries().start(tx, party.session, { kind: "elevation", id });
		}
	}

	/**
	 * Starts the delivery of every end still to tell (the store going live: those its open recorded, and those whose
	 * delivery runs already, joined by its key).
	 */
	async startAll(tx: Tx): Promise<void> {
		for await (const { id, session } of tx.rows(this.#t.elevationEnds, query(ElevationEnds)))
			this.#deliveries().start(tx, session, { kind: "elevation", id });
	}

	/** Where end `id` stands: told already (its row gone), its conversation chosen, or none chosen yet. */
	async chosen(tx: Tx, id: string): Promise<EndConversation> {
		const row = await tx.get(this.#t.elevationEnds, { id });
		if (row === undefined) return TOLD;
		return row.conversation === undefined ? UNCHOSEN : { kind: "chosen", conversation: row.conversation };
	}

	/** Whether end `id` is still to tell. */
	async pending(tx: Tx, id: string): Promise<boolean> {
		return (await tx.get(this.#t.elevationEnds, { id })) !== undefined;
	}

	/**
	 * The conversation end `id` goes to: the one chosen before (`conversation`, the session's main when it was first
	 * tried), else `chosen`, kept for its retries; `undefined` for an end told already.
	 */
	async conversation(tx: Tx, id: string, chosen: string): Promise<string | undefined> {
		const row = await tx.get(this.#t.elevationEnds, { id });
		if (row === undefined) return undefined;
		if (row.conversation !== undefined) return row.conversation;
		tx.update(this.#t.elevationEnds, { id }, { conversation: chosen });
		return chosen;
	}

	/**
	 * End `id` as its agents read it, to its chosen conversation, its place named as it was at the end and the person
	 * taking it back as now; `undefined` for one told already or none chosen.
	 */
	async notice(tx: Tx, id: string, reads: ListReads): Promise<SessionRequestDelivery | undefined> {
		const row = await tx.get(this.#t.elevationEnds, { id });
		if (row?.conversation === undefined) return undefined;
		const { at, end, conversation } = row;
		const place = row.place === "" ? "a place" : row.place;
		const by = end.kind === "taken-back" && end.by !== undefined ? end.by : undefined;
		const name = by === undefined ? undefined : (reads.c.persons.get({ person: by })?.name ?? "a person");
		const how =
			end.kind === "expired"
				? "its time ran out"
				: end.kind === "removed"
					? "the place was removed"
					: name === undefined
						? "taken back"
						: `taken back by ${name}`;
		return {
			kind: "elevation",
			id: `elevation:${id}`,
			conversation,
			place,
			why: end.kind,
			...(name === undefined ? {} : { by: name }),
			text:
				`Your Admin at ${place} (${at}) ended: ${how}. ` +
				`${agentTool(Workspace.name, "ask-elevation")} asks for it again if you still need it.`,
		};
	}

	/** Forgets end `id`: placed, or no place for it. */
	told(tx: Tx, id: string): void {
		tx.delete(this.#t.elevationEnds, { id });
	}
}
