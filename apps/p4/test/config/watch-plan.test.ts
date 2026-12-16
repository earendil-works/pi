// What the reader watches (`src/config/watch-plan.ts`) for observations of real folders: a drop-in folder behind a
// link is watched where it really is, with no entry yet, so its first entry is a change.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { FileWatcher } from "@earendil-works/chord/files";
import { CONFIG_FILE } from "../../src/config/config-file.ts";
import { observe } from "../../src/config/observation.ts";
import { PiConfigFile } from "../../src/config/pi-config.ts";
import { type ConfigPlaces, UNCHECKED } from "../../src/config/places.ts";
import { NODE_IO } from "../../src/config/walk.ts";
import { WatchPlan } from "../../src/config/watch-plan.ts";

const FILE = PiConfigFile[CONFIG_FILE];

/** A case's folders (the Pi's config, a device policy folder, ownership unchecked) and a watch plan on a watcher. */
async function planned(t: TestContext) {
	const root = await realpath(await mkdtemp(join(tmpdir(), "p4-watch-plan-")));
	t.after(() => rm(root, { recursive: true, force: true }));
	const admin = join(root, "etc");
	await mkdir(join(root, "config"));
	await mkdir(admin);
	const at: ConfigPlaces = {
		configDir: join(root, "config"),
		pi: UNCHECKED,
		admin: { kind: "system", folder: admin, store: { kind: "none" }, rules: UNCHECKED },
	};
	const files = new FileWatcher({ changed: () => {}, unread: () => {}, failed: () => {} });
	t.after(() => files.close());
	return { root, admin, at, plan: new WatchPlan<string>(files) };
}

describe("a watch plan", () => {
	// Astra, code review: the plan held the link and the real folder's parent, so the first entry added went unseen.
	it("watches a linked, empty drop-in folder where it really is", async (t) => {
		const { root, admin, at, plan } = await planned(t);
		const real = join(root, "store-1");
		await mkdir(real);
		await symlink(real, join(admin, "pi.d"));
		await plan.update("pi.json", (await observe(FILE, at, NODE_IO, {})).looked, context);
		assert.equal(plan.ownersOf(join(real, "first.json")).has("pi.json"), true, "an entry made there is a change");
	});
});
