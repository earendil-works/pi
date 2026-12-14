// The sign-in plugin's part of a restore's carry-over (`RestoreCarryOvers`, stage `browser`, the first: the browser
// is signed in from its first reconnect to the restored Pi): the owner's sign-ins. A restore replaces the server
// store, and with it the sign-ins table: the token the owner's browser keeps names a sign-in only the new Pi had, so
// the browser would be signed out of the Pi it just restored. The new Pi's owner's sign-ins are carried as their
// rows hold them (the secret only as its hash, as the table keeps it) and written again for the restored Pi's owner,
// the owner on one mapped to the owner on the other: the browser's token then signs in as the restored owner. The
// owner link's identity names the owner's person as its subject, so it is the restored owner's there; another
// provider's subject (Radius's principal) is the same on both Pis and stays.

import {
	arr,
	type Ctx,
	checkValue,
	EpochMs,
	invalid,
	obj,
	oneOf,
	type P4Principal,
	type PersonId,
	SignInId,
	type Static,
	str,
} from "@earendil-works/p4/v1";
import { People } from "@earendil-works/p4/v1/server";
import type { RestoreCarryOver } from "@earendil-works/p4/v1/server/backup";
import { OWNER } from "./owner.ts";
import { signInPlugin } from "./plugin.ts";

/** One carried sign-in: its row less the person it signs in and its principal, which the restored Pi's owner makes. */
const CarriedSignIn = obj({
	signIn: SignInId,
	hash: str({ min: 1 }),
	provider: str(),
	subject: str(),
	label: str(),
	kind: oneOf("browser", "device"),
	createdAt: EpochMs,
	lastUsedAt: EpochMs,
});

/** One carried sign-in. */
export type CarriedSignIn = Static<typeof CarriedSignIn>;

/** The record: the new Pi's owner's sign-ins. */
const Carried = arr(CarriedSignIn);

/** A carried sign-in as the restored Pi keeps it: the row, signing in person `person` as `principal`. */
export type RestoredSignIn = CarriedSignIn & { readonly person: PersonId; readonly principal: P4Principal };

/**
 * The sign-ins table as the carry-over uses it: person `person`'s sign-ins as their rows hold them (`ofPerson`), and
 * `write`, which writes each row whose id no sign-in of another person holds (the same row written again is the same
 * row: an apply run again after a crash changes nothing).
 */
export type CarriedSignIns = {
	ofPerson(person: PersonId, ctx: Ctx<P4Principal>): Promise<CarriedSignIn[]>;
	write(rows: readonly RestoredSignIn[], ctx: Ctx<P4Principal>): Promise<void>;
};

/** The owner's sign-ins' carry-over over the sign-ins table `signIns`. */
export function signInsCarryOver(signIns: CarriedSignIns): RestoreCarryOver {
	return {
		name: signInPlugin.id("owner-sign-ins"),
		stage: "browser",
		exported: async (ctx) => {
			const owner = await (await ctx.get(People, {})).owner({}, ctx);
			const rows = await signIns.ofPerson(owner.person, ctx);
			return rows.length === 0 ? null : rows;
		},
		apply: async (record, ctx) => {
			// A record this carry-over exported, read back from a file (a trust boundary).
			if (checkValue(Carried, record) !== undefined) {
				throw invalid("args", "sign-in: the carried sign-ins are not ones this plugin exported");
			}
			// Checked against `Carried` just above.
			const carried: unknown = record;
			const owner = await (await ctx.get(People, {})).owner({}, ctx);
			await signIns.write(
				(carried as readonly CarriedSignIn[]).map((row) => restored(row, owner)),
				ctx,
			);
		},
	};
}

/** Carried sign-in `row` as the restored Pi's owner `owner`'s. */
function restored(row: CarriedSignIn, owner: { readonly person: PersonId; readonly name: string }): RestoredSignIn {
	const { person, name } = owner;
	return {
		...row,
		// The owner link's identity is the owner's person: the restored owner's here.
		subject: row.provider === OWNER ? person : row.subject,
		person,
		principal: { kind: "person", person, name, signIn: row.signIn },
	};
}
