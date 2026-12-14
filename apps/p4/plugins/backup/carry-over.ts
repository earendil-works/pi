// A restore's carry-over (`RestoreCarryOvers`, the registry in `contract.server.ts`): what the new Pi's first start set
// up comes back on top of the restored Pi. As the restore's first step, before it pulls anything, every contributed
// carry-over exports its record, sealed with the new Pi's vault key in chunks of at most one secret's size
// (`Secrets.seal`, `exportCarryOver`); once the old Pi is pulled into the staging folder, the records go into one file
// there (`stageCarryOver`); the base's start moves it into the data directory with the restored stores. Once live, the
// restored Pi applies each record in stage order (`applyCarryOver`), opened with that same key, which lives outside the
// data directory and so survived the restore (`Secrets.unseal`), checked against its carry-over's schema, and drops it
// from the file once applied; the file goes with the last one. A record that can't be opened for good (damaged) or
// fails its schema is reported and dropped; one whose key isn't here yet stays for the next pass. A restore cut off
// leaves the file unmarked in the staging folder, dropped with the rest. The file is never uploaded: a server's backup
// sends its stores only.

import { randomBytes } from "node:crypto";
import { open, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import {
	arr,
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	keyedEntries,
	obj,
	oneOf,
	type P4Principal,
	type Reference,
	reportError,
	type Static,
	str,
	type TableItem,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { MAX_SECRET_VALUE_BYTES, Sealed, Secrets, valueDamaged } from "@earendil-works/p4/v1/server/secrets";
import { CARRY_OVER_FILE, CARRY_OVER_STAGES, type RestoreCarryOver, RestoreCarryOvers } from "./contract.server.ts";

export { CARRY_OVER_FILE };

import { backupPlugin } from "./plugin.ts";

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

/** Serves `RestoreCarryOvers` on `host`, and applies a carried file once the restored Pi is live. */
export function serveCarryOvers(host: FacetHost<P4Principal>): void {
	host.serve(RestoreCarryOvers, {
		// By name: one plugin may contribute several.
		compose: (table, { report }) =>
			keyedEntries(table, (entries) => Object.fromEntries(entries.map((entry) => [entry.name, entry])), report),
	});
	contribute(host, backupPlugin.id("carry-over"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const carryOvers = self.registry(RestoreCarryOvers);
		// At the start and at each change of the carry-overs (plugins contribute theirs as their objects go live, also
		// after this one); a record whose apply throws stays in the file, and the pass runs again after the backoff.
		self.on(carryOvers, ({ value }, ctx) => applyCarryOver(runtime.value.dataDir, value, ctx));
	});
}

/**
 * Exports every carry-over's record on the new Pi, each sealed: the restore's first step, before anything is pulled
 * (`undefined`: nothing to carry). A carry-over that throws refuses the restore, nothing staged yet.
 */
export async function exportCarryOver(
	carryOvers: ReadonlyMap<string, TableItem<RestoreCarryOver>>,
	ctx: Ctx<P4Principal>,
): Promise<CarryOverFile | undefined> {
	const records: Static<typeof CarriedRecord>[] = [];
	// Held only once there is something to seal: a Pi with nothing to carry needs no vault.
	let secrets: Reference<typeof Secrets> | undefined;
	for (const [name, { value: carryOver }] of carryOvers) {
		const record = await carryOver.exported(ctx);
		if (record === null) continue;
		const value = new TextEncoder().encode(JSON.stringify(record));
		try {
			secrets ??= await ctx.get(Secrets, {});
			// One secret holds at most `MAX_SECRET_VALUE_BYTES`: a larger record is sealed in chunks of that size.
			const sealed: Sealed[] = [];
			for (let at = 0; at < value.byteLength; at += MAX_SECRET_VALUE_BYTES) {
				sealed.push(await secrets.seal({ value: value.subarray(at, at + MAX_SECRET_VALUE_BYTES) }, ctx));
			}
			records.push({ name, stage: carryOver.stage, sealed });
		} finally {
			value.fill(0);
		}
	}
	return records.length > 0 ? { version: 1, records } : undefined;
}

/** Writes the exported carry-over `file` into staging folder `staged`, once the restore pulled the old Pi there. */
export async function stageCarryOver(staged: string, file: CarryOverFile | undefined): Promise<void> {
	if (file !== undefined) await writeCarried(join(staged, CARRY_OVER_FILE), file);
}

/**
 * Applies the carried records in data directory `dataDir`, stage by stage, each dropped from the file once applied (the
 * file with the last one). A record whose carry-over is not contributed (yet) stops the pass, kept with the ones after
 * it until the carry-overs change: a later stage never applies before an earlier one. One whose apply throws stops it
 * too, for the next; so does one whose key isn't here (`key-missing`: a key may still be copied over). One damaged
 * (`item-unreadable`, not JSON) or not of its carry-over's schema is reported and dropped: no pass would apply it.
 */
export async function applyCarryOver(
	dataDir: string,
	carryOvers: ReadonlyMap<string, TableItem<RestoreCarryOver>>,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	const path = join(dataDir, CARRY_OVER_FILE);
	const file = await readCarried(path, ctx);
	if (file === undefined) return;
	let left = [...file.records].sort((a, b) => CARRY_OVER_STAGES.indexOf(a.stage) - CARRY_OVER_STAGES.indexOf(b.stage));
	// Held once the first record can apply: a pass waiting for its carry-over opens nothing.
	let secrets: Reference<typeof Secrets> | undefined;
	while (left.length > 0) {
		const [record, ...rest] = left as [Static<typeof CarriedRecord>, ...Static<typeof CarriedRecord>[]];
		const carryOver = carryOvers.get(record.name)?.value;
		if (carryOver === undefined) return;
		secrets ??= await ctx.get(Secrets, {});
		const value = await opened(record, carryOver, secrets, ctx);
		if (value !== undefined) await carryOver.apply(value.record, ctx);
		left = rest;
		if (left.length > 0) await writeCarried(path, { version: 1, records: left });
		else await rm(path, { force: true });
	}
}

/**
 * A carried record's value, opened with the key that sealed it and checked against `carryOver`'s schema; `undefined`
 * for one that is damaged or not of that schema, reported. Any other refusal (its key not here) passes on.
 */
async function opened(
	record: Static<typeof CarriedRecord>,
	carryOver: RestoreCarryOver,
	secrets: Reference<typeof Secrets>,
	ctx: Ctx<P4Principal>,
): Promise<{ readonly record: unknown } | undefined> {
	const chunks: Uint8Array[] = [];
	let value: unknown;
	try {
		for (const sealed of record.sealed) chunks.push(await secrets.unseal({ sealed }, ctx));
		// What `exportCarryOver` sealed: the JSON of the carry-over's record, chunk by chunk.
		value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
	} catch (error) {
		if (!(error instanceof SyntaxError || valueDamaged(error))) throw error;
		reportError(`backup: the carried record ${record.name} is damaged; it is dropped`, error, ctx);
		return undefined;
	} finally {
		for (const chunk of chunks) chunk.fill(0);
	}
	// The file is a trust boundary: the record is checked once here, for every carry-over.
	const wrong = checkValue(carryOver.schema, value);
	if (wrong === undefined) return { record: value };
	reportError(`backup: the carried record ${record.name} is not its carry-over's; it is dropped`, wrong, ctx);
	return undefined;
}

/**
 * The carry-over file at `path`; `undefined` when there is none. One this code did not write (a trust boundary: a file
 * on disk) is dropped and reported: its records can't be applied.
 */
async function readCarried(path: string, ctx: Ctx<P4Principal>): Promise<CarryOverFile | undefined> {
	let text: string;
	try {
		text = await readFile(path, "utf8");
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
	const wrong = checkValue(CarryOverFile, file);
	if (wrong === undefined) return file as CarryOverFile;
	reportError("backup: the carry-over file is not one a restore wrote; it is dropped", wrong, ctx);
	await rm(path, { force: true });
	return undefined;
}

/** Writes `file` to `path` private (0600) in one step: a temporary file of the same folder, flushed, then renamed. */
async function writeCarried(path: string, file: CarryOverFile): Promise<void> {
	const temporary = `${path}.${randomBytes(6).toString("hex")}.tmp`;
	const handle = await open(temporary, "wx", 0o600);
	try {
		await handle.writeFile(JSON.stringify(file));
		await handle.sync();
	} finally {
		await handle.close();
	}
	await rename(temporary, path).catch(async (error: unknown) => {
		await rm(temporary, { force: true });
		throw error;
	});
}
