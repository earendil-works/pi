// A restore's carry-over (`RestoreCarryOvers`, the registry in `contract.server.ts`): what the new Pi's first start set
// up comes back on top of the restored Pi. As the restore's first step, before it pulls anything, every contributed
// carry-over exports its record (JSON of its schema, or the restore is refused: `carriedJson`), sealed with the new
// Pi's vault key in chunks of at most one secret's size (`Secrets.seal`, `exportCarryOver`); once the old Pi is pulled
// into the staging folder, the records go into one file there (`stageCarryOver`); the base's start moves it into the
// data directory with the restored stores. Once live, the restored Pi applies each record in stage order
// (`applyCarryOver`), opened with that same key, which lives outside the data directory and so survived the restore
// (`Secrets.unseal`), checked against its carry-over's schema, and drops it from the file once applied; a record whose
// carry-over cleans up after the rest (`finish`) stays marked applied until every record applied, then is replaced by
// its cleanup's checkpoint, which leaves the file once its cleanup ran. The file goes with the last entry; each write
// of it is durable (the folder synced too), so a cleanup's checkpoint is on disk before its cleanup runs. A record that
// can't be opened for good (damaged) or fails its schema is reported and dropped; one whose key isn't here yet stays
// for the next pass. A restore cut off leaves the file unmarked in the staging folder, dropped with the rest. The file
// is never uploaded: a server's backup sends its stores only.

import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
	type ComposeContext,
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	type JsonValue,
	keyedEntries,
	type PiRoamPrincipal,
	type Reference,
	type RegistryTable,
	reportError,
	type TableItem,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { MAX_SECRET_VALUE_BYTES, type Sealed, Secrets, valueDamaged } from "@earendil-works/pi-roam/v1/server/secrets";
import { CARRY_OVER_FILE, type RestoreCarryOver, RestoreCarryOvers } from "./contract.server.ts";
import { CARRY_OVER_STAGES, CarriedFiling, CarryOverFile, readCarryOverFile } from "./own.server.ts";
import { backupPlugin } from "./plugin.ts";

/** One carried record: whose, when it applies, its JSON sealed, and whether it applied (`CarryOverFile`'s). */
type CarriedRecord = CarryOverFile["records"][number];

/** A cleanup still to run: whose, and its checkpoint (`CarryOverFile`'s). */
type Cleanup = NonNullable<CarryOverFile["cleanups"]>[number];

