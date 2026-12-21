// Where Pi Roam's code is on this machine (`src/pi-roam-code.ts`): in this checkout, `apps/roam` with its plugins and
// API as source, and Chord's, Durable's and pi-ai's type declarations through the workspace links to their packages'
// own folders, Chord's docs beside them; in an installed build's layout (`@earendil-works/pi-roam` and its dependencies
// side by side in one `node_modules`), each package found as Node finds it from `@earendil-works/pi-roam`'s folder, its
// types' folder its manifest's.

import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { PI_ROAM_CODE, piRoamCodeAt } from "../src/pi-roam-code.ts";

/** This checkout's `apps/roam`, and its repository. */
const ROAM = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const REPOSITORY = join(ROAM, "..", "..");

describe("Pi Roam's code", () => {
	it("is this checkout's apps/roam folder, and its dependencies' own packages through the workspace links", () => {
		assert.deepEqual(PI_ROAM_CODE, {
			root: ROAM,
			plugins: join(ROAM, "plugins"),
			api: join(ROAM, "src", "api"),
			web: join(ROAM, "src", "web"),
			chord: join(REPOSITORY, "packages", "chord", "dist"),
			chordDocs: join(REPOSITORY, "packages", "chord", "docs"),
			durable: join(REPOSITORY, "packages", "durable", "dist"),
			ai: join(REPOSITORY, "packages", "ai", "dist"),
		});
		for (const folder of [PI_ROAM_CODE.plugins, PI_ROAM_CODE.api, PI_ROAM_CODE.web, PI_ROAM_CODE.chordDocs])
			assert.ok(existsSync(folder), folder);
	});

	describe("in an installed build", () => {
		let install: string;

		before(async () => {
			install = realpathSync(await mkdtemp(join(tmpdir(), "pi-roam-code-")));
			const scope = join(install, "node_modules", "@earendil-works");
			await mkdir(join(scope, "pi-roam"), { recursive: true });
			await writeFile(join(scope, "pi-roam", "package.json"), JSON.stringify({ name: "@earendil-works/pi-roam" }));
			for (const [name, types] of [
				["chord", "./dist/index.d.ts"],
				["pi-durable", "./dist/index.d.ts"],
				["pi-ai", "./types/index.d.ts"],
			] as const) {
				await mkdir(join(scope, name), { recursive: true });
				const exports = { ".": { types, import: "./dist/index.js" } };
				await writeFile(
					join(scope, name, "package.json"),
					JSON.stringify({ name: `@earendil-works/${name}`, type: "module", types, exports }),
				);
			}
		});

		after(() => rm(install, { recursive: true, force: true }));

		it("finds each package beside @earendil-works/pi-roam in its `node_modules`, its types where its manifest names them", () => {
			const scope = join(install, "node_modules", "@earendil-works");
			const roamDir = join(scope, "pi-roam");
			assert.deepEqual(piRoamCodeAt(roamDir), {
				root: roamDir,
				plugins: join(roamDir, "plugins"),
				api: join(roamDir, "src", "api"),
				web: join(roamDir, "src", "web"),
				chord: join(scope, "chord", "dist"),
				chordDocs: join(scope, "chord", "docs"),
				durable: join(scope, "pi-durable", "dist"),
				ai: join(scope, "pi-ai", "types"),
			});
		});
	});
});
