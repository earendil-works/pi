// The lock of a local release's install (`scripts/release-lock.ts`), on a small repository lock: Pi Roam's run-time
// packages at the repository's versions, hoisted as npm hoists unless a name comes at two versions, the workspace
// packages from their tarballs; and what it refuses: a package the lock lacks, a
// workspace package without a tarball, a tree in which a dependency would resolve to another version.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Lock, type LockEntry, releaseLock, type Tarball } from "../scripts/release-lock.ts";

/** A registry package's entry at `version`, with the dependencies `dependencies`. */
function registry(version: string, dependencies?: Record<string, string>, flags?: Record<string, boolean>): LockEntry {
	return {
		version,
		resolved: `https://registry.npmjs.org/x/-/x-${version}.tgz`,
		integrity: `sha512-${version}`,
		...(dependencies === undefined ? {} : { dependencies }),
		...flags,
	};
}

/**
 * A repository like this one: Pi Roam in apps/roam needs pi-ai (packages/ai) and react; pi-ai needs its own agent-base
 * 9, nested in packages/ai, and gaxios, which needs agent-base 7 from the top; Pi Roam nests its own marked 18.3 under
 * apps/roam, as another workspace keeps marked 18.0 at the top; a dev-only tool and an optional package for another
 * system sit at the top too.
 */
function repository(): Record<string, LockEntry> {
	return {
		"": { name: "repository", workspaces: ["apps/*", "packages/*"] },
		"apps/roam": {
			name: "@earendil-works/pi-roam",
			version: "0.0.1",
			dependencies: { "@earendil-works/pi-ai": "1.9.1", react: "19.3.0", marked: "18.3.0" },
			optionalDependencies: { "@esbuild/linux-x64": "0.28.2" },
			devDependencies: { tool: "1.0.0" },
		},
		"apps/roam/node_modules/marked": registry("18.3.0"),
		"packages/ai": {
			name: "@earendil-works/pi-ai",
			version: "1.9.1",
			dependencies: { "agent-base": "9.0.0", gaxios: "7.1.4" },
		},
		"packages/ai/node_modules/agent-base": registry("9.0.0"),
		"node_modules/@earendil-works/pi-roam": { resolved: "apps/roam", link: true },
		"node_modules/@earendil-works/pi-ai": { resolved: "packages/ai", link: true },
		"node_modules/agent-base": registry("7.1.4"),
		"node_modules/gaxios": registry("7.1.4", { "agent-base": "^7.1.2" }),
		"node_modules/react": registry("19.3.0"),
		"node_modules/marked": registry("18.0.11", undefined, { dev: true }),
		"node_modules/tool": registry("1.0.0", undefined, { dev: true }),
		"node_modules/@esbuild/linux-x64": registry("0.28.2", undefined, { optional: true }),
	};
}

const TARBALLS = new Map<string, Tarball>([
	["@earendil-works/pi-roam", { spec: "file:/out/tarballs/p4.tgz", integrity: "sha512-p4" }],
	["@earendil-works/pi-ai", { spec: "file:/out/tarballs/pi-ai.tgz", integrity: "sha512-ai" }],
]);

/** The install's lock for the repository lock of `packages`. */
function lockOf(packages: Record<string, LockEntry>, tarballs = TARBALLS): Lock {
	return releaseLock({ lockfileVersion: 3, packages }, "apps/roam", tarballs);
}

describe("the lock of a release's install", () => {
	it("holds Pi Roam's run-time packages at the repository's versions, hoisted, a second version nested", () => {
		const { packages } = lockOf(repository());
		assert.deepEqual(
			Object.keys(packages),
			[
				"",
				"node_modules/@earendil-works/pi-ai",
				"node_modules/@earendil-works/pi-ai/node_modules/agent-base",
				"node_modules/@earendil-works/pi-roam",
				"node_modules/@esbuild/linux-x64",
				"node_modules/agent-base",
				"node_modules/gaxios",
				"node_modules/marked",
				"node_modules/react",
			],
			"the install's places",
		);
		assert.equal(
			packages["node_modules/marked"]!.version,
			"18.3.0",
			"Pi Roam's own marked, hoisted: the only one Pi Roam needs",
		);
		assert.equal(packages["node_modules/agent-base"]!.version, "7.1.4", "the top's agent-base stays at the top");
		assert.equal(packages["node_modules/@earendil-works/pi-ai/node_modules/agent-base"]!.version, "9.0.0");
		assert.deepEqual(packages[""], { dependencies: { "@earendil-works/pi-roam": "file:/out/tarballs/p4.tgz" } });
	});

	it("takes the workspace packages from their tarballs, without their names, and keeps the other entries as they are", () => {
		const { packages } = lockOf(repository());
		const piAi = packages["node_modules/@earendil-works/pi-ai"]!;
		assert.equal(piAi.resolved, "file:/out/tarballs/pi-ai.tgz");
		assert.equal(piAi.integrity, "sha512-ai");
		assert.equal(piAi.name, undefined);
		assert.equal(piAi.version, "1.9.1");
		assert.equal(packages["node_modules/@earendil-works/pi-roam"]!.resolved, "file:/out/tarballs/p4.tgz");
		assert.deepEqual(packages["node_modules/react"], repository()["node_modules/react"]);
		assert.equal(
			packages["node_modules/@esbuild/linux-x64"]!.optional,
			true,
			"another system's package stays optional",
		);
		assert.equal(packages["node_modules/tool"], undefined, "a dev-only package is no run-time one");
	});

	it("refuses a package Pi Roam needs that the lock does not hold, but not an optional one", () => {
		const missing = repository();
		delete missing["node_modules/gaxios"];
		assert.throws(() => lockOf(missing), /packages\/ai needs gaxios, which the lock does not hold/);
		const optional = repository();
		delete optional["node_modules/@esbuild/linux-x64"];
		assert.equal(lockOf(optional).packages["node_modules/@esbuild/linux-x64"], undefined);
	});

	it("refuses a workspace package without a tarball", () => {
		const tarballs = new Map([...TARBALLS].filter(([name]) => name !== "@earendil-works/pi-ai"));
		assert.throws(() => lockOf(repository(), tarballs), /@earendil-works\/pi-ai has no tarball/);
	});

	it("refuses a tree in which a dependency would find another version than in the repository", () => {
		// gaxios nested in packages/ai finds pi-ai's agent-base 9 there; hoisted, it would find the top's 7, which
		// Pi Roam's proxy keeps needing.
		const nested = repository();
		nested["packages/ai/node_modules/gaxios"] = nested["node_modules/gaxios"]!;
		delete nested["node_modules/gaxios"];
		nested["node_modules/proxy"] = registry("1.0.0", { "agent-base": "^7.1.2" });
		nested["apps/roam"] = {
			...nested["apps/roam"],
			dependencies: { ...nested["apps/roam"]!.dependencies, proxy: "1.0.0" },
		};
		assert.throws(
			() => lockOf(nested),
			/node_modules\/gaxios would not find agent-base at node_modules\/@earendil-works\/pi-ai\/node_modules\/agent-base/,
			"a tree that resolves another version is refused",
		);
	});
});
