// A restore's carry-over (`RestoreCarryOvers`, the registry in `contract.server.ts`): what the new Pi's first start set
// up comes back on top of the restored Pi. As the restore's first step, before it pulls anything, every contributed
// carry-over exports its record, sealed with the new Pi's vault key (`Secrets.seal`, `exportCarryOver`); once the old
// Pi is pulled into the staging folder, the records go into one file there (`stageCarryOver`); the base's start moves
// it into the data directory with the restored stores. Once live, the restored Pi applies each record in stage order
// (`applyCarryOver`), opened with that same key, which lives outside the data directory and so survived the restore
// (`Secrets.unseal`), and drops it from the file once applied; a record whose carry-over cleans up after the rest
// (`finish`) stays marked applied until every record applied, then is replaced by its cleanup's checkpoint, which leaves
// the file once its cleanup ran. The file goes with the last entry; each write of it is durable (the folder synced too),
// so a cleanup's checkpoint is on disk before its cleanup runs. A restore cut off leaves the file unmarked in the
// staging folder, dropped with the rest. The file is never uploaded: a server's backup sends its stores only.

import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { open, readFile, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
	arr,
	bool,
	type Context,
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	type JsonValue,
	keyedEntries,
	obj,
	oneOf,
	opt,
	type P4Principal,
	type Reference,
	reportError,
	type Static,
	str,
	type TableItem,
	unknown,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { Sealed, Secrets } from "@earendil-works/p4/v1/server/secrets";
import { CARRY_OVER_STAGES, type RestoreCarryOver, RestoreCarryOvers } from "./contract.server.ts";
import { backupPlugin } from "./plugin.ts";

/** The carry-over file's name, in the staging folder and then in the data directory. */
export const CARRY_OVER_FILE = "restore-carry-over.json";

/**
 * One carried record: whose (the carry-over's name), when it applies, the record sealed, and whether it applied (kept
 * until its carry-over finishes, `finish`; absent in a file a restore without cleanups wrote: not applied).
 */
const CarriedRecord = obj({
	name: str({ min: 1 }),
	stage: oneOf(...CARRY_OVER_STAGES),
	sealed: Sealed,
	applied: opt(bool()),
});

type CarriedRecord = Static<typeof CarriedRecord>;

/** A cleanup still to run: whose (the carry-over's name), and its checkpoint (no secret: `CarryOverFinish`). */
const Cleanup = obj({ name: str({ min: 1 }), checkpoint: unknown() });

type Cleanup = Static<typeof Cleanup>;

/**
 * The carry-over file: its format's version, the records still to apply or finish, and the cleanups still to run
 * (absent before every record applied).
 */
const CarryOverFile = obj({ version: oneOf(1), records: arr(CarriedRecord), cleanups: opt(arr(Cleanup)) });

/** The carry-over file: its format's version, the records still to apply or finish, and the cleanups still to run. */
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
		// after this one); a record whose apply throws stays in the file, and the pass runs again after the backoff. An
		// apply may wait (the vault's, for the owner's choice): the records after it wait with it.
		self.on(carryOvers, (_change, ctx) => applyCarryOver(runtime.value.dataDir, carryOvers, ctx));
		return {};
	});
}

