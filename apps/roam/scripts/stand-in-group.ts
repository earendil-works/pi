// A group of page stand-in files in one process (`scripts/test.ts`): each file in a suite of its own, one after another,
// so jsdom, React and the register's compiles load once. A file's root hooks (`beforeEach` at its top level) are its
// suite's: under `node --test --test-isolation=none` they are the process's, and every case of the group ran every
// file's, opening and closing the pages of files that weren't its own. Module state and globals stay shared
// (testing.md, "A grouped stand-in file").

import { describe } from "node:test";
import { pathToFileURL } from "node:url";

/** The group's files, full paths. */
const files = JSON.parse(process.env.PI_ROAM_TEST_GROUP!) as readonly string[];

for (const file of files) {
	// Loaded when its suite starts, once the one before it ended: its hooks and cases register in this suite.
	describe(file, async () => {
		await import(pathToFileURL(file).href);
	});
}
