// The backup plugin's contract for server code (`@earendil-works/pi-roam/v1/server/backup`): what a plugin carries over a
// restore (`RestoreCarryOvers`, a registry plugins contribute to). A restore replaces the new Pi whole: what its first
// start set up before "Restore from a backup?" (a provider's login, the Radius sign-in, a machine, the owner's browser
// sign-in) would be gone after the restart. Each plugin with such a step exports what it set up before the restore is
// staged, and applies it on top of the restored Pi after the restart (`carry-over.ts`).

import type { Ctx, JsonValue, PiRoamPrincipal, Schema, Static, TableItem } from "@earendil-works/pi-roam/v1";
import { type CARRY_OVER_STAGES, readCarryOverFile } from "./own.server.ts";
import { backupPlugin } from "./plugin.ts";

/** The carry-over file's name, in the staging folder and then in the data directory. */
export { CARRY_OVER_FILE } from "./own.server.ts";

/**
 * When a carried record applies after the restart, in this order: `browser` (the owner's browser sign-ins, first so the
 * owner's browser is signed in again as soon as the restored Pi is live), `vault` (the secrets plugin's key custody,
 * decided at the restore, so the rest can keep secrets), `sign-ins` (accounts and logins: Radius, model providers),
 * then `machines` (what may need a sign-in to reach). Nothing waits for anyone after the restart.
 */
export type CarryOverStage = (typeof CARRY_OVER_STAGES)[number];

/**
 * One plugin's part of a restore's carry-over (made with `restoreCarryOver`): its name (unique: what the record is
 * filed under, `<plugin>.<short>`), its stage, its record's schema, and its two halves. `exported` runs on the new Pi
 * before the restore is staged and answers what its step set up (`null`: nothing to carry); a throw refuses the restore,
 * nothing staged. The record is JSON (`null`, booleans, finite numbers, strings, arrays and plain objects of these; no
 * bytes, `undefined` or class instance) and of `schema` once through JSON: one that isn't refuses the restore at the
 * export, nothing staged, never dropped after the Pi was replaced. The record may hold secrets and has no size bound:
 * it is sealed with the new Pi's vault key and kept in the data directory, never uploaded. `apply` runs on the
 * restored Pi after the restart, once per record, given the record checked against `schema` (one that fails is
 * reported and dropped, as a damaged one is), and puts it on top of what was restored: it matches what is there first
 * (the restored model provider of the same type and account, the host at the same address) and changes that, adding
 * only what has no match, so it may run again after a crash with the same result. A throw leaves the record for the
 * next try; a record waits until its carry-over is contributed, and the records after it with it. `refreshed`
 * (optional) is for a record the restore's own pull can make stale (a refreshing token): it runs on the new Pi once the
 * pull is done, for a carry-over that exported a record, and its record, checked as the export's, replaces the exported
 * one (`null`: the exported one stays); the export still runs first, before the pull. A throw refuses the restore,
 * nothing marked. `finish` (optional) is cleanup that must wait for every other record (the vault's: the new Pi's key,
 * which opens every record, removed once unused), once every carried record applied (`CarryOverFinish`).
 */
export type RestoreCarryOver<S extends Schema = Schema> = {
	readonly name: string;
	readonly stage: CarryOverStage;
	readonly schema: S;
	exported(ctx: Ctx<PiRoamPrincipal>): Promise<Static<S> | null>;
	refreshed?(ctx: Ctx<PiRoamPrincipal>): Promise<Static<S> | null>;
	apply(record: Static<S>, ctx: Ctx<PiRoamPrincipal>): Promise<void>;
	readonly finish?: CarryOverFinish<S>;
};

/**
 * A carry-over's cleanup, in two steps so that it survives a crash and a throw. Once every carried record applied, each
 * finishing record is opened and `checkpoint` answers what its cleanup needs, with no secret in it: the checkpoints
 * replace the records in the carry-over file in one durable write, so none needs the key that opened them again. Then
 * `run` runs each, in reverse stage order, each checkpoint leaving the file once it ran: a throw or a crash runs it
 * again at the next pass, so `run` gives the same result run again.
 */
export type CarryOverFinish<S extends Schema = Schema> = {
	checkpoint(record: Static<S>, ctx: Ctx<PiRoamPrincipal>): Promise<JsonValue>;
	run(checkpoint: JsonValue, ctx: Ctx<PiRoamPrincipal>): Promise<void>;
};

/** A carry-over whose record has `schema`'s shape, as the registry takes it (see `RestoreCarryOver`). */
export function restoreCarryOver<S extends Schema>(
	schema: S,
	parts: Omit<RestoreCarryOver<S>, "schema">,
): RestoreCarryOver {
	return { ...parts, schema };
}

/**
 * The carry-overs by name: one entry per name; the first by plugin name (within a contribution, the first) wins, a
 * duplicate is reported. An invalid filing is reported and kept under a key of its own, so a restore refuses it.
 */
export const RestoreCarryOvers = backupPlugin.registry<
	readonly RestoreCarryOver[],
	ReadonlyMap<string, TableItem<RestoreCarryOver>>
>("restore-carry-overs", { version: 1 });

/**
 * Whether carry-over `name`'s record still waits in data directory `dataDir`'s carry-over file (read without opening
 * any record): what a plugin's own first requests after a restore's restart wait on, until its record applied (the
 * sign-in plugin's: the owner's browser reconnecting with its token from before the restore; one applied and waiting
 * only for its `finish` waits no more). `false` without a file, or for one this plugin did not write (a trust
 * boundary: a file on disk), which the carry-over drops.
 */
export async function carryOverPending(dataDir: string, name: string): Promise<boolean> {
	const file = await readCarryOverFile(dataDir);
	return file?.records.some((record) => record.name === name && record.applied !== true) ?? false;
}
