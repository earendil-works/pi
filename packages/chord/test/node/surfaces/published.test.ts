// Tests of a client kind's published scripts (`published.ts`): one set per publication that changed a plugin, none for
// one that changed nothing, the files of the last four sets served and no older ones (both bounds), a plugin's files
// encoded once and shared by the sets that show it, a failed build keeping its plugin's last script, and what changed
// reported against the set before, and a page's positions looked up in a kept set's files: a plugin's own script, the
// combined file through the part holding the line, nothing for a file no kept set has.

import { describe, expect, it } from "vitest";
import type { BuiltFacet, Plugin, PluginScript } from "../../../src/node/plugins/index.ts";
import { PublishedScripts } from "../../../src/node/surfaces/published.ts";
import { framesOf, ORIGIN, textOf, throwingPlugin } from "./page-scripts.ts";

const PREFIX = "/_chord/web/";

/** Plugin `name`'s script of `text` (its digest the text), with a stylesheet when `css` is given. */
function script(name: string, text: string, css?: string): PluginScript {
	const plugin: Plugin = {
		name,
		dir: `/plugins/${name}`,
		root: "/plugins",
		repo: `/plugins/${name}`,
		required: false,
		layout: "directory",
		facets: { web: `/plugins/${name}/web.ts` },
		package: undefined,
	};
	const built: BuiltFacet = {
		kind: "script",
		plugin: name,
		facet: "web",
		source: `(function(){${text}})`,
		digest: text,
		inputs: [],
		copied: [],
		tops: [],
		links: [],
		...(css === undefined ? {} : { css: { name: "web.css", text: css } }),
		assets: [],
	};
	return { plugin, built };
}

/** Plugin `name`'s failed build. */
function failed(name: string): PluginScript {
	const { plugin } = script(name, "");
	return { plugin, built: { kind: "failed", plugin: name, facet: "web", errors: ["broken"] } };
}

describe("publications", () => {
	it("make one set when a plugin changed, none when nothing did; every set names the base", () => {
		const published = new PublishedScripts(PREFIX, "b1");
		published.publish([script("a", "a1")]);
		const first = published.set;
		expect(first.base).toBe("b1");
		expect(published.publish([script("a", "a1")])).toEqual({
			plugins: { added: [], changed: [], removed: [] },
			failed: [],
		});
		expect(published.set).toBe(first);
		published.publish([script("a", "a2")]);
		expect(published.set).not.toBe(first);
		expect(published.set.base).toBe("b1");
	});

	it("report what changed against the set before; a failed build keeps its plugin's last script", () => {
		const published = new PublishedScripts(PREFIX, "x");
		published.publish([script("a", "a1"), script("b", "b1")]);
		expect(published.publish([script("a", "a2"), failed("b"), script("c", "c1")])).toMatchObject({
			plugins: { added: ["c"], changed: ["a"], removed: [] },
			failed: [{ plugin: "b" }],
		});
		expect(published.set.plugins.map(({ name, digest }) => `${name}@${digest}`)).toEqual(["a@a2", "b@b1", "c@c1"]);
		expect(published.publish([script("a", "a2")]).plugins).toEqual({
			added: [],
			changed: [],
			removed: ["b", "c"],
		});
	});
});

describe("retention", () => {
	it("serves the files of the last four sets and no older one", () => {
		const published = new PublishedScripts(PREFIX, "b");
		const sets = [];
		for (let index = 0; index < 6; index++) {
			published.publish([script("a", `a${index}`)]);
			sets.push(published.set);
		}
		const served = sets.map(
			(set) => published.file(set.combined) !== undefined && published.file(set.plugins[0]!.url) !== undefined,
		);
		expect(served).toEqual([false, false, true, true, true, true]);
	});

	it("encodes a plugin's files once: a set where another plugin changed shares its bytes", () => {
		const published = new PublishedScripts(PREFIX, "b");
		published.publish([script("a", "a1", ".a { color: red }"), script("b", "b1")]);
		const before = published.set;
		const scriptBytes = published.file(before.plugins[0]!.url)!.bytes;
		const styleBytes = published.file(before.plugins[0]!.css!)!.bytes;
		published.publish([script("a", "a1", ".a { color: red }"), script("b", "b2")]);
		const after = published.set;
		expect(after).not.toBe(before);
		expect(published.file(after.plugins[0]!.url)!.bytes).toBe(scriptBytes);
		expect(published.file(after.plugins[0]!.css!)!.bytes).toBe(styleBytes);
	});
});

describe("page positions", () => {
	it("map a plugin's own script's frames to its file and line", async () => {
		const published = new PublishedScripts(PREFIX, "b");
		published.publish([script("alpha", "a1"), await throwingPlugin("notes")]);
		const url = published.set.plugins.find(({ name }) => name === "notes")!.url;
		const [thrown, caller] = framesOf(textOf(published.file(url)!.bytes), url, "notes");
		expect(thrown!.url).toBe(`${ORIGIN}${url}`);
		expect(published.pagePosition(thrown!.url, thrown!.line, thrown!.column)).toMatchObject({
			plugin: "notes",
			source: "web.ts",
			line: 3,
		});
		expect(published.pagePosition(caller!.url, caller!.line, caller!.column)).toMatchObject({
			plugin: "notes",
			source: "web.ts",
			line: 6,
		});
	});

	it("map the combined file's frames through the plugin whose part holds the line", async () => {
		const published = new PublishedScripts(PREFIX, "b");
		published.publish([await throwingPlugin("alpha"), await throwingPlugin("notes")]);
		const { combined } = published.set;
		const text = textOf(published.file(combined)!.bytes);
		const positions = ["alpha", "notes"].map((plugin) => {
			const [thrown] = framesOf(text, combined, plugin);
			expect(thrown!.url).toBe(`${ORIGIN}${combined}`);
			return published.pagePosition(thrown!.url, thrown!.line, thrown!.column);
		});
		expect(positions).toMatchObject([
			{ plugin: "alpha", source: "web.ts", line: 3 },
			{ plugin: "notes", source: "web.ts", line: 3 },
		]);
	});

	it("answer nothing for a set no longer kept, a file of no set, and a line past every part", async () => {
		const published = new PublishedScripts(PREFIX, "b");
		published.publish([await throwingPlugin("notes")]);
		const first = published.set;
		const [thrown] = framesOf(textOf(published.file(first.combined)!.bytes), first.combined, "notes");
		expect(published.pagePosition(thrown!.url, thrown!.line, thrown!.column)).toBeDefined();
		expect(published.pagePosition(`${ORIGIN}${PREFIX}plugins.none.js`, thrown!.line, thrown!.column)).toBeUndefined();
		expect(published.pagePosition(thrown!.url, 10_000, 1)).toBeUndefined();
		for (let index = 0; index < 4; index++) published.publish([await throwingPlugin("notes", `v${index}`)]);
		expect(published.pagePosition(thrown!.url, thrown!.line, thrown!.column)).toBeUndefined();
	});
});
