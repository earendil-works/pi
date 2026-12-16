// What the reader watches (`src/config/watch-plan.ts`): a drop-in folder behind a link is watched where it really is,
// with no entry yet, so its first entry is a change (real folders); and, on walks a case writes (root's elements a test
// can't make), an immutable store entry's folder (`/nix/store`) is never watched, a sticky folder holding a writable
// entry is, a re-point moves the watches to the new chain, and a change in a folder no plan holds asks nobody.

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
import type { Element, Walked } from "../../src/config/walk.ts";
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

	it("never watches an immutable store entry's folder; a sticky folder holding a writable entry it does", async () => {
		const { plan, watched } = stubbed();
		const store = element("/nix/store", "traversed", 0, 0o1775);
		await plan.update(
			"pi.json",
			looked(
				found([
					element("/etc/pi", "traversed", 0, 0o755),
					store,
					element("/nix/store/h-pi.json", "file", 0, 0o444),
				]),
			),
			context,
		);
		assert.equal(watched.has("/nix/store"), false, "the store is never listed");
		await plan.update("pi.json", looked(found([store, element("/nix/store/w-pi.json", "file", 0, 0o644)])), context);
		assert.equal(watched.has("/nix/store"), true, "an entry someone may write is watched where it is");
	});

	it("moves its watches to a re-pointed chain, and asks nobody for a change where no plan looks", async () => {
		const { plan, watched } = stubbed();
		await plan.update(
			"pi.json",
			looked(found([element("/a", "traversed", 0, 0o755), element("/a/pi.json", "file", 0, 0o644)])),
			context,
		);
		await plan.update(
			"pi.json",
			looked(found([element("/b", "traversed", 0, 0o755), element("/b/pi.json", "file", 0, 0o644)])),
			context,
		);
		assert.deepEqual([watched.has("/a"), watched.has("/b")], [false, true], "the old chain's folder let go");
		assert.equal(plan.ownersOf("/c/other.json").size, 0, "an unrelated folder's change asks nobody");
		assert.equal(plan.ownersOf("/b/pi.json").has("pi.json"), true);
	});
});

/** A watch plan on a watcher that records the folders it watches now and lists none for real. */
function stubbed(): { readonly plan: WatchPlan<string>; readonly watched: Set<string> } {
	const watched = new Set<string>();
	const files = {
		watchDirectory: (folder: string) => void watched.add(folder),
		unwatchDirectory: (folder: string) => void watched.delete(folder),
		want: () => {},
		release: () => {},
		listed: async () => {},
	};
	// The plan's part of the watcher, recorded: the walks here are a case's own, never on disk.
	return { plan: new WatchPlan<string>(files as unknown as FileWatcher), watched };
}

/** An element of a walk a case writes. */
function element(path: string, role: Element["role"], uid: number, mode: number): Element {
	return { path, role, dev: 1n, ino: 1n, uid, gid: 0, mode };
}

/** A walk that found its leaf, the last of `elements`. */
function found(elements: readonly Element[]): Walked {
	return { kind: "found", elements, leaf: elements.at(-1)! };
}

/** An observation's looked-at walks, no folder of its own. */
function looked(...walks: readonly Walked[]) {
	return { folders: [], walks };
}
