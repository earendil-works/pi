// Tests of positions in published scripts (`script-positions.ts`): a frame's function named by the map at its
// declaration (the minified name the stack shows given; none when it isn't there), the identifier at the position
// named without it, and a script's parsed map collected with the last set keeping the script.

import { describe, expect, it } from "vitest";
import { PublishedScripts } from "../../../src/node/surfaces/published.ts";
import { expectCollected } from "../../support.ts";
import { framesOf, textOf, throwingPlugin } from "./page-scripts.ts";

const PREFIX = "/_chord/web/";

describe("names", () => {
	it("name a frame's function by the map at its declaration; without it, the identifier at the position", async () => {
		const published = new PublishedScripts(PREFIX, "b");
		published.publish([await throwingPlugin("notes")]);
		const { url } = published.set.plugins[0]!;
		const [thrown] = framesOf(textOf(published.file(url)!.bytes), url, "notes");
		// Minified: the stack names another function than the source's.
		expect(thrown!.fn).not.toBe("TitleBarView");
		expect(published.pagePosition(thrown!.url, thrown!.line, thrown!.column, thrown!.fn)?.name).toBe("TitleBarView");
		expect(published.pagePosition(thrown!.url, thrown!.line, thrown!.column)?.name).not.toBe("TitleBarView");
		const unknown = published.pagePosition(thrown!.url, thrown!.line, thrown!.column, "noSuchName");
		expect(unknown).toMatchObject({ source: "web.ts", line: 3 });
		expect(unknown?.name).toBeUndefined();
	});
});

describe("parsed maps", () => {
	it("go with the last set keeping their script", async () => {
		const published = new PublishedScripts(PREFIX, "b");
		published.publish([await throwingPlugin("notes")]);
		const { url } = published.set.plugins[0]!;
		const [thrown] = framesOf(textOf(published.file(url)!.bytes), url, "notes");
		expect(published.pagePosition(thrown!.url, thrown!.line, thrown!.column)).toBeDefined();
		// The script's file: the parsed map is kept by the published script holding it, and goes with it.
		const file = new WeakRef(published.file(url)!);
		for (let index = 0; index < 4; index++) published.publish([await throwingPlugin("notes", `v${index}`)]);
		expect(published.file(url)).toBeUndefined();
		await expectCollected(file);
	});
});