/** The carry-overs as the registry composes them, by name, read live (`value`). */
export type CarryOverRegistry = { readonly value: ReadonlyMap<string, TableItem<RestoreCarryOver>> };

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
	const records: CarriedRecord[] = [];
	// Held only once there is something to seal: a Pi with nothing to carry needs no vault.
	let secrets: Reference<typeof Secrets> | undefined;
	for (const [name, { value: carryOver }] of carryOvers) {
		const record = await carryOver.exported(ctx);
		if (record === null) continue;
		const value = new TextEncoder().encode(JSON.stringify(record));
		try {
			secrets ??= await ctx.get(Secrets, {});
			records.push({ name, stage: carryOver.stage, sealed: await secrets.seal({ value }, ctx), applied: false });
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
 * Applies the carried records in data directory `dataDir`, stage by stage, then finishes them (`finish`). A record whose
 * carry-over is not contributed (yet) stops the pass, kept with the ones after it until the carry-overs change: a later
 * stage never applies before an earlier one. One whose apply throws stops it too, for the next.
 */
export async function applyCarryOver(
	dataDir: string,
	carryOvers: CarryOverRegistry,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	const path = join(dataDir, CARRY_OVER_FILE);
	const file = await readCarried(path, ctx);
	if (file === undefined) return;
	const sorted = [...file.records].sort(
		(a, b) => CARRY_OVER_STAGES.indexOf(a.stage) - CARRY_OVER_STAGES.indexOf(b.stage),
	);
	// Held once the first record can apply: a pass waiting for its carry-over opens nothing.
	let secrets: Reference<typeof Secrets> | undefined;
	const pass: Pass = {
		path,
		left: sorted,
		cleanups: file.cleanups ?? [],
		open: async (record) => {
			secrets ??= await ctx.get(Secrets, {});
			return opened(record, secrets, ctx);
		},
	};
	if (!(await applyRecords(pass, carryOvers, ctx))) return;
	if (await checkpointRecords(pass, carryOvers.value, ctx)) await runCleanups(pass, carryOvers.value, ctx);
}

/**
 * One pass over the carry-over file: where it is, the records still in it in stage order, the cleanups still to run,
 * and how a record is opened.
 */
type Pass = {
	readonly path: string;
	left: readonly CarriedRecord[];
	cleanups: readonly Cleanup[];
	readonly open: (record: CarriedRecord) => Promise<JsonValue>;
};

/**
 * Applies `pass`'s records not applied yet, in order, each by the carry-over `carryOvers` has now; each leaves the file
 * once applied (the file with the last), or stays marked applied when its carry-over finishes later. Whether every
 * record is applied now.
 */
async function applyRecords(pass: Pass, carryOvers: CarryOverRegistry, ctx: Ctx<P4Principal>): Promise<boolean> {
	for (const record of pass.left) {
		if (record.applied === true) continue;
		const carryOver = carryOvers.value.get(record.name)?.value;
		if (carryOver === undefined) return false;
		try {
			await carryOver.apply(await pass.open(record), ctx);
		} catch (error) {
			// Its plugin reloaded while it applied (the vault's waits for the owner), its objects gone with the old code:
			// the registry's change runs the pass again with the new one. Nothing failed.
			if (carryOvers.value.get(record.name)?.value !== carryOver) return false;
			throw error;
		}
		await keep(
			pass,
			carryOver.finish === undefined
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
	ctx: Ctx<P4Principal>,
): Promise<boolean> {
	if (pass.left.length === 0) return true;
	const cleanups: Cleanup[] = [];
	for (const record of [...pass.left].reverse()) {
		const finish = carryOvers.get(record.name)?.value.finish;
		if (finish === undefined) {
			// Not contributed (yet): wait. Contributed without `finish`: a reload of its plugin since it applied
			// dropped its cleanup, so there is none to run.
			if (!carryOvers.has(record.name)) return false;
			continue;
		}
		cleanups.push({ name: record.name, checkpoint: await finish.checkpoint(await pass.open(record), ctx) });
	}
	await keep(pass, [], [...pass.cleanups, ...cleanups]);
	return true;
}

/** Runs `pass`'s cleanups in order, each leaving the file once it ran (the file with the last). */
async function runCleanups(
	pass: Pass,
	carryOvers: ReadonlyMap<string, TableItem<RestoreCarryOver>>,
	ctx: Ctx<P4Principal>,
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

/** A carried record's value, opened with the key that sealed it. */
async function opened(record: CarriedRecord, secrets: Reference<typeof Secrets>, context: Context): Promise<JsonValue> {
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

/**
 * Writes `file` to `path` private (0600) in one durable step: a temporary file of the same folder, flushed, then
 * renamed, the folder synced.
 */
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
