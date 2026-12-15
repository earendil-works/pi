// Tests of a page's plugin stylesheets (p3 step 0a: `PageStyles`, `styles.ts`) in a real browser (Chromium; skipped
// without one), every frame recorded where it matters: a new stylesheet is fetched inactive before its plugin reloads and
// applied with its new code (a slow one with a renamed class: no frame unstyled), beside its plugin's old one (the
// cascade between plugins kept); a plugin whose new script fails never shows its new stylesheet, not even while another
// plugin's loads; a stylesheet that fails is reported, the new code applied, and loaded again by the next update; a
// reconnect tries a failed plugin's script again with its stylesheet; and the known limitation for UI an object
// contributes while it restarts. Requests for plugin stylesheets are held back through DevTools. The cases that wait out
// the 10 s bound are in styles-timeouts.test.ts (one file was the suite's slowest).
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { CHROMIUM } from "./browser.ts";
import { color, freePort, linksOf, partPlugin, stylesheetPage, versionedEntry, webApp } from "./support.ts";

/** A web plugin contributing a part `<p id="<id>" class="shared">` styled by its global stylesheet `css`. */
function sharedPlugin(id: string, css: string): Record<string, string> {
	return {
		"web.ts": [
			'import { defineFacet } from "@test/app/v1";',
			'import { Parts } from "@test/app/v1/web";',
			'import { createElement } from "react";',
			'import "./shared.css";',
			"export default defineFacet((_host, self) =>",
			`\tself.contribute(Parts, () => createElement("p", { id: ${JSON.stringify(id)}, className: "shared" }, "shared")),`,
			");",
		].join("\n"),
		"shared.css": css,
	};
}

/**
 * A web plugin whose part `<p id="<id>">` an object contributes, the object's routine taking a second to end when the
 * object restarts (its old contribution stays until its successor is live, design §21).
 */
function objectPlugin(id: string, text: string, css: string): Record<string, string> {
	const name = /\.([a-z]+)/.exec(css)![1]!;
	return {
		"web.ts": [
			'import { defineFacet, local } from "@test/app/v1";',
			'import { Parts } from "@test/app/v1/web";',
			'import { createElement } from "react";',
			'import styles from "./part.module.css";',
			'const Part = local("test.object-part", { version: 1, params: {}, members: {} });',
			"export default defineFacet((host) => host.serve(Part, (_params, self) => {",
			"\tself.onLive(async (ctx) => {",
			'\t\tawait new Promise((resolve) => ctx.abortSignal.addEventListener("abort", () => setTimeout(resolve, 1000), { once: true }));',
			"\t});",
			`\tself.contribute(Parts, () => createElement("p", { id: ${JSON.stringify(id)}, className: styles.${name} }, ${JSON.stringify(text)}));`,
			"\treturn {};",
			"}));",
		].join("\n"),
		"part.module.css": css,
	};
}

