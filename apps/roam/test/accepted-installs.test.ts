// Apply accepts the install (`src/accepted-installs.ts`): before an apply builds, each plugin it takes that Chord marks
// for install counts as installed (`Plugins.installed`), once per install top; one outside a targeted apply's scope, or
// sharing its install top with a plugin that lists `chord.external` packages (only a restart loads those anew), stays
// marked.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import type { Plugin } from "@earendil-works/chord/plugins";
import { acceptInstalls, type InstallMarks, needsRestart } from "../src/accepted-installs.ts";

/** A discovered plugin `name` installing at `top`, listing `external` packages. */
function found(name: string, top: string, external: readonly string[] = []): Plugin {
	return {
		name,
		dir: `/root/${name}`,
		root: "/root",
		repo: `/root/${name.split("/")[0]}`,
		required: false,
		layout: "directory",
		facets: { server: `/root/${name}/server.ts` },
		package: { dir: top, top, dependencies: ["left-pad"], external, hash: "h" },
	};
}

/**
 * A stand-in of Chord's plugins over `plugins`, `marked` asking for an install: `installed` clears the mark of every
 * plugin sharing the install top, and records the names it was called with.
 */
function standIn(plugins: readonly Plugin[], marked: readonly string[]) {
	let install = [...marked];
	const calls: string[] = [];
	const stand: InstallMarks = {
		state: {
			get value() {
				return { install };
			},
		},
		discovery: { plugins },
		installed: async (name) => {
			calls.push(name);
			const top = plugins.find((plugin) => plugin.name === name)?.package?.top;
			install = install.filter((each) => plugins.find((plugin) => plugin.name === each)?.package?.top !== top);
		},
	};
	return { stand, calls, install: () => install };
}

describe("acceptInstalls", () => {
	it("counts each marked plugin as installed, once per install top", async () => {
		const plugins = [found("suite/a", "/root/suite"), found("suite/b", "/root/suite"), found("c", "/root/c")];
		const { stand, calls, install } = standIn(plugins, ["suite/a", "suite/b", "c"]);
		await acceptInstalls(stand, () => true, context);
		assert.deepEqual(calls, ["suite/a", "c"]);
		assert.deepEqual(install(), []);
	});

	it("leaves a plugin outside the apply's scope marked", async () => {
		const plugins = [found("a", "/root/a"), found("b", "/root/b")];
		const { stand, calls, install } = standIn(plugins, ["a", "b"]);
		await acceptInstalls(stand, (name) => name === "b", context);
		assert.deepEqual(calls, ["b"]);
		assert.deepEqual(install(), ["a"]);
	});

	it("leaves marked every plugin sharing an install top with chord.external packages: a restart loads them", async () => {
		const plugins = [
			found("suite/a", "/root/suite"),
			found("suite/native", "/root/suite", ["better-sqlite3"]),
			found("c", "/root/c"),
		];
		const { stand, calls, install } = standIn(plugins, ["suite/a", "suite/native", "c"]);
		await acceptInstalls(stand, () => true, context);
		assert.deepEqual(calls, ["c"]);
		assert.deepEqual(install(), ["suite/a", "suite/native"]);
		const discovery = stand.discovery;
		assert.deepEqual(
			["suite/a", "suite/native", "c", "gone"].map((name) => needsRestart(discovery, name)),
			[true, true, false, false],
		);
	});
});
