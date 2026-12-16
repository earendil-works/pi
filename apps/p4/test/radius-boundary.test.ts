// Radius lives in the Radius plugin alone (`docs/radius-sharing.md`, "Where the code lives"): the things layer, the
// sign-in plugin and the things plugin offer general points (`PublicAddresses`, `RelayedIdentities`) and never name
// Radius, so a Pi without the Radius plugin behaves as without this work, and another relay uses the same points. The
// rest of the base names Radius where its own features do (the restore command's `--radius`, `pi.json`'s refused pin).

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const P4 = fileURLToPath(new URL("..", import.meta.url));

/** The folders whose code must not name Radius. */
const FOLDERS = ["src/things", "plugins/sign-in", "plugins/things"];

/** Radius as a word: not `border-radius`, a CSS property. */
const RADIUS = /(?<![-\w])radius(?![-\w])/i;

/** The code files under `folder`, tests left out (a test may stand in for any relay). */
async function codeFiles(folder: string): Promise<string[]> {
	const files: string[] = [];
	for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
		const path = join(entry.parentPath, entry.name);
		if (!entry.isFile() || !/\.(ts|tsx)$/.test(entry.name)) continue;
		if (relative(folder, path).split("/").includes("test")) continue;
		files.push(path);
	}
	return files;
}

describe("Radius in its plugin alone", () => {
	it("is named by no code of the things layer, the sign-in plugin or the things plugin", async () => {
		const naming: string[] = [];
		for (const folder of FOLDERS) {
			for (const path of await codeFiles(join(P4, folder))) {
				const lines = (await readFile(path, "utf8")).split("\n");
				lines.forEach((line, at) => {
					if (RADIUS.test(line)) naming.push(`${relative(P4, path)}:${at + 1}: ${line.trim()}`);
				});
			}
		}
		assert.deepEqual(naming, [], "no code there names Radius");
	});
});
