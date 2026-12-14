// The page view (`page-view.tsx`, `page-frame.tsx`) in a browser (skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`), at both widths, light and dark: the newest version runs in its frame, scripts on, its document out
// of the Pi page's reach (an origin of its own); what it hits (a console error, an uncaught error) reaches the page's
// `errors` once each, with its kind, as the person viewing reported it; a new version shows in its place, and the older one is a step
// back. Shots in `SHOTS` (`html-pages-view-<look>`).

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, SHOTS, within } from "@earendil-works/p4/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "../../../test/hooks-world.ts";
import { LOOKS, type Look } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { HtmlPagesKind, type PageId, PageView } from "../contract.ts";

/** A page that draws with its script, logs an error and throws one. */
const BROKEN = `<!doctype html><html><head><title>Q3</title></head><body style="font: 16px sans-serif">
<h1 id="title">Loading</h1><p>Revenue by month</p>
<script>
document.getElementById("title").textContent = "Q3 chart";
console.error("chart data missing");
setTimeout(() => { undefinedFunction(); }, 0);
</script></body></html>`;

/** Its fixed next version. */
const FIXED = `<!doctype html><html><head></head><body><h1 id="title">Fixed</h1></body></html>`;

describe("the page view, in a browser", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		const at = `${look.viewport.phone ? "phone" : "desktop"}, ${look.colorScheme}`;
		it(`runs the newest version sandboxed, reports what it hit, follows a new version (${at})`, async () => {
			const w = await hooksWorld(look);
			try {
				await view(w, look);
			} finally {
				await closeChecked(w);
			}
		});
	}
});

/** The case, on world `w`. */
async function view(w: HooksWorld, look: Look): Promise<void> {
	const page = await w.page.server.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					HtmlPagesKind,
					{ name: "Q3", workspace: w.team, input: { html: BROKEN }, by: BY },
					ctx,
				)
			).thing,
		context,
	);
	await w.probe("view", { w: w.team, t: page, part: PageView });
	await w.shows('iframe[data-html-pages-frame="1"]');
	// The frame's document is another origin's: the page can't reach into it, nor it into the page.
	assert.equal(await w.value(`document.querySelector("iframe[data-html-pages-frame]").contentDocument`), null);
	const errors = await w.page.server.host.root(async (ctx) => {
		const ref = await ctx.get(HtmlPagesKind.contract, { workspace: w.team, thing: page as PageId });
		const reported = await until(ref.errors!, ({ errors }) => errors.length === 2, within("two errors", ctx));
		return reported.errors;
	}, context);
	assert.equal(errors[0]?.text, "chart data missing");
	assert.match(errors[1]?.text ?? "", /undefinedFunction is not defined/);
	// Each with its kind as the bridge saw it, and the person whose browser ran the page.
	assert.deepEqual(
		errors.map(({ kind, by }) => [kind, by.kind]),
		[
			["console", "person"],
			["uncaught", "person"],
		],
	);
	await mkdir(SHOTS, { recursive: true });
	const shot = `${look.viewport.phone ? "phone" : "desktop"}-${look.colorScheme}`;
	await w.page.browser.screenshot(join(SHOTS, `html-pages-view-${shot}.png`));
	await w.page.server.host.root(async (ctx) => {
		const ref = await ctx.get(HtmlPagesKind.contract, { workspace: w.team, thing: page as PageId });
		await ref.writeVersion!({ html: FIXED }, ctx);
	}, context);
	await w.shows('iframe[data-html-pages-frame="2"]');
	await w.shows('[data-html-pages-version="2"]');
	assert.equal(await w.gone("[data-html-pages-errors]"), true, "the new version has no errors");
	await w.page.browser.evaluate(`document.querySelector("[data-html-pages-older]").click()`);
	await w.shows('iframe[data-html-pages-frame="1"]');
	await w.shows("[data-html-pages-newest]");
}
