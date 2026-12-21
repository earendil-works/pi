// The backup plugin's ids: its own brands (contract.ts) are named `backup.<noun>`, so another plugin's id of the same
// noun (a providers device id) never passes for one of backup's; the folder target reaches a machine by its
// `MachineId`. Checked by the type check (an unused `@ts-expect-error` fails `npm run check`); at run time an id is the
// text it was made from.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Brand, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { DocumentId } from "@earendil-works/pi-roam/v1/markdown-documents";
import type { BackupTargetId } from "../contract.ts";
import type { MachineReach } from "../folder.ts";
import type { CopyId, DeviceId, UploadId } from "../own.ts";

/** Another plugin's device id, named as that plugin names its own brands. */
type OtherDevice = Brand<string, "pi.providers.device">;

/** Takes one of backup's device ids. */
const backupDevice = (device: DeviceId) => device;

describe("backup's own ids", () => {
	it("are named backup.<noun>: another plugin's device id does not pass for a backup device id", () => {
		// The values are minted here for the test only.
		const other = "d1" as OtherDevice;
		// @ts-expect-error another plugin's device id where backup's belongs
		assert.equal(backupDevice(other), "d1");
		const [target, upload, copy] = ["t1" as BackupTargetId, "u1" as UploadId, "c1" as CopyId];
		// @ts-expect-error a target id where a device id belongs
		backupDevice(target);
		// @ts-expect-error an upload id where a device id belongs
		backupDevice(upload);
		// @ts-expect-error a copy id where a device id belongs
		backupDevice(copy);
	});
});

describe("the folder target's machine", () => {
	it("is reached by its machine id: another kind's thing does not pass", async () => {
		const reach: MachineReach = async () => undefined;
		// Minted here for the test only.
		const document = "n1" as DocumentId;
		// @ts-expect-error a document's id where a machine's belongs
		assert.equal(await reach(document, context), undefined);
	});
});
