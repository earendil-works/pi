// A restore's carry-over (`RestoreCarryOvers`, the registry in `contract.server.ts`): what the new Pi's first start set
// up comes back on top of the restored Pi. As the restore's first step, before it pulls anything, every contributed
// carry-over exports its record (JSON of its schema, or the restore is refused: `carriedJson`), sealed with the new
// Pi's vault key in chunks of at most one secret's size (`Secrets.seal`, `exportCarryOver`); once the old Pi is pulled into the staging folder, the records go into one file
// there (`stageCarryOver`); the base's start moves it into the data directory with the restored stores. Once live, the
// restored Pi applies each record in stage order (`applyCarryOver`), opened with that same key, which lives outside the
// data directory and so survived the restore (`Secrets.unseal`), checked against its carry-over's schema, and drops it
// from the file once applied; the file goes with the last one. A record that can't be opened for good (damaged) or
// fails its schema is reported and dropped; one whose key isn't here yet stays for the next pass. A restore cut off
// leaves the file unmarked in the staging folder, dropped with the rest. The file is never uploaded: a server's backup
// sends its stores only.

import { randomBytes } from "node:crypto";
import { open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import {
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	keyedEntries,
	type P4Principal,
	type Reference,
	reportError,
	type TableItem,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { MAX_SECRET_VALUE_BYTES, type Sealed, Secrets, valueDamaged } from "@earendil-works/p4/v1/server/secrets";
import {
	CARRY_OVER_FILE,
	CARRY_OVER_STAGES,
	type CarryOverFile,
	type RestoreCarryOver,
	RestoreCarryOvers,
	readCarryOverFile,
} from "./contract.server.ts";
import { backupPlugin } from "./plugin.ts";

/** One carried record: whose, when it applies, and its JSON sealed (`CarryOverFile`'s). */
type CarriedRecord = CarryOverFile["records"][number];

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
	const records: CarriedRecord[] = [];
	// Held only once there is something to seal: a Pi with nothing to carry needs no vault.
	let secrets: Reference<typeof Secrets> | undefined;
	for (const [name, { value: carryOver }] of carryOvers) {
		const record = await carryOver.exported(ctx);
		if (record === null) continue;
		const value = new TextEncoder().encode(carriedJson(name, carryOver, record));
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

/**
 * `record`'s JSON, as carry-over `name` exported it: thrown (refusing the restore, nothing staged) for one the file
 * can't carry, so the restored Pi never drops it, or the whole file, after the Pi was replaced. The record must be JSON:
 * `null`, booleans, finite numbers, strings, arrays and plain objects of these (an `undefined` property is left out,
 * as JSON does), and of `carryOver`'s schema once through JSON, as the restored Pi checks it.
 */
function carriedJson(name: string, carryOver: RestoreCarryOver, record: unknown): string {
	const wrong = notJson(record, "");
	if (wrong !== undefined) throw new Error(`backup: carry-over ${name} exported a record that is not JSON (${wrong})`);
	const text = JSON.stringify(record);
	const why = checkValue(carryOver.schema, JSON.parse(text));
	if (why !== undefined) throw new Error(`backup: carry-over ${name} exported a record not of its schema (${why})`);
	return text;
}

/** Where in `value` (a JSON Pointer under `at`) something JSON can't carry is, and what; `undefined` for JSON. */
function notJson(value: unknown, at: string): string | undefined {
	if (value === null || typeof value === "string" || typeof value === "boolean") return undefined;
	if (typeof value === "number") return Number.isFinite(value) ? undefined : `${at || "/"}: a non-finite number`;
	if (typeof value !== "object") return `${at || "/"}: ${typeof value}`;
	if (Array.isArray(value)) {
		for (let i = 0; i < value.length; i++) {
			const wrong = notJson(value[i], `${at}/${i}`);
			if (wrong !== undefined) return wrong;
		}
		return undefined;
	}
	const prototype = Object.getPrototypeOf(value);
	if (prototype !== Object.prototype && prototype !== null) {
		return `${at || "/"}: a ${value.constructor?.name ?? "non-plain object"}`;
	}
	for (const [key, item] of Object.entries(value)) {
		if (item === undefined) continue;
		const wrong = notJson(item, `${at}/${key}`);
		if (wrong !== undefined) return wrong;
	}
	return undefined;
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
	const file = await readCarried(dataDir, ctx);
	if (file === undefined) return;
	let left = [...file.records].sort((a, b) => CARRY_OVER_STAGES.indexOf(a.stage) - CARRY_OVER_STAGES.indexOf(b.stage));
	// Held once the first record can apply: a pass waiting for its carry-over opens nothing.
	let secrets: Reference<typeof Secrets> | undefined;
	while (left[0] !== undefined) {
		const record = left[0];
		const carryOver = carryOvers.get(record.name)?.value;
		if (carryOver === undefined) return;
		secrets ??= await ctx.get(Secrets, {});
		const value = await opened(record, carryOver, secrets, ctx);
		if (value !== undefined) await carryOver.apply(value.record, ctx);
		left = left.slice(1);
		if (left.length > 0) await writeCarried(path, { version: 1, records: left });
		else await rm(path, { force: true });
	}
}

/**
 * A carried record's value, opened with the key that sealed it and checked against `carryOver`'s schema; `undefined`
 * for one that is damaged or not of that schema, reported. Any other refusal (its key not here) passes on.
 */
async function opened(
	record: CarriedRecord,
	carryOver: RestoreCarryOver,
	secrets: Reference<typeof Secrets>,
	ctx: Ctx<P4Principal>,
): Promise<{ readonly record: unknown } | undefined> {
	const chunks: Uint8Array[] = [];
	// The chunks joined: plaintext too, cleared with them.
	let joined: Buffer | undefined;
	let value: unknown;
	try {
		for (const sealed of record.sealed) chunks.push(await secrets.unseal({ sealed }, ctx));
		joined = Buffer.alloc(chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
		let at = 0;
		for (const chunk of chunks) {
			joined.set(chunk, at);
			at += chunk.byteLength;
		}
		// What `exportCarryOver` sealed: the JSON of the carry-over's record, chunk by chunk.
		value = JSON.parse(joined.toString("utf8"));
	} catch (error) {
		if (!(error instanceof SyntaxError || valueDamaged(error))) throw error;
		// A parse error may quote the plaintext it failed on: reported by a fixed reason, never the error.
		const why = error instanceof SyntaxError ? "its opened record is not JSON" : error;
		reportError(`backup: the carried record ${record.name} is damaged; it is dropped`, why, ctx);
		return undefined;
	} finally {
		for (const chunk of chunks) chunk.fill(0);
		joined?.fill(0);
	}
	// The file is a trust boundary: the record is checked once here, for every carry-over.
	const wrong = checkValue(carryOver.schema, value);
	if (wrong === undefined) return { record: value };
	reportError(`backup: the carried record ${record.name} is not its carry-over's; it is dropped`, wrong, ctx);
	return undefined;
}

/**
 * Data directory `dataDir`'s carry-over file; `undefined` when there is none. One this code did not write (a trust
 * boundary: a file on disk) is dropped and reported: its records can't be applied.
 */
async function readCarried(dataDir: string, ctx: Ctx<P4Principal>): Promise<CarryOverFile | undefined> {
	return await readCarryOverFile(dataDir, async (why) => {
		reportError("backup: the carry-over file is not one a restore wrote; it is dropped", why, ctx);
		await rm(join(dataDir, CARRY_OVER_FILE), { force: true });
	});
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