describe.skipIf(CHROMIUM === undefined)("a page's plugin stylesheets", () => {
	const view = stylesheetPage();
	const { hold, release, started, edit, recordFrames, framesUntil } = view;

	it("loads a slow new stylesheet before the reload: a renamed class is styled in its first frame, the old one never missing", async () => {
		const app = await started({ box: partPlugin("part", "v1", ".box { color: rgb(1, 2, 3); }") });
		try {
			await view.browser.wait(`${color("part")} === "rgb(1, 2, 3)"`);
			await hold("box", { kind: "delay", ms: 1500 });
			await recordFrames("part");
			await edit(app, "box", partPlugin("part", "v2", ".frame { color: rgb(4, 5, 6); }"));
			const frames = await framesUntil("v2 rgb(4, 5, 6)");
			expect([...new Set(frames)]).toEqual(["v1 rgb(1, 2, 3)", "v2 rgb(4, 5, 6)"]);
			// The old code kept showing (styled) while the new sheet loaded.
			expect(frames.filter((frame) => frame === "v1 rgb(1, 2, 3)").length).toBeGreaterThan(10);
			// The old one goes once the page has drawn the new code.
			await view.browser.wait(`(${linksOf("box")}).length === 1`);
		} finally {
			await release();
			await app.app.close(context);
		}
	});

	it("inserts a plugin's new stylesheet beside its old one: the cascade between plugins stays", async () => {
		const app = await started({
			a: sharedPlugin("part-a", ".shared { color: rgb(200, 0, 0); }"),
			b: sharedPlugin("part-b", ".shared { color: rgb(0, 0, 200); }"),
		});
		try {
			// `b` comes after `a`: its rule wins for every `.shared`.
			await view.browser.wait(`${color("part-a")} === "rgb(0, 0, 200)"`);
			const [before] = await view.browser.evaluate<string[]>(linksOf("a"));
			// Only `a`'s stylesheet changes (its script does not): a new stylesheet all the same.
			await edit(app, "a", { "shared.css": ".shared { color: rgb(200, 0, 0); border-top: 1px solid; }" });
			await view.browser.wait(
				`(${linksOf("a")}).length === 1 && (${linksOf("a")})[0] !== ${JSON.stringify(before)}`,
			);
			expect(await view.browser.evaluate<string>(color("part-a"))).toBe("rgb(0, 0, 200)");
			expect(
				await view.browser.evaluate<string>('getComputedStyle(document.getElementById("part-a")).borderTopStyle'),
			).toBe("solid");
		} finally {
			await app.app.close(context);
		}
	});

	it("never shows the new stylesheet of a plugin whose new script fails, not while another plugin's loads either", async () => {
		const app = await started({
			c: partPlugin("part-c", "v1", ".c { color: rgb(7, 7, 7); }"),
			d: partPlugin("part-d", "v1", ".d { color: rgb(1, 1, 1); }"),
		});
		try {
			await view.browser.wait(`${color("part-c")} === "rgb(7, 7, 7)"`);
			const before = await view.browser.evaluate<string[]>(linksOf("c"));
			// One rollout: `c`'s new script fails, `d`'s stylesheet takes a second.
			await hold("d.", { kind: "delay", ms: 1000 });
			await recordFrames("part-c");
			for (const [name, text] of Object.entries(partPlugin("part-c", "v2", ".c { color: rgb(8, 8, 8); }", true)))
				await writeFile(join(app.root, "c", name), text);
			while (!app.app.plugins.state.value.dirty.includes("c"))
				await new Promise((resolve) => setTimeout(resolve, 10));
			await edit(app, "d", partPlugin("part-d", "v2", ".d { color: rgb(2, 2, 2); }"));
			await view.browser.wait('document.getElementById("part-d").textContent === "v2"');
			const frames = await framesUntil("v1 rgb(7, 7, 7)");
			expect([...new Set(frames)]).toEqual(["v1 rgb(7, 7, 7)"]);
			expect(await view.browser.evaluate<string[]>(linksOf("c"))).toEqual(before);
			expect(await view.browser.evaluate<unknown[]>("globalThis.errors.map(({ kind }) => kind)")).toContain(
				"plugins",
			);
		} finally {
			await release();
			await app.app.close(context);
		}
	});

	it("reports a stylesheet that fails, applies the new code, and loads the stylesheet again with the next update", async () => {
		const app = await started({
			e: partPlugin("part-e", "v1", ".e { color: rgb(1, 1, 1); }"),
			f: partPlugin("part-f", "v1", ".f { color: rgb(3, 3, 3); }"),
		});
		try {
			await hold("e.", { kind: "fail" });
			await edit(app, "e", partPlugin("part-e", "v2", ".e { color: rgb(2, 2, 2); }"));
			await view.browser.wait('document.getElementById("part-e").textContent === "v2"');
			expect(
				await view.browser.evaluate<unknown[]>(
					'globalThis.errors.filter((error) => error.kind === "stylesheet_failed").map(({ plugin, reason }) => [plugin, reason])',
				),
			).toEqual([["e", "error"]]);
			// The old stylesheet goes once the page drew a frame after the reload, not with the new code (ERNDL-1412: read
			// right after the code, a loaded page still had it).
			await view.browser.wait(`${color("part-e")} === "rgb(0, 0, 0)"`);
			// The server is reachable again; another plugin's update loads `e`'s stylesheet (the same URL) again.
			await release();
			await edit(app, "f", partPlugin("part-f", "v2", ".f { color: rgb(4, 4, 4); }"));
			await view.browser.wait(`${color("part-e")} === "rgb(2, 2, 2)"`);
			await view.browser.wait(`(${linksOf("e")}).length === 1`);
		} finally {
			await release();
			await app.app.close(context);
		}
	});

	it("loads a stylesheet that failed at the page's first load (HTTP 503) again with the next update", async () => {
		await hold("m.", { kind: "status", status: 503 });
		const app = await started({
			m: partPlugin("part-m", "v1", ".m { color: rgb(6, 6, 6); }"),
			n: partPlugin("part-n", "v1", ".n { color: rgb(1, 1, 1); }"),
		});
		try {
			expect(await view.browser.evaluate<string>(color("part-m"))).toBe("rgb(0, 0, 0)");
			// The server answers again; another plugin's update loads `m`'s stylesheet (the same URL) again.
			await release();
			await edit(app, "n", partPlugin("part-n", "v2", ".n { color: rgb(2, 2, 2); }"));
			await view.browser.wait(`${color("part-m")} === "rgb(6, 6, 6)"`);
			await view.browser.wait(`(${linksOf("m")}).length === 1`);
		} finally {
			await release();
			await app.app.close(context);
		}
	});

	it("tries a failed plugin's script again at a reconnect, with its stylesheet, never one without the other", async () => {
		const port = await freePort();
		const first = await started({ k: partPlugin("part-k", "v1", ".k { color: rgb(1, 1, 1); }") }, port);
		await recordFrames("part-k");
		await edit(first, "k", partPlugin("part-k", "v2", ".k { color: rgb(2, 2, 2); }", true));
		await view.browser.wait('globalThis.errors.some((error) => error.kind === "plugins")');
		expect(await view.browser.evaluate<string>(color("part-k"))).toBe("rgb(1, 1, 1)");
		// The script may load now; the server restarts with the same set, and the page reconnects.
		await view.browser.evaluate("globalThis.partReady = true");
		await first.app.close(context);
		const second = await webApp(await versionedEntry("1"), port, { dataDir: first.dataDir, root: first.root });
		try {
			const frames = await framesUntil("v2 rgb(2, 2, 2)");
			expect(
				frames
					.filter((frame) => frame !== "none")
					.every((frame) => ["v1 rgb(1, 1, 1)", "v2 rgb(2, 2, 2)"].includes(frame)),
			).toBe(true);
		} finally {
			await second.app.close(context);
		}
	});

	// A known limitation, kept visible: an object keeps its old contribution until its successor is live (design §21),
	// but the old stylesheet is retired once the page drew a frame after the reload. If this starts failing because the
	// old part stays styled, retirement learned when a plugin's restarts end: update the README, design §21 and this test.
	it("shows UI an object contributes unstyled while that object restarts (known limitation)", async () => {
		const app = await started({ obj: objectPlugin("part-o", "v1", ".old { color: rgb(1, 2, 3); }") });
		try {
			await view.browser.wait(`${color("part-o")} === "rgb(1, 2, 3)"`);
			await recordFrames("part-o");
			await edit(app, "obj", objectPlugin("part-o", "v2", ".fresh { color: rgb(4, 5, 6); }"));
			const frames = await framesUntil("v2 rgb(4, 5, 6)");
			expect(frames).toContain("v1 rgb(0, 0, 0)");
		} finally {
			await app.app.close(context);
		}
	});
});
