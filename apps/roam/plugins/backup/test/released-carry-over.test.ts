// The carry-over file a restore writes, read by the `carryOverPending` a plugin written for 1.12.0 carries: its format is
// frozen, as that code takes no field it doesn't know and would say nothing is pending.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { releasedModules } from "../../../test/released-package.ts";
import * as contract from "../contract.server.ts";
import type { CarryOverFile } from "../own.server.ts";

it("is read by 1.12.0's code and today's, with all it can hold", async () => {
	const old = (await releasedModules("1.12.0", "plugins/backup/contract.server"))["plugins/backup/contract.server"];
	const dir = await mkdtemp(join(tmpdir(), "carry-over-"));
	try {
		const sealed = [{ vault: ids.thing("v"), fingerprint: "a".repeat(64), nonce: "", ciphertext: "", tag: "" }];
		// Every field there is: one added to the file is missing here.
		const record: Required<CarryOverFile["records"][number]> = {
			name: "acme.keys",
			stage: "sign-ins",
			sealed,
			applied: false,
		};
		const cleanups = [{ name: "acme.other", checkpoint: null }];
		const file: Required<CarryOverFile> = { version: 1, records: [record], cleanups };
		await writeFile(join(dir, contract.CARRY_OVER_FILE), JSON.stringify(file));
		// The file 1.12.0 was released with: its exports are of its types, which today's keep.
		for (const { CARRY_OVER_FILE, carryOverPending } of [old as typeof contract, contract]) {
			assert.equal(CARRY_OVER_FILE, contract.CARRY_OVER_FILE);
			assert.equal(await carryOverPending(dir, "acme.keys"), true);
			assert.equal(await carryOverPending(dir, "acme.none"), false);
		}
	} finally {
		await rm(dir, { recursive: true });
	}
});
