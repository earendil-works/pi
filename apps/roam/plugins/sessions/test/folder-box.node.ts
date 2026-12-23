// The folder picker's machines: a box's refused connect through the keeper whose status the page reads,
// and real entries under the test server's home.

import assert from "node:assert/strict";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { OfflineBox } from "../../../test/plugins/folder-box/contract.ts";

/** Makes a first reach of an offline box, so the machine picker lists it as unavailable already. */
export async function reachOffline(machine: MachineId) {
	const keep = (await caseServer().host.registry(MachineConnections, context)).value;
	await assert.rejects(keep.reach(machine, OfflineBox.name, context), /box offline/);
}

/** A folder named two ways: a completion in the alias lists its entries by the resolved name. */
export async function aliasOf(folder: string, name: string) {
	const { home } = caseServer();
	const parent = join(home, folder);
	await mkdir(join(parent, "code"), { recursive: true });
	await symlink(parent, join(home, name), "junction");
}

/** A name that can't be created as a folder, beside a matching folder the person can choose. */
export async function fileAt(path: string) {
	await writeFile(join(caseServer().home, path), "");
}

/** 5,001 entries (one beyond Files' read bound), two folders matching `x`; all the rest empty files. */
export async function bigFolder() {
	const big = join(caseServer().home, "big");
	await mkdir(big);
	await mkdir(join(big, "xcode"));
	await mkdir(join(big, "xchange"));
	for (let start = 0; start < 4999; start += 100) {
		await Promise.all(
			Array.from({ length: Math.min(100, 4999 - start) }, (_, i) => writeFile(join(big, String(start + i)), "")),
		);
	}
	return big;
}
