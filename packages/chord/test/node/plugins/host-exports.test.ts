// Tests of the host packages' names (`host-exports.ts`): an ES module's names read by bundling it as the app loads it
// (its default, names through an `export *`, past a stylesheet and a `?url` asset it imports); none for CommonJS, for an
// `export *` of CommonJS, and for a package that doesn't resolve; each package and place read once, the reads going
// with their owner.

import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HostExports, type HostPlace } from "../../../src/node/plugins/index.ts";
import { expectCollected } from "../../support.ts";
import { tempRoot, writePackage } from "./support.ts";

/**
 * A directory with an app's packages in its `node_modules`: `esm` (an ES module with a default, a stylesheet, a `?url`
 * asset and an `export *`), `cjs` (CommonJS) and `mixed` (an ES module re-exporting all of `cjs`).
 */
async function app(): Promise<string> {
	const dir = await realpath(await tempRoot());
	await writePackage(
		dir,
		"esm",
		{
			"index.js": [
				'import "./look.css";',
				'import icon from "./icon.svg?url";',
				'export * from "./more.js";',
				"export const one = 1;",
				"export default icon;",
			].join("\n"),
			"more.js": "export const two = 2;",
			"look.css": ".a { color: red; }",
			"icon.svg": "<svg/>",
		},
		{ type: "module" },
	);
	await writePackage(dir, "cjs", { "index.js": "exports.three = 3;" });
	await writePackage(dir, "mixed", { "index.js": 'export * from "cjs";\nexport const four = 4;' }, { type: "module" });
	return dir;
}

/** `dir` as a browser build's place, no conditions. */
const browser = (dir: string): HostPlace => ({ dir, platform: "browser", conditions: [] });

describe("a host package's names", () => {
	it("are an ES module's: its default and what an export * reaches, past a stylesheet and an asset", async () => {
		const names = await new HostExports().names("esm", browser(await app()));
		expect([...(names ?? [])].sort()).toEqual(["default", "one", "two"]);
	});

	it("are none for CommonJS, for an export * of CommonJS, and for a package that doesn't resolve", async () => {
		const exports = new HostExports();
		const place = browser(await app());
		expect(await exports.names("cjs", place)).toBeUndefined();
		expect(await exports.names("mixed", place)).toBeUndefined();
		expect(await exports.names("absent", place)).toBeUndefined();
	});

	it("are read once per package and place", async () => {
		const exports = new HostExports();
		const dir = await app();
		const first = await exports.names("esm", browser(dir));
		expect(await exports.names("esm", browser(dir))).toBe(first);
		const node = await exports.names("esm", { ...browser(dir), platform: "node" });
		expect(node).not.toBe(first);
		expect(await exports.names("esm", browser(join(dir, "node_modules")))).not.toBe(first);
	});

	it("go with their owner", async () => {
		const place = browser(await app());
		let exports: HostExports | undefined = new HostExports();
		const names = new WeakRef((await exports.names("esm", place))!);
		const owner = new WeakRef(exports);
		exports = undefined;
		await expectCollected(owner, names);
	});
});
