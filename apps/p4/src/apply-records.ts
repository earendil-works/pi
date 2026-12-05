// The last apply's record (`control.plugins`' `lastApply`), kept in the data directory (`server/last-apply.json`) so it
// outlives whoever asked for the apply and a restart: read once at the start (the next apply's number continues from
// it), written after each apply to a temporary file renamed over it, one write after another in the order of the
// records' numbers, so a record is never replaced by an older one.

import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type ApplyRecord, ApplyRecord as ApplyRecordSchema } from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import { FollowedValue } from "./followed-value.ts";

/** The records of the applies on a Pi: the last one, followed, and its file. */
export class ApplyRecords {
	readonly #file: string;
	readonly #report: (error: unknown) => void;
	/** What `control.plugins` follows: the last record, `null` before the first. */
	readonly followed: FollowedValue<ApplyRecord | null>;
	/** The number the last record took (0 before the first). */
	#seq: number;
	/** The writes, one after another: only that each ended. */
	#writing: Promise<void> = Promise.resolve();

	private constructor(file: string, last: ApplyRecord | null, report: (error: unknown) => void) {
		this.#file = file;
		this.#report = report;
		this.followed = new FollowedValue(last);
		this.#seq = last?.seq ?? 0;
	}

	/**
	 * The records of the Pi whose data directory is `dataDir`, with its last record read from its file (none when it
	 * has none; one it cannot read as a record is reported with `report`, as later failed writes are, and read as none).
	 */
	static async open(dataDir: string, report: (error: unknown) => void): Promise<ApplyRecords> {
		const file = join(dataDir, "server", "last-apply.json");
		return new ApplyRecords(file, await readRecord(file, report), report);
	}

	/** The next record's number: one more than the last, across restarts. */
	next(): number {
		this.#seq += 1;
		return this.#seq;
	}

	/** Takes `record` as the last one: `control.plugins` gets it at once, its file after the writes before it. */
	record(record: ApplyRecord): void {
		this.followed.set(record);
		this.#writing = this.#writing.then(() => this.#write(record));
	}

	/** Settles once every record taken so far is written (or its write failed and was reported): the server's close. */
	written(): Promise<void> {
		return this.#writing;
	}

	/** Writes `record` unless a newer one was taken since (its own write follows). */
	async #write(record: ApplyRecord): Promise<void> {
		if (this.followed.value !== record) return;
		const temporary = `${this.#file}.tmp`;
		try {
			await writeFile(temporary, JSON.stringify(record), { mode: 0o600 });
			await rename(temporary, this.#file);
		} catch (error) {
			this.#report(error);
		}
	}
}

/** The record in `file`, or `null` when there is none or it is no record (reported). */
async function readRecord(file: string, report: (error: unknown) => void): Promise<ApplyRecord | null> {
	let text: string;
	try {
		text = await readFile(file, "utf8");
	} catch (error) {
		// No apply recorded on this Pi yet.
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		report(error);
		return null;
	}
	// A trust boundary: a file in the data directory, which anyone with the owner's OS user can edit.
	try {
		const value = recordOfV1(JSON.parse(text));
		const wrong = checkValue(ApplyRecordSchema, value);
		if (wrong === undefined) return value as ApplyRecord;
		report(new Error(`p4: ${file} is no apply record: ${wrong}`));
	} catch (error) {
		report(error);
	}
	return null;
}

/**
 * A record as the base wrote it before the time was named `appliedAt` (`at`), as the record is now; anything else as
 * it came: the schema's check judges it next.
 */
function recordOfV1(value: unknown): unknown {
	if (typeof value !== "object" || value === null || !("at" in value) || "appliedAt" in value) return value;
	const { at, ...rest } = value;
	return { ...rest, appliedAt: at };
}
