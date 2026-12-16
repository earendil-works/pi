// Tests of a page's plugin stylesheets that wait out their 10 s bound in a real browser (Chromium; skipped without
// one): one that loads past it applies later without another update; a stalled one ends the wait at 10 s, and at the
// client's stop, which removes what it prepared. The rest are in styles.test.ts (split so that no one file is the
// suite's slowest).

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { CHROMIUM } from "./browser.ts";
import { color, linksOf, partPlugin, stylesheetPage } from "./support.ts";

describe.skipIf(CHROMIUM === undefined)("a page's plugin stylesheets", () => {
	const view = stylesheetPage();
	const { hold, release, started, edit } = view;

	it("applies a stylesheet that loads after its 10 s, without another update", async () => {
		const app = await started({ g: partPlugin("part-g", "v1", ".g { color: rgb(1, 1, 1); }") });
		try {
			await hold("g.", { kind: "delay", ms: 12_000 });
			await edit(app, "g", partPlugin("part-g", "v2", ".g { color: rgb(5, 5, 5); }"));
			await view.browser.wait('document.getElementById("part-g").textContent === "v2"');
			expect(
				await view.browser.evaluate<unknown[]>(
					'globalThis.errors.filter((error) => error.kind === "stylesheet_failed").map(({ reason }) => reason)',
				),
			).toEqual(["timeout"]);
			await view.browser.wait(`${color("part-g")} === "rgb(5, 5, 5)"`);
		} finally {
			await release();
			await app.app.close(context);
		}
	});

	it("ends the wait for a stalled stylesheet after 10 s, and at the client's stop, which removes what it prepared", async () => {
		const app = await started({ h: partPlugin("part-h", "v1", ".h { color: rgb(3, 3, 3); }") });
		try {
			await hold("h.", { kind: "stall" });
			const start = Date.now();
			await edit(app, "h", partPlugin("part-h", "v2", ".h { color: rgb(4, 4, 4); }"));
			await view.browser.wait('document.getElementById("part-h").textContent === "v2"');
			expect(Date.now() - start).toBeGreaterThan(9_000);
			// Stalled again, then the client stops: its update ends there, the new code never loaded.
			await edit(app, "h", partPlugin("part-h", "v3", ".h { color: rgb(5, 5, 5); }"));
			await view.browser.wait(`(${linksOf("h")}).some((link) => link.endsWith(" not all"))`);
			const before = await view.browser.evaluate<string[]>(linksOf("h"));
			const stopped = await view.browser.evaluate<number>(
				"(async () => { const at = performance.now(); await globalThis.stop(); return performance.now() - at; })()",
			);
			expect(stopped).toBeLessThan(2_000);
			// The prepared link went; the stalled requests finishing now change nothing.
			const kept = await view.browser.evaluate<string[]>(linksOf("h"));
			expect(kept).toEqual(before.filter((link) => !link.endsWith(" not all")));
			await release();
			await new Promise((resolve) => setTimeout(resolve, 500));
			expect(await view.browser.evaluate<string[]>(linksOf("h"))).toEqual(kept);
		} finally {
			await release();
			await app.app.close(context);
		}
	});
});
