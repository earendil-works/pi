// A file mention dragged out of the page (`file-drag.ts`): its file's name is the path's last name by the machine's
// rules, a Windows path's too; a folder's mention carries no file.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { fileDragFile } from "../file-drag.ts";

const MACHINE = "machine-1" as MachineId;
const PI = "pi" as WorkspaceId;

describe("a dragged file mention", () => {
	it("names its file by the path's last name, on either system; a folder's carries none", () => {
		assert.equal(fileDragFile({ machine: MACHINE, path: "/home/anna/notes.md" }, "notes.md", PI)?.name, "notes.md");
		assert.equal(fileDragFile({ machine: MACHINE, path: "C:\\Work\\A.md" }, "A.md", PI)?.name, "A.md");
		assert.equal(fileDragFile({ machine: MACHINE, path: "C:\\Work" }, "Work/", PI), undefined);
	});
});
