// What a plugin's package is compared with (`src/plugin-kit/published-version.ts`): npm's newest version that isn't newer
// than it, else the repository's newest version tag before this commit, each fetched once; nothing published, or no
// network, is said.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type PackageAt, publishedVersion } from "../src/plugin-kit/published-version.ts";
import { npmRegistry } from "./plugin-sources/npm-registry.ts";

const run = promisify(execFile);

type Test = { after: (fn: () => Promise<void>) => void };

/** A folder removed after the test. */
async function folder(t: Test): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "published-version-")));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

/** The package in `dir` at `version`, `@acme/voice` on npm. */
const at = (dir: string, version: string): PackageAt => ({
	dir,
	name: "@acme/voice",
	version,
	top: dir,
});

it("is npm's newest up to the package's own, fetched once, then needs the registry for its list alone", async (t) => {
	const registry = await npmRegistry([], () => folder(t));
	t.after(registry.close);
	for (const version of ["1.0.0", "1.1.0", "2.0.0"])
		await registry.publish({
			"package.json": JSON.stringify({
				name: "@acme/voice",
				version,
				scripts: { prepack: "exit 3", install: "exit 3" },
			}),
			"contract.ts": `// ${version}\n`,
		});
	const dir = await folder(t);
	for (let times = 0; times < 2; times++) {
		const found = await publishedVersion(at(dir, "1.2.0"), context);
		assert.ok(found.kind === "found", JSON.stringify(found));
		assert.deepEqual([found.version, found.from], ["1.1.0", "1.1.0 on npm"]);
		assert.equal(await readFile(join(found.dir, "contract.ts"), "utf8"), "// 1.1.0\n");
		assert.ok(found.dir.startsWith(join(dir, "node_modules", ".cache")), found.dir);
	}
	assert.deepEqual(registry.asked, ["@acme/voice@1.1.0"]);
	assert.deepEqual(await publishedVersion(at(dir, "0.9.0"), context), { kind: "none" }, "all are newer");
	registry.down();
	const offline = await publishedVersion(at(dir, "1.2.0"), context);
	assert.equal(offline.kind, "unread");
});

it("is the newest version tag before this commit for a package npm doesn't know", async (t) => {
	const registry = await npmRegistry([], () => folder(t));
	t.after(registry.close);
	const dir = await folder(t);
	assert.deepEqual(await publishedVersion(at(dir, "1.0.0"), context), { kind: "none" }, "no repository");
	const git = (...args: readonly string[]) =>
		run("git", ["-c", "user.name=Ann", "-c", "user.email=ann@example.com", "-c", "commit.gpgsign=false", ...args], {
			cwd: dir,
		});
	const commit = async (text: string, tag?: string) => {
		await writeFile(join(dir, "contract.ts"), text);
		await git("add", "contract.ts");
		await git("commit", "-qm", text);
		if (tag !== undefined) await git("tag", tag);
	};
	await git("init", "-q");
	await commit("first", "v1.0.0");
	await commit("second", "v1.1.0");
	await commit("other", "other@9.0.0");
	await commit("release", "v1.2.0");
	const found = await publishedVersion(at(dir, "1.2.0"), context);
	assert.ok(found.kind === "found", JSON.stringify(found));
	assert.deepEqual([found.version, found.from], ["1.1.0", "the tag v1.1.0"], "this commit's own tag is this release");
	assert.equal(await readFile(join(found.dir, "contract.ts"), "utf8"), "second");
	// A private package is never asked of npm.
	const before = registry.asked.length;
	assert.equal((await publishedVersion({ ...at(dir, "1.2.0"), name: undefined }, context)).kind, "found");
	assert.equal(registry.asked.length, before);
	await assert.rejects(access(join(dir, "node_modules", "contract.ts")));
});

it("is the package's own folder of a repository of several, by the tags that name it", async (t) => {
	const top = await folder(t);
	const dir = join(top, "voice");
	await mkdir(dir);
	const git = (...args: readonly string[]) =>
		run("git", ["-c", "user.name=Ann", "-c", "user.email=ann@example.com", "-c", "commit.gpgsign=false", ...args], {
			cwd: top,
		});
	await git("init", "-q");
	for (const [text, tag] of [
		["first", "voice@1.0.0"],
		["second", "deck@3.0.0"],
		["third", undefined],
	] as const) {
		await writeFile(join(dir, "contract.ts"), text);
		await git("add", "voice/contract.ts");
		await git("commit", "-qm", text);
		if (tag !== undefined) await git("tag", tag);
	}
	const registry = await npmRegistry([], () => folder(t));
	t.after(registry.close);
	const found = await publishedVersion({ dir, name: "@acme/voice", version: "4.0.0", top }, context);
	assert.ok(found.kind === "found", JSON.stringify(found));
	assert.equal(found.from, "the tag voice@1.0.0");
	assert.equal(await readFile(join(found.dir, "contract.ts"), "utf8"), "first");
});
