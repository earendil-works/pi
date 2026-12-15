// The backup plugin's own names for its server facet, which its server code shares: not its public API (its contract
// files), so no other plugin imports them.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { arr, checkValue, obj, oneOf, type Static, str } from "@earendil-works/p4/v1";
import { Sealed } from "@earendil-works/p4/v1/server/secrets";

/** The carry-over file's name, in the staging folder and then in the data directory (the contract re-exports it). */
export const CARRY_OVER_FILE = "restore-carry-over.json";

/** Every `CarryOverStage` (the contract's, defined from this list), in the order they apply. */
export const CARRY_OVER_STAGES = ["browser", "vault", "sign-ins", "machines"] as const;

/** The properties of a carried record's filing (`CarriedFiling`). */
const FILING = { name: str({ min: 1 }), stage: oneOf(...CARRY_OVER_STAGES) };

/** A carried record's filing: whose (its carry-over's name) and when it applies. */
export const CarriedFiling = obj(FILING);

/** One carried record: its filing and the record's JSON sealed, chunk by chunk. */
const CarriedRecord = obj({ ...FILING, sealed: arr(Sealed, { min: 1 }) });

/** The carry-over file: its format's version and the records still to apply. */
export const CarryOverFile = obj({ version: oneOf(1), records: arr(CarriedRecord) });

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
