// The last apply's record in the data directory (`src/apply-records.ts`): none before the first; each record reaches
// its followers at once and its file after the writes before it; a reopened Pi reads the last record and numbers the
// next one after it; a file that is no record is reported and read as none; a newer record is never replaced by an
// older one's write; a record written before its time was named `appliedAt` (`at`) reads as the record it is.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type ApplyRecord, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { ApplyRecords } from "../src/apply-records.ts";
import { recording } from "./observer.ts";

let dataDir: string;
let reported: unknown[];

beforeEach(async () => {
	dataDir = await mkdtemp(join(tmpdir(), "p4-apply-records-"));
	await mkdir(join(dataDir, "server"));
	reported = [];
});

afterEach(() => rm(dataDir, { recursive: true, force: true }));

/** The records of the test's Pi. */
const open = () => ApplyRecords.open(dataDir, (error) => void reported.push(error));

/** A clean record numbered `seq`. */
function recordOf(seq: number): ApplyRecord {
	return {
		seq,
		appliedAt: ids.epochMs(seq),
		steps: [],
		stopped: null,
		restartNeeded: [],
		comparison: { kind: "compared" },
	};
}

/** The record the file holds. */
async function onDisk(): Promise<unknown> {
	return JSON.parse(await readFile(join(dataDir, "server", "last-apply.json"), "utf8"));
}

describe("the apply records", () => {
	it("hold none before the first apply, and number the first 1", async () => {
		const records = await open();
		assert.equal(records.followed.value, null);
		assert.equal(records.next(), 1);
		assert.deepEqual(reported, []);
	});

	it("give a record to its followers at once and write it; a reopened Pi reads it and numbers on", async () => {
		const records = await open();
		const observer = recording<ApplyRecord | null>();
		await records.followed.attach(observer, context);
		const record = recordOf(records.next());
		records.record(record);
		assert.deepEqual(observer.values, [record]);
		await records.written();
		assert.deepEqual(await onDisk(), record);
		const again = await open();
		assert.deepEqual(again.followed.value, record);
		assert.equal(again.next(), 2);
	});

	it("keep the newest record when two are taken before the first write ends", async () => {
		const records = await open();
		records.record(recordOf(records.next()));
		const newer = recordOf(records.next());
		records.record(newer);
		await records.written();
		assert.deepEqual(await onDisk(), newer);
	});

	it("read a file that is no record as none, reported", async () => {
		await writeFile(join(dataDir, "server", "last-apply.json"), JSON.stringify({ seq: "one" }));
		const records = await open();
		assert.equal(records.followed.value, null);
		assert.equal(reported.length, 1);
		await writeFile(join(dataDir, "server", "last-apply.json"), "{");
		assert.equal((await open()).followed.value, null);
		assert.equal(reported.length, 2);
	});

	it("read a record written before its time was named `appliedAt` (`at`), and number on", async () => {
		const { appliedAt, ...rest } = recordOf(4);
		await writeFile(join(dataDir, "server", "last-apply.json"), JSON.stringify({ ...rest, at: appliedAt }));
		const records = await open();
		assert.deepEqual(records.followed.value, recordOf(4));
		assert.equal(records.next(), 5);
		assert.deepEqual(reported, []);
	});
});
