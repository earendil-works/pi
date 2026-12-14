// A restore's carry-over (`RestoreCarryOvers`, the registry in `contract.server.ts`): what the new Pi's first start set
// up comes back on top of the restored Pi. As the restore's first step, before it pulls anything, every contributed
// carry-over exports its record, sealed with the new Pi's vault key (`Secrets.seal`, `exportCarryOver`); once the old
// Pi is pulled into the staging folder, the records go into one file there (`stageCarryOver`); the base's start moves it into the data directory with the restored stores. Once live, the
// restored Pi applies each record in stage order (`applyCarryOver`), opened with that same key, which lives outside the
// data directory and so survived the restore (`Secrets.unseal`), and drops it from the file once applied; the file goes
// with the last one. A restore cut off leaves the file unmarked in the staging folder, dropped with the rest. The file
// is never uploaded: a server's backup sends its stores only.

import { randomBytes } from "node:crypto";
import { open, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import {
	arr,
	type Context,
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	type JsonValue,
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
import { Sealed, Secrets } from "@earendil-works/p4/v1/server/secrets";
import { CARRY_OVER_STAGES, type RestoreCarryOver, RestoreCarryOvers } from "./contract.server.ts";
import { backupPlugin } from "./plugin.ts";

/** The carry-over file's name, in the staging folder and then in the data directory. */
export const CARRY_OVER_FILE = "restore-carry-over.json";

/** One carried record: whose (the carry-over's name), when it applies, and the record sealed. */
const CarriedRecord = obj({ name: str({ min: 1 }), stage: oneOf(...CARRY_OVER_STAGES), sealed: Sealed });

/** The carry-over file: its format's version and the records still to apply. */
const CarryOverFile = obj({ version: oneOf(1), records: arr(CarriedRecord) });

/** The carry-over file: its format's version and the records still to apply. */
export type CarryOverFile = Static<typeof CarryOverFile>;

/** Serves `RestoreCarryOvers` on `host`, and applies a carried file once the restored Pi is live. */
export function serveCarryOvers(host: FacetHost<P4Principal>): void {
	host.serve(RestoreCarryOvers, {
		compose: (table, { report }) => keyedEntries(table, (entries) => byName(entries), report),
	});
	contribute(host, backupPlugin.id("carry-over"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const carryOvers = self.registry(RestoreCarryOvers);
		// At the start and at each change of the carry-overs (plugins contribute theirs as their objects go live, also
		// after this one); a record whose apply throws stays in the file, and the pass runs again after the backoff.
		self.on(carryOvers, ({ value }, ctx) => applyCarryOver(runtime.value.dataDir, value, ctx));
		return {};
	});
}

/** A contribution's carry-overs by name (one plugin may contribute several). */
function byName(entries: readonly RestoreCarryOver[]): Record<string, RestoreCarryOver> {
	return Object.fromEntries(entries.map((entry) => [entry.name, entry]));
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
			records.push({ name, stage: carryOver.stage, sealed: await secrets.seal({ value }, ctx) });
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
 * too, for the next.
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
		await carryOver.apply(await opened(record, secrets, ctx), ctx);
		left = rest;
		if (left.length > 0) await writeCarried(path, { version: 1, records: left });
		else await rm(path, { force: true });
	}
}

/** A carried record's value, opened with the key that sealed it. */
async function opened(
	record: Static<typeof CarriedRecord>,
	secrets: Reference<typeof Secrets>,
	context: Context,
): Promise<JsonValue> {
	const bytes = await secrets.unseal({ sealed: record.sealed }, context);
	try {
		// What `stageCarryOver` wrote: the carry-over's own record, checked by its `apply`.
		return JSON.parse(new TextDecoder().decode(bytes)) as JsonValue;
	} finally {
		bytes.fill(0);
	}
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
