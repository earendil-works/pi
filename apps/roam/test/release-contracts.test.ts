// Which release a plugin was written for (`src/release-contracts.ts`), by what its packages and lockfiles say.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { movedSince, writtenFor } from "../src/release-contracts.ts";

const NAME = "@earendil-works/pi-roam";
const RELEASES = ["1.11", "1.12", "1.13"];

let root: string;
before(async () => {
	root = await mkdtemp(join(tmpdir(), "release-contracts-"));
});
after(() => rm(root, { recursive: true }));

/** The packages of a plugin in a folder of its own: each `package.json`, the nearest first, and the top's lockfile. */
async function packages(
	manifests: readonly { readonly dev?: string; readonly peer?: string }[],
	lock?: { readonly file: string; readonly text: string },
) {
	const top = await mkdtemp(join(root, "plugin-"));
	const found = [];
	for (const [at, { dev, peer }] of manifests.entries()) {
		const dir = at === manifests.length - 1 ? top : join(top, `p${at}`);
		await mkdir(dir, { recursive: true });
		const named = (range: string | undefined) => (range === undefined ? {} : { [NAME]: range });
		found.push({ dir, manifest: { devDependencies: named(dev), peerDependencies: named(peer) } });
	}
	if (lock !== undefined) await writeFile(join(top, lock.file), lock.text);
	return found;
}

it("takes the exact dev dependency, over a lockfile and the peer range", async () => {
	const lock = { file: "package-lock.json", text: `{"packages":{"node_modules/${NAME}":{"version":"1.11.0"}}}` };
	const plugin = await packages([{ dev: "1.12.0", peer: "^1.10.0" }], lock);
	assert.deepEqual(await writtenFor(plugin, RELEASES), { version: "1.12.0", from: "dev", release: "1.12" });
});

it("takes the top's exact dev dependency for a plugin of a repository of several", async () => {
	const plugin = await packages([{ peer: "^1.10.0" }, { dev: "1.12.0" }]);
	assert.deepEqual(await writtenFor(plugin, RELEASES), { version: "1.12.0", from: "dev", release: "1.12" });
});

for (const { file, text } of [
	{ file: "package-lock.json", text: `{\n "packages": {\n  "node_modules/${NAME}": {\n   "version": "1.12.0",\n` },
	{ file: "bun.lock", text: `"packages": {\n "${NAME}": ["${NAME}@1.12.0", "", {` },
	{ file: "pnpm-lock.yaml", text: `packages:\n\n  '${NAME}@1.12.0':\n    resolution: {}\n` },
	{ file: "yarn.lock", text: `"${NAME}@^1.10.0":\n  version "1.12.0"\n` },
	{ file: "yarn.lock", text: `"${NAME}@npm:^1.10.0":\n  version: 1.12.0\n` },
])
	it(`takes what ${file} installed, over the ranges`, async () => {
		const plugin = await packages([{ peer: "^1.10.0" }, {}], { file, text });
		assert.deepEqual(await writtenFor(plugin, RELEASES), { version: "1.12.0", from: "lock", release: "1.12" });
	});

it("takes the lowest version of a dev range, else of the peer range", async () => {
	assert.deepEqual(await writtenFor(await packages([{ dev: "^1.12.0", peer: "^1.10.0" }]), RELEASES), {
		version: "1.12.0",
		from: "dev-range",
		release: "1.12",
	});
	assert.deepEqual(await writtenFor(await packages([{ peer: ">=1.11.2" }]), RELEASES), {
		version: "1.11.2",
		from: "peer-range",
		release: "1.11",
	});
});

it("gives one older than every release the oldest, one newer than every release the running Pi's", async () => {
	assert.equal((await writtenFor(await packages([{ dev: "1.10.0" }]), RELEASES))?.release, "1.11");
	assert.equal((await writtenFor(await packages([{ dev: "1.14.0" }]), RELEASES))?.release, undefined);
});

it("takes a patch of a release for it, the newest one's too: no name moves in a patch", async () => {
	assert.equal((await writtenFor(await packages([{ dev: "1.12.3" }]), RELEASES))?.release, "1.12");
	assert.equal((await writtenFor(await packages([{ dev: "1.13.1" }]), RELEASES))?.release, "1.13");
});

it("gives one that names no version the running Pi's, and one developed with Pi Roam's files", async () => {
	assert.equal(await writtenFor(await packages([{}]), RELEASES), undefined);
	for (const dev of ["file:../pi/pi-roam.tgz", "link:../pi/apps/roam", "workspace:*"])
		assert.equal((await writtenFor(await packages([{ dev, peer: "^1.11.0" }]), RELEASES))?.release, undefined);
	assert.equal((await writtenFor(await packages([{ dev: "latest", peer: "^1.12.0" }]), RELEASES))?.release, "1.12");
});

it("gives a release what moved after it and after each later one, its own first", () => {
	const moved = {
		"1.12": { "./v1/a": { A: "AV1", B: "BV1" } },
		"1.13": { "./v1/a": { A: "AV2", C: "CV1" } },
		"1.14": {},
	};
	assert.deepEqual(movedSince(moved, "1.12"), { "./v1/a": { A: "AV1", B: "BV1", C: "CV1" } });
	assert.deepEqual(movedSince(moved, "1.13"), { "./v1/a": { A: "AV2", C: "CV1" } });
	assert.deepEqual(movedSince(moved, "1.14"), {});
});
