// The backup plugin's contract for server code (`@earendil-works/p4/v1/server/backup`): what a plugin carries over a
// restore (`RestoreCarryOvers`, a registry plugins contribute to). A restore replaces the new Pi whole: what its first
// start set up before "Restore from a backup?" (a provider's login, the Radius sign-in, a machine, the owner's browser
// sign-in) would be gone after the restart. Each plugin with such a step exports what it set up before the restore is
// staged, and applies it on top of the restored Pi after the restart (`carry-over.ts`).

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
	arr,
	type Ctx,
	checkValue,
	obj,
	oneOf,
	type P4Principal,
	type Schema,
	type Static,
	str,
	type TableItem,
} from "@earendil-works/p4/v1";
import { Sealed } from "@earendil-works/p4/v1/server/secrets";
import { backupPlugin } from "./plugin.ts";

/** The carry-over file's name, in the staging folder and then in the data directory. */
export const CARRY_OVER_FILE = "restore-carry-over.json";

/**
 * When a carried record applies after the restart, in this order: `browser` (the owner's browser sign-ins, first so the
 * owner's browser is signed in again as soon as the restored Pi is live), `vault` (the secrets plugin's key custody,
 * so the rest can keep secrets), `sign-ins` (accounts and logins: Radius, model providers), then `machines` (what may
 * need a sign-in to reach).
 */
export const CARRY_OVER_STAGES = ["browser", "vault", "sign-ins", "machines"] as const;

/** When a carried record applies after the restart (`CARRY_OVER_STAGES`). */
export type CarryOverStage = (typeof CARRY_OVER_STAGES)[number];

/**
 * One plugin's part of a restore's carry-over (made with `restoreCarryOver`): its name (unique: what the record is
 * filed under, `<plugin>.<short>`), its stage, its record's schema, and its two halves. `exported` runs on the new Pi
 * before the restore is staged and answers what its step set up (`null`: nothing to carry); a throw refuses the restore,
 * nothing staged. The record is JSON (`null`, booleans, finite numbers, strings, arrays and plain objects of these; no
 * bytes, `undefined` or class instance) and of `schema` once through JSON: one that isn't refuses the restore at the
 * export, nothing staged, never dropped after the Pi was replaced. The record may hold secrets and has no size bound: it is sealed with the new Pi's vault key and kept
 * in the data directory, never uploaded. `apply` runs on the restored Pi after the restart, once per record, given the
 * record checked against `schema` (one that fails is reported and dropped, as a damaged one is), and puts it on top of
 * what was restored: it matches what is there first (the restored model provider of the same type and account, the host
 * at the same address) and changes that, adding only what has no match, so it may run again after a crash with the same
 * result. A throw leaves the record for the next try; a record waits until its carry-over is contributed, and the
 * records after it with it.
 */
export type RestoreCarryOver<S extends Schema = Schema> = {
	readonly name: string;
	readonly stage: CarryOverStage;
	readonly schema: S;
	exported(ctx: Ctx<P4Principal>): Promise<Static<S> | null>;
	apply(record: Static<S>, ctx: Ctx<P4Principal>): Promise<void>;
};

/** A carry-over whose record has `schema`'s shape, as the registry takes it (see `RestoreCarryOver`). */
export function restoreCarryOver<S extends Schema>(
	schema: S,
	parts: Omit<RestoreCarryOver<S>, "schema">,
): RestoreCarryOver {
	return { ...parts, schema };
}

/** The carry-overs by name: one entry per name; the first by plugin name wins, a duplicate is reported. */
export const RestoreCarryOvers = backupPlugin.registry<
	readonly RestoreCarryOver[],
	ReadonlyMap<string, TableItem<RestoreCarryOver>>
>("restore-carry-overs", { version: 1 });

/**
 * Whether carry-over `name`'s record still waits in data directory `dataDir`'s carry-over file (read without opening
 * any record): what a plugin's own first requests after a restore's restart wait on, until its record applied (the
 * sign-in plugin's: the owner's browser reconnecting with its token from before the restore). `false` without a file,
 * or for one this plugin did not write (a trust boundary: a file on disk), which the carry-over drops.
 */
export async function carryOverPending(dataDir: string, name: string): Promise<boolean> {
	const file = await readCarryOverFile(dataDir);
	return file?.records.some((record) => record.name === name) ?? false;
}

/** One carried record: whose (the carry-over's name), when it applies, and the record's JSON sealed, chunk by chunk. */
const CarriedRecord = obj({
	name: str({ min: 1 }),
	stage: oneOf(...CARRY_OVER_STAGES),
	sealed: arr(Sealed, { min: 1 }),
});

/** The carry-over file: its format's version and the records still to apply. */
const CarryOverFile = obj({ version: oneOf(1), records: arr(CarriedRecord) });

/** The carry-over file: its format's version and the records still to apply. */
export type CarryOverFile = Static<typeof CarryOverFile>;

/**
 * Data directory `dataDir`'s carry-over file, checked against `CarryOverFile` (a trust boundary: a file on disk);
 * `undefined` when there is none or it is not one a restore wrote, which `wrong` (if given) is told with why.
 */
export async function readCarryOverFile(
	dataDir: string,
	wrong?: (why: string) => Promise<void>,
): Promise<CarryOverFile | undefined> {
	let text: string;
	try {
		text = await readFile(join(dataDir, CARRY_OVER_FILE), "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw error;
	}
	let file: unknown;
	try {
		file = JSON.parse(text);
	} catch {
		file = undefined;
	}
	const why = checkValue(CarryOverFile, file);
	// `checkValue` is no type guard: `file` has `CarryOverFile`'s shape once it passed.
	if (why === undefined) return file as CarryOverFile;
	await wrong?.(why);
	return undefined;
}