/** Serves `RestoreCarryOvers` on `host`, and applies a carried file once the restored Pi is live. */
export function serveCarryOvers(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RestoreCarryOvers, {
		compose: (table, { report }) => carryOversByName(table, report),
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
 * The contributed carry-overs by name (one plugin may contribute several): the first by plugin name wins a name, a
 * duplicate reported, also within one contribution (its first kept). A carry-over whose filing is invalid (its name
 * missing or empty, its stage none of `CARRY_OVER_STAGES`) is reported and kept under a key of its own, never its name,
 * so the restore's preflight (`exportCarryOver`) still finds it and refuses the restore.
 */
export function carryOversByName(
	table: RegistryTable<readonly RestoreCarryOver[]>,
	report: ComposeContext["report"],
): ReadonlyMap<string, TableItem<RestoreCarryOver>> {
	let invalid = 0;
	const filed = table.map((contribution) => {
		const byName: Record<string, RestoreCarryOver> = {};
		for (const carryOver of contribution.value) {
			const plugins = [contribution.plugin];
			if (!validFiling(carryOver.name, carryOver)) {
				report({ message: "a carry-over with an invalid name or stage is contributed", plugins });
				// Its own key, which its name never matches (`validFiling`): the preflight refuses it.
				byName[`\0invalid ${invalid++}`] = carryOver;
			} else if (Object.hasOwn(byName, carryOver.name)) {
				report({ message: `carry-over "${carryOver.name}" is contributed twice in one contribution`, plugins });
			} else {
				byName[carryOver.name] = carryOver;
			}
		}
		return { ...contribution, value: byName };
	});
	return keyedEntries(filed, (byName) => byName, report);
}

/** Whether carry-over `carryOver`, keyed `name`, files as the restored Pi reads: its own name, valid, and its stage. */
function validFiling(name: string, carryOver: RestoreCarryOver): boolean {
	return carryOver.name === name && checkValue(CarriedFiling, { name, stage: carryOver.stage }) === undefined;
}

/**
 * Exports every carry-over's record on the new Pi, each sealed: the restore's first step, before anything is pulled
 * (`undefined`: nothing to carry). A carry-over that throws refuses the restore, nothing staged yet; so does a file the
 * restored Pi would not read (a carry-over's name empty, its stage none of `CARRY_OVER_STAGES`).
 */
export async function exportCarryOver(
	carryOvers: ReadonlyMap<string, TableItem<RestoreCarryOver>>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<CarryOverFile | undefined> {
	const records: CarriedRecord[] = [];
	// Held only once there is something to seal: a Pi with nothing to carry needs no vault.
	let secrets: Reference<typeof Secrets> | undefined;
	// Every filing checked before any carry-over exports or anything is sealed: the restored Pi drops a file it would
	// not read, whole.
	for (const [name, { value: carryOver, plugin }] of carryOvers) {
		if (!validFiling(name, carryOver)) {
			throw new Error(`backup: plugin ${plugin} contributed a carry-over with an invalid name or stage`);
		}
	}
	for (const [name, { value: carryOver }] of carryOvers) {
		const record = await carryOver.exported(ctx);
		if (record === null) continue;
		secrets ??= await ctx.get(Secrets, {});
		records.push(await sealedRecord(name, carryOver, record, secrets, ctx));
	}
	return records.length > 0 ? checkedFile(records) : undefined;
}

/**
 * Exported carry-over `file` with each record whose carry-over has `refreshed` read again, once the restore's pull is
 * done (a refreshing token the pull may have made stale): its record, checked and sealed as the export's, replaces the
 * exported one; `null` keeps that. A carry-over that throws refuses the restore, nothing staged yet.
 */
export async function refreshCarryOver(
	carryOvers: ReadonlyMap<string, TableItem<RestoreCarryOver>>,
	file: CarryOverFile | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<CarryOverFile | undefined> {
	if (file === undefined) return undefined;
	const records: CarriedRecord[] = [];
	// Held only once a record is read again.
	let secrets: Reference<typeof Secrets> | undefined;
	for (const exported of file.records) {
		const carryOver = carryOvers.get(exported.name)?.value;
		const record = carryOver?.refreshed === undefined ? null : await carryOver.refreshed(ctx);
		if (carryOver === undefined || record === null) {
			records.push(exported);
			continue;
		}
		secrets ??= await ctx.get(Secrets, {});
		records.push(await sealedRecord(exported.name, carryOver, record, secrets, ctx));
	}
	return checkedFile(records);
}

/** Carry-over `name`'s `record` as the file carries it: checked (`carriedJson`), its JSON sealed with `secrets`. */
async function sealedRecord(
	name: string,
	carryOver: RestoreCarryOver,
	record: unknown,
	secrets: Reference<typeof Secrets>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<CarriedRecord> {
	const value = new TextEncoder().encode(carriedJson(name, carryOver, record));
	try {
		// One secret holds at most `MAX_SECRET_VALUE_BYTES`: a larger record is sealed in chunks of that size.
		const sealed: Sealed[] = [];
		for (let at = 0; at < value.byteLength; at += MAX_SECRET_VALUE_BYTES) {
			sealed.push(await secrets.seal({ value: value.subarray(at, at + MAX_SECRET_VALUE_BYTES) }, ctx));
		}
		return { name, stage: carryOver.stage, sealed };
	} finally {
		value.fill(0);
	}
}

/** The carry-over file of `records`, thrown for one the restored Pi would not read (`readCarryOverFile`) and drop. */
function checkedFile(records: CarriedRecord[]): CarryOverFile {
	const file: CarryOverFile = { version: 1, records };
	if (checkValue(CarryOverFile, file) !== undefined) {
		throw new Error("backup: the carry-over file would not be one the restored Pi reads");
	}
	return file;
}

/**
 * `record`'s JSON, as carry-over `name` exported it: thrown (refusing the restore, nothing staged) for one the file
 * can't carry, so the restored Pi never drops it, or the whole file, after the Pi was replaced. The record must be JSON:
 * `null`, booleans, finite numbers, strings, arrays and plain objects of these (an `undefined` property is left out,
 * as JSON does), and of `carryOver`'s schema once through JSON, as the restored Pi checks it. The error names the
 * carry-over and a fixed reason, never where in the record: its keys may be secrets too.
 */
function carriedJson(name: string, carryOver: RestoreCarryOver, record: unknown): string {
	const wrong = notJson(record);
	if (wrong !== undefined) throw new Error(`backup: carry-over ${name} exported a record that is not JSON (${wrong})`);
	const text = JSON.stringify(record);
	if (checkValue(carryOver.schema, JSON.parse(text)) !== undefined) {
		throw new Error(`backup: carry-over ${name} exported a record not of its schema`);
	}
	return text;
}

/** What in `value` JSON can't carry, by a fixed reason; `undefined` for JSON. */
function notJson(value: unknown): string | undefined {
	if (value === null || typeof value === "string" || typeof value === "boolean") return undefined;
	if (typeof value === "number") return Number.isFinite(value) ? undefined : "a non-finite number";
	if (typeof value !== "object") return `a value of type ${typeof value}`;
	if (Array.isArray(value)) {
		for (const item of value) {
			const wrong = notJson(item);
			if (wrong !== undefined) return wrong;
		}
		return undefined;
	}
	const prototype = Object.getPrototypeOf(value);
	if (prototype !== Object.prototype && prototype !== null) return "an object that is not plain";
	for (const item of Object.values(value)) {
		if (item === undefined) continue;
		const wrong = notJson(item);
		if (wrong !== undefined) return wrong;
	}
	return undefined;
}

/** Writes the exported carry-over `file` into staging folder `staged`, once the restore pulled the old Pi there. */
export async function stageCarryOver(staged: string, file: CarryOverFile | undefined): Promise<void> {
	if (file !== undefined) await writeCarried(join(staged, CARRY_OVER_FILE), file);
}

/**
 * Applies the carried records in data directory `dataDir`, stage by stage, then finishes them (`finish`). A record whose
 * carry-over is not contributed (yet) stops the pass, kept with the ones after it until the carry-overs change: a later
 * stage never applies before an earlier one. One whose apply throws stops it too, for the next; so does one whose key
 * isn't here (`key-missing`: a key may still be copied over). One damaged (`item-unreadable`, not JSON) or not of its
 * carry-over's schema is reported and dropped: no pass would apply it.
 */
export async function applyCarryOver(
	dataDir: string,
	carryOvers: ReadonlyMap<string, TableItem<RestoreCarryOver>>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const file = await readCarried(dataDir, ctx);
	if (file === undefined) return;
	const sorted = [...file.records].sort(
		(a, b) => CARRY_OVER_STAGES.indexOf(a.stage) - CARRY_OVER_STAGES.indexOf(b.stage),
	);
	// Held once the first record can apply: a pass waiting for its carry-over opens nothing.
	let secrets: Reference<typeof Secrets> | undefined;
	const pass: Pass = {
		path: join(dataDir, CARRY_OVER_FILE),
		left: sorted,
		cleanups: file.cleanups ?? [],
		open: async (record, carryOver) => {
			secrets ??= await ctx.get(Secrets, {});
			return opened(record, carryOver, secrets, ctx);
		},
	};
	if (!(await applyRecords(pass, carryOvers, ctx))) return;
	if (await checkpointRecords(pass, carryOvers, ctx)) await runCleanups(pass, carryOvers, ctx);
}

/**
 * One pass over the carry-over file: where it is, the records still in it in stage order, the cleanups still to run,
 * and how a record is opened (`undefined`: damaged or not of its carry-over's schema, reported).
 */
type Pass = {
	readonly path: string;
	left: readonly CarriedRecord[];
	cleanups: readonly Cleanup[];
	readonly open: (
		record: CarriedRecord,
		carryOver: RestoreCarryOver,
	) => Promise<{ readonly record: unknown } | undefined>;
};

/**
 * Applies `pass`'s records not applied yet, in order; each leaves the file once applied (the file with the last), or
 * stays marked applied when its carry-over finishes later; a damaged one leaves it unapplied. Whether every record is
 * applied now.
 */
async function applyRecords(
	pass: Pass,
	carryOvers: ReadonlyMap<string, TableItem<RestoreCarryOver>>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	for (const record of pass.left) {
		if (record.applied === true) continue;
		const carryOver = carryOvers.get(record.name)?.value;
		if (carryOver === undefined) return false;
		const value = await pass.open(record, carryOver);
		if (value !== undefined) await carryOver.apply(value.record, ctx);
		await keep(
			pass,
			value === undefined || carryOver.finish === undefined
				? pass.left.filter((each) => each.name !== record.name)
				: pass.left.map((each) => (each.name === record.name ? { ...each, applied: true } : each)),
			pass.cleanups,
		);
	}
	return true;
}

/**
 * Replaces `pass`'s records, all applied, by their cleanups' checkpoints, in reverse stage order (the vault's last: it
 * removes the key the others are sealed with), in one write: every record is opened before any cleanup runs. Whether
 * every record's carry-over is contributed (else they wait for the carry-overs to change).
 */
async function checkpointRecords(
	pass: Pass,
	carryOvers: ReadonlyMap<string, TableItem<RestoreCarryOver>>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	if (pass.left.length === 0) return true;
	const cleanups: Cleanup[] = [];
	for (const record of [...pass.left].reverse()) {
		const carryOver = carryOvers.get(record.name)?.value;
		// Not contributed (yet): wait.
		if (carryOver === undefined) return false;
		// Contributed without `finish`: a reload of its plugin since it applied dropped its cleanup, so there is none to
		// run. One damaged since is reported and dropped.
		const value = carryOver.finish === undefined ? undefined : await pass.open(record, carryOver);
		if (carryOver.finish === undefined || value === undefined) continue;
		cleanups.push({ name: record.name, checkpoint: await carryOver.finish.checkpoint(value.record, ctx) });
	}
	await keep(pass, [], [...pass.cleanups, ...cleanups]);
	return true;
}

/** Runs `pass`'s cleanups in order, each leaving the file once it ran (the file with the last). */
async function runCleanups(
	pass: Pass,
	carryOvers: ReadonlyMap<string, TableItem<RestoreCarryOver>>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	for (const cleanup of pass.cleanups) {
		const carryOver = carryOvers.get(cleanup.name)?.value;
		if (carryOver === undefined) return;
		// Contributed without `finish`: a reload of its plugin dropped its cleanup. The checkpoint was read from the file's
		// JSON, so it is JSON.
		await carryOver.finish?.run(cleanup.checkpoint as JsonValue, ctx);
		await keep(
			pass,
			[],
			pass.cleanups.filter((each) => each !== cleanup),
		);
	}
}

/** Keeps `records` and `cleanups` as `pass`'s file: written, or the file removed once nothing is left; durably. */
async function keep(pass: Pass, records: readonly CarriedRecord[], cleanups: readonly Cleanup[]): Promise<void> {
	pass.left = records;
	pass.cleanups = cleanups;
	if (records.length === 0 && cleanups.length === 0) {
		await rm(pass.path, { force: true });
		await syncFolder(dirname(pass.path));
		return;
	}
	await writeCarried(pass.path, {
		version: 1,
		records: [...records],
		...(cleanups.length === 0 ? {} : { cleanups: [...cleanups] }),
	});
}

/**
 * A carried record's value, opened with the key that sealed it and checked against `carryOver`'s schema; `undefined`
 * for one that is damaged or not of that schema, reported. Any other refusal (its key not here) passes on.
 */
async function opened(
	record: CarriedRecord,
	carryOver: RestoreCarryOver,
	secrets: Reference<typeof Secrets>,
	ctx: Ctx<PiRoamPrincipal>,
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
	// The file is a trust boundary: the record is checked once here, for every carry-over. Reported by a fixed reason:
	// the check's names where in the record, and its keys may be secrets.
	if (checkValue(carryOver.schema, value) === undefined) return { record: value };
	const why = "its record is not of its carry-over's schema";
	reportError(`backup: the carried record ${record.name} is not its carry-over's; it is dropped`, why, ctx);
	return undefined;
}

/**
 * Data directory `dataDir`'s carry-over file; `undefined` when there is none. One this code did not write (a trust
 * boundary: a file on disk) is dropped and reported: its records can't be applied.
 */
async function readCarried(dataDir: string, ctx: Ctx<PiRoamPrincipal>): Promise<CarryOverFile | undefined> {
	return await readCarryOverFile(dataDir, async () => {
		// By a fixed reason: the check names where in the file, and a file on disk may name anything.
		const why = "it is not JSON of the carry-over file's format";
		reportError("backup: the carry-over file is not one a restore wrote; it is dropped", why, ctx);
		await rm(join(dataDir, CARRY_OVER_FILE), { force: true });
	});
}

/**
 * Writes `file` to `path` private (0600) in one durable step: a temporary file of the same folder, flushed, then
 * renamed, the folder synced. Any failure removes the temporary file and leaves what `path` held.
 */
async function writeCarried(path: string, file: CarryOverFile): Promise<void> {
	const temporary = `${path}.${randomBytes(6).toString("hex")}.tmp`;
	const handle = await open(temporary, "wx", 0o600);
	try {
		try {
			await handle.writeFile(JSON.stringify(file));
			await handle.sync();
		} finally {
			await handle.close();
		}
		await rename(temporary, path);
	} catch (error) {
		await rm(temporary, { force: true });
		throw error;
	}
	await syncFolder(dirname(path));
}

/** Makes folder `path`'s entries durable: a rename or a removal in it survives a power loss. */
async function syncFolder(path: string): Promise<void> {
	// Windows has no fsync of a folder (Node's fails there); its file system's journal keeps the entry.
	if (process.platform === "win32") return;
	const folder = await open(path, constants.O_RDONLY | constants.O_DIRECTORY);
	try {
		await folder.sync();
	} finally {
		await folder.close();
	}
}
