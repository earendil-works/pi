// Radius lives in the Radius plugin alone (`docs/radius-sharing.md`, "Where the code lives"): the base, the things
// layer, the sign-in plugin and the things plugin offer general points (`PublicAddresses`, `RelayedIdentities`) and
// never name Radius, so a Pi without the Radius plugin behaves as without this work, and another relay uses the same
// points. The base files that named Radius for features of their own before (`KNOWN`: the restore command's
// `--radius`, `pi.json`'s refused pin, the Radius gateway's address, the framing shell, their variables' old names) are
// listed on purpose; a new mention anywhere else fails until it is listed too. Any spelling counts (`isRadiusOwner`,
// `pi.radius_admission`), only CSS's own names (`border-radius`, `borderRadius`, the tokens' `dimension-radius`) do
// not.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROAM = fileURLToPath(new URL("..", import.meta.url));

/** The folders whose code must not name Radius. */
const FOLDERS = ["src", "plugins/sign-in", "plugins/things"];

/** The base's files that named Radius for features of their own before this boundary was drawn. */
const KNOWN: ReadonlySet<string> = new Set([
	"src/api/v1/server.ts",
	"src/api/v1/shared/providers.ts",
	"src/api/v1/web/links.ts",
	"src/api/v1/worker.ts",
	"src/bin.ts",
	"src/config/pi-config.ts",
	// `pi-roam migrate`'s frozen manifests and migrations name every stored definition of the pre-reset and the reset
	// builds, the Radius plugin's among them: data, never a feature of the base's.
	"src/migrate/legacy.ts",
	"src/migrate/prereset.ts",
	"src/migrate/reset.ts",
	"src/renamed-env.ts",
	// `pi-roam login`: asks the Radius plugin's commands by name over the socket, as `restore` does.
	"src/login-command.ts",
	"src/web/page.css",
]);

/** Radius in any spelling. */
const RADIUS = /radius/i;

/**
 * CSS's own names with "radius" in them: a property (`border-radius`, `border-top-left-radius`, `borderRadius` in a
 * style object), the tokens' (`dimension-radius`).
 */
const CSS_RADIUS = /\bborder(?:-[a-z]+)*-radius\b|\bborder\w*Radius\b|dimension-radius/gi;

/** The code files under `folder` (TypeScript and CSS), tests left out (a test may stand in for any relay). */
async function codeFiles(folder: string): Promise<string[]> {
	const files: string[] = [];
	for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
		const path = join(entry.parentPath, entry.name);
		if (!entry.isFile() || !/\.(ts|tsx|css)$/.test(entry.name)) continue;
		if (relative(folder, path).split("/").includes("test")) continue;
		files.push(path);
	}
	return files;
}

describe("Radius in its plugin alone", () => {
	it("is named by no code of the base, the sign-in plugin or the things plugin but the files listed", async () => {
		const naming: string[] = [];
		for (const folder of FOLDERS) {
			for (const path of await codeFiles(join(ROAM, folder))) {
				const file = relative(ROAM, path);
				if (KNOWN.has(file)) continue;
				const lines = (await readFile(path, "utf8")).split("\n");
				lines.forEach((line, at) => {
					if (RADIUS.test(line.replace(CSS_RADIUS, ""))) naming.push(`${file}:${at + 1}: ${line.trim()}`);
				});
			}
		}
		assert.deepEqual(naming, [], "no code there names Radius");
	});
});
