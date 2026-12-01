// The sign-outs of removed persons: a commit that removes persons (the cleanup of a source) writes a row per person in
// `things.sign-outs`; after the commit their sign-ins are ended through the sign-in plugin's `SignOuts`, and the rows
// dropped. Without that plugin, or on a failure, the rows stay for the next start (and the next contribution of
// `SignOuts`).

import { type Ctx, type P4Principal, query, reportError, type Tx } from "@earendil-works/p4/v1";
import type { SignOut } from "./contract.server.ts";
import { type PeopleTables, SignOuts } from "./people.ts";

/** What `SignOutRuns` works with: the sign-in plugin's `SignOut` now, the rows' table, and a transaction. */
export type SignOutStore = {
	signOut(): SignOut | undefined;
	readonly rows: PeopleTables["signOuts"];
	tx<R>(fn: (tx: Tx) => Promise<R>, ctx: Ctx<P4Principal>): Promise<R>;
};

/** The store's ending of removed persons' sign-ins. */
export class SignOutRuns {
	readonly #store: SignOutStore;

	constructor(store: SignOutStore) {
		this.#store = store;
	}

	/** Ends the sign-ins of the removed persons `persons` (their rows written in the commit that removed them). */
	async end(persons: readonly string[], ctx: Ctx<P4Principal>): Promise<void> {
		const end = this.#store.signOut();
		if (end === undefined) return;
		try {
			await end(persons, ctx);
			await this.#store.tx(async (tx) => {
				for (const person of persons) tx.delete(this.#store.rows, { person });
				return null;
			}, ctx);
		} catch (error) {
			reportError("things: the sign-ins of removed persons; tried again at the next start", error, ctx);
		}
	}

	/** The sign-outs still to end, at the start and when the sign-in plugin's `SignOuts` arrives: one read of the table. */
	async left(ctx: Ctx<P4Principal>): Promise<void> {
		// The whole table: removed persons whose sign-ins are still to end are few.
		const persons = await this.#store.tx(async (tx) => {
			const left: string[] = [];
			for await (const { person } of tx.rows(this.#store.rows, query(SignOuts))) left.push(person);
			return left;
		}, ctx);
		if (persons.length > 0) await this.end(persons, ctx);
	}
}
