// The backup plugin's contract for server code (`@earendil-works/p4/v1/server/backup`): what a plugin carries over a
// restore (`RestoreCarryOvers`, a registry plugins contribute to). A restore replaces the new Pi whole: what its first
// start set up before "Restore from a backup?" (a provider's login, the Radius sign-in, a machine, the owner's browser
// sign-in) would be gone after the restart. Each plugin with such a step exports what it set up before the restore is
// staged, and applies it on top of the restored Pi after the restart (`carry-over.ts`).

import type { Ctx, JsonValue, P4Principal, TableItem } from "@earendil-works/p4/v1";
import { backupPlugin } from "./plugin.ts";

/**
 * When a carried record applies after the restart, in this order: `browser` (the owner's browser sign-in, which keeps
 * no secret: the browser is signed in from its first reconnect to the restored Pi), `vault` (the secrets plugin's key
 * custody, decided at the restore, so the rest can keep secrets), `sign-ins` (accounts and logins: Radius, model
 * providers), then `machines` (what may need a sign-in to reach). Nothing waits for anyone after the restart.
 */
export const CARRY_OVER_STAGES = ["browser", "vault", "sign-ins", "machines"] as const;

/** When a carried record applies after the restart (`CARRY_OVER_STAGES`). */
export type CarryOverStage = (typeof CARRY_OVER_STAGES)[number];

/**
 * One plugin's part of a restore's carry-over: its name (unique: what the record is filed under, `<plugin>.<short>`),
 * its stage, and its two halves. `exported` runs on the new Pi before the restore is staged and answers what its step
 * set up (`null`: nothing to carry); a throw refuses the restore, nothing staged. The record may hold secrets: it is
 * sealed with the new Pi's vault key and kept in the data directory, never uploaded. `apply` runs on the restored Pi
 * after the restart, once per record, and puts it on top of what was restored: it matches what is there first (the
 * restored model provider of the same type and account, the host at the same address) and changes that, adding only
 * what has no match, so it may run again after a crash with the same result. A throw leaves the record for the next
 * try; a record waits until its carry-over is contributed, and the records after it with it.
 */
export type RestoreCarryOver = {
	readonly name: string;
	readonly stage: CarryOverStage;
	exported(ctx: Ctx<P4Principal>): Promise<JsonValue | null>;
	apply(record: JsonValue, ctx: Ctx<P4Principal>): Promise<void>;
	/**
	 * Cleanup that must wait for every other record (the vault's: the new Pi's key, which opens every record, removed once
	 * unused), once every carried record applied (`CarryOverFinish`).
	 */
	readonly finish?: CarryOverFinish;
};

/**
 * A carry-over's cleanup, in two steps so that it survives a crash and a throw. Once every carried record applied, each
 * finishing record is opened and `checkpoint` answers what its cleanup needs, with no secret in it: the checkpoints
 * replace the records in the carry-over file in one durable write, so none needs the key that opened them again. Then
 * `run` runs each, in reverse stage order, each checkpoint leaving the file once it ran: a throw or a crash runs it
 * again at the next pass, so `run` gives the same result run again.
 */
export type CarryOverFinish = {
	checkpoint(record: JsonValue, ctx: Ctx<P4Principal>): Promise<JsonValue>;
	run(checkpoint: JsonValue, ctx: Ctx<P4Principal>): Promise<void>;
};

/** The carry-overs by name: one entry per name; the first by plugin name wins, a duplicate is reported. */
export const RestoreCarryOvers = backupPlugin.registry<
	readonly RestoreCarryOver[],
	ReadonlyMap<string, TableItem<RestoreCarryOver>>
>("restore-carry-overs", { version: 1 });
