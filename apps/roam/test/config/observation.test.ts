// One observation of a config file (`src/config/observation.ts`) on real folders: a drop-in's source keeps its logical
// path (the drop-in folder as written) when the folder is a link, its real path where the chain ends; a drop-in folder
// that can't be listed, the same at the recheck, is a stable observation with that folder unreadable, never a file that
// keeps changing; a file's `$schema` is dropped whatever it names, the schemas' names from before the rename to Pi Roam
// too.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { CONFIG_FILE } from "../../src/config/config-file.ts";
import { observe } from "../../src/config/observation.ts";
import { PiConfigFile } from "../../src/config/pi-config.ts";
import { type ConfigPlaces, UNCHECKED } from "../../src/config/places.ts";
import { NODE_IO } from "../../src/config/walk.ts";

const FILE = PiConfigFile[CONFIG_FILE];

/** A case's folders: the Pi's config and a device policy folder, ownership unchecked. */
async function places(
	t: TestContext,
): Promise<{ readonly root: string; readonly admin: string; readonly at: ConfigPlaces }> {
	const root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-observation-")));
	t.after(() => rm(root, { recursive: true, force: true }));
	const admin = join(root, "etc");
	await mkdir(join(root, "config"));
	await mkdir(admin);
	const at: ConfigPlaces = {
		configDir: join(root, "config"),
		pi: UNCHECKED,
		admin: { kind: "system", folder: admin, store: { kind: "none" }, rules: UNCHECKED },
	};
	return { root, admin, at };
}

describe("an observation", () => {
	// Astra, code review: a linked drop-in's key was its real path, so every deployment looked like a removal.
	it("keys a linked drop-in folder's source by its logical path, its real path where the chain ends", async (t) => {
		const { root, admin, at } = await places(t);
		const real = join(root, "store-1");
		await mkdir(real);
		await writeFile(join(real, "10.json"), "{}");
		await symlink(real, join(admin, "pi.d"));
		const seen = await observe(FILE, at, NODE_IO, {});
		const [source] = seen.kind === "stable" ? seen.layers.admin.sources : [];
		assert.deepEqual(
			{ key: source?.key, endsAt: source?.endsAt },
			{ key: join(admin, "pi.d", "10.json"), endsAt: join(real, "10.json") },
		);
	});

	// Astra, code review: a folder failing its listing twice looked like a rewrite, then like a file that keeps changing.
	it("is stable with a drop-in folder that can't be listed, the folder unreadable", async (t) => {
		const { admin, at } = await places(t);
		const folder = join(admin, "pi.d");
		await mkdir(folder);
		const refusing = {
			...NODE_IO,
			readdir: async (path: string) => {
				if (path === folder) throw Object.assign(new Error("no access"), { code: "EACCES" });
				return NODE_IO.readdir(path);
			},
		};
		const seen = await observe(FILE, at, refusing, {});
		assert.equal(seen.kind, "stable", "a listing failing the same at the recheck is stable");
		const [source] = seen.kind === "stable" ? seen.layers.admin.sources : [];
		assert.deepEqual({ key: source?.key, outcome: source?.outcome.kind }, { key: folder, outcome: "unreadable" });
	});

	it("drops a file's $schema, also one naming a schema by its name from before the rename", async (t) => {
		const { root, admin, at } = await places(t);
		const schema = (name: string) => `https://pi.dev/schemas/${name}`;
		await writeFile(
			join(root, "config", "pi.json"),
			JSON.stringify({ $schema: schema("p4.schema.json"), port: 9000 }),
		);
		await writeFile(join(admin, "pi.json"), JSON.stringify({ $schema: schema("p4-admin.schema.json") }));
		const seen = await observe(FILE, at, NODE_IO, {});
		assert.equal(seen.kind, "stable");
		if (seen.kind !== "stable") return;
		const [own] = seen.layers.pi.sources;
		assert.deepEqual(own?.outcome.kind === "good" && own.outcome.value, { port: 9000 }, "the Pi's");
		const [policy] = seen.layers.admin.sources;
		assert.deepEqual(policy?.outcome.kind === "good" && policy.outcome.value, {}, "the device policy's");
	});
});
