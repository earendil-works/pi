// p4's bases hold only the base's own code: of p4's files, the page's base bundle, the session workers' base and the
// server's own code read files under `src/` only (and the page's pinned Markdown packages). No built-in plugin's file is an input
// of a base, so an edit of one (its contract included) is a plugin reload, never "restart needed": a plugin's contract
// reaches other plugins as a copy bundled into their facets. What else the bases read (Chord's, Durable's, pi-ai's
// sources) is outside p4 and not listed.

import assert from "node:assert/strict";
import { relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { buildBase, nodeBaseInputs, processConditions, WEB_PREFIX } from "@earendil-works/chord/surfaces";
import { WEB_ENTRY, WORKER } from "../src/install.ts";

/** This checkout's `apps/p4`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** Of a base's files, p4's own, relative to `apps/p4`, sorted. */
function ownFiles(inputs: ReadonlyMap<string, string>): string[] {
	return [...inputs.keys()]
		.filter((path) => !relative(APP, path).startsWith(".."))
		.map((path) => relative(APP, path))
		.sort();
}

/**
 * The packages p4 pins apart from the workspace's, installed under `apps/p4`: Elanor's Markdown and its CJK rules,
 * which take the page's own Marked as their peer.
 */
const PINNED = [
	"node_modules/@earendil-works/elanor-markdown/",
	"node_modules/marked/",
	"node_modules/marked-cjk-friendly/",
];

/** Checks that a base's own files are the base's: under `src/` (and the page's pinned packages), no plugin's. */
function assertBase(files: readonly string[]): void {
	for (const file of files) {
		assert.ok(file.startsWith("src/") || PINNED.some((pinned) => file.startsWith(pinned)), `${file} is no base file`);
	}
}

describe("the bases", () => {
	it("the page's base bundle reads the base's files only", async () => {
		const base = await buildBase(WEB_ENTRY, "browser", WEB_PREFIX, {}, context);
		assertBase(ownFiles(base.inputs));
	});

	it("the session workers' base reads the base's files only", async () => {
		const inputs = await nodeBaseInputs(WORKER.entry, processConditions(WORKER.execArgv, undefined), context);
		assertBase(ownFiles(inputs));
	});

	it("the server's own code reads the base's files only", async () => {
		const bin = fileURLToPath(new URL("../src/bin.ts", import.meta.url));
		const inputs = await nodeBaseInputs(bin, processConditions(["--conditions=source"], undefined), context);
		assertBase(ownFiles(inputs));
	});
});
