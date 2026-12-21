// The widget view (`widget-view.tsx`, `widget-frame.tsx`) in a browser (skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`), at both widths, light and dark: the newest version runs in its frame, scripts on, its document out
// of the Pi page's reach (an origin of its own); what it hits (a console error, an uncaught error) reaches the widget's
// `errors` once each, with its kind, as the person viewing reported it; a new version shows in its place, and the older
// one is a step back. Two frames of one widget (two panes) see each other in `pi.presence`, and a change of `pi.state`
// in one reaches the other. Shots in `SHOTS` (`html-widgets-view-<look>`).

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, SHOTS, within } from "@earendil-works/pi-roam/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "../../../test/hooks-world.ts";
import { DESKTOP_LIGHT, LOOKS, type Look } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { WidgetKind, WidgetView } from "../contract.ts";

/** A widget that draws with its script, logs an error and throws one. */
const BROKEN = `<!doctype html><html><head><title>Q3</title></head><body style="font: 16px sans-serif">
<h1 id="title">Loading</h1><p>Revenue by month</p>
<script>
document.getElementById("title").textContent = "Q3 chart";
console.error("chart data missing");
setTimeout(() => { undefinedFunction(); }, 0);
</script></body></html>`;

/** Its fixed next version. */
const FIXED = `<!doctype html><html><head></head><body><h1 id="title">Fixed</h1></body></html>`;

/**
 * A widget two frames use together, its state as their record: each frame that sees two people in `pi.presence` writes
 * `saw:<its frame>`; once both did, the frame first by id writes `ping`; the other, once its state shows it, writes
 * `got:<its frame>`. Flat keys: two fresh frames never overwrite each other.
 */
const TOGETHER = `<!doctype html><html><body><p>together</p><script>
let me, said = false, pinged = false, got = false;
const go = (state) => {
	if (me === undefined) return;
	const saw = Object.keys(state).filter((key) => key.startsWith("saw:")).map((key) => key.slice(4)).sort();
	if (saw.length === 2 && saw[0] === me.frame && !pinged) { pinged = true; pi.state.change((d) => { d.ping = me.frame; }); }
	if (state.ping !== undefined && state.ping !== me.frame && !got) { got = true; pi.state.change((d) => { d["got:" + me.frame] = state.ping; }); }
};
pi.presence.watch((people) => {
	me = people.find((one) => one.me);
	if (me !== undefined && people.length === 2 && !said) { said = true; pi.state.change((d) => { d["saw:" + me.frame] = 2; }); }
	go(pi.state.value ?? {});
});
pi.state.watch(go);
</script></body></html>`;

describe("the widget view, in a browser", { skip: BROWSER_SKIP }, () => {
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

describe("two frames of one widget, in a browser", { skip: BROWSER_SKIP }, () => {
	it("see each other in pi.presence, and a change in one reaches the other", async () => {
		const w = await hooksWorld(DESKTOP_LIGHT);
		try {
			const widget = await w.page.server.host.root(
				async (ctx) =>
					(
						await makeThing(
							await ctx.get(Things, {}),
							WidgetKind,
							{ name: "Together", workspace: w.team, input: { html: TOGETHER }, by: BY },
							ctx,
						)
					).thing,
				context,
			);
			await w.probe("views", { w: w.team, t: widget, part: WidgetView });
			await w.shows('[data-pane="1"] iframe[data-html-widgets-frame="1"]');
			await w.shows('[data-pane="2"] iframe[data-html-widgets-frame="1"]');
			const state = await w.page.server.host.root(async (ctx) => {
				const ref = await ctx.get(WidgetKind.contract, { workspace: w.team, thing: widget });
				const done = (value: Record<string, unknown>) => Object.keys(value).some((key) => key.startsWith("got:"));
				return (await until(ref.widgetState!, ({ value }) => done(value), within("the ping got", ctx))).value;
			}, context);
			const saw = Object.keys(state).filter((key) => key.startsWith("saw:"));
			assert.equal(saw.length, 2, "each frame saw the other in pi.presence");
			const [gotKey] = Object.keys(state).filter((key) => key.startsWith("got:"));
			// The frame that got it is not the one that pinged: the change crossed from one frame to the other.
			assert.notEqual(gotKey!.slice(4), state.ping);
			assert.equal(state[gotKey!], state.ping);
		} finally {
			await closeChecked(w);
		}
	});
});

/** The case, on world `w`. */
async function view(w: HooksWorld, look: Look): Promise<void> {
	const widget = await w.page.server.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					WidgetKind,
					{ name: "Q3", workspace: w.team, input: { html: BROKEN }, by: BY },
					ctx,
				)
			).thing,
		context,
	);
	await w.probe("view", { w: w.team, t: widget, part: WidgetView });
	await w.shows('iframe[data-html-widgets-frame="1"]');
	// The frame's document is another origin's: the widget can't reach into it, nor it into the widget.
	assert.equal(await w.value(`document.querySelector("iframe[data-html-widgets-frame]").contentDocument`), null);
	const errors = await w.page.server.host.root(async (ctx) => {
		const ref = await ctx.get(WidgetKind.contract, { workspace: w.team, thing: widget });
		const reported = await until(ref.errors!, ({ errors }) => errors.length === 2, within("two errors", ctx));
		return reported.errors;
	}, context);
	assert.equal(errors[0]?.text, "chart data missing");
	assert.match(errors[1]?.text ?? "", /undefinedFunction is not defined/);
	// Each with its kind as the bridge saw it, and the person whose browser ran the widget.
	assert.deepEqual(
		errors.map(({ kind, by }) => [kind, by.kind]),
		[
			["console", "person"],
			["uncaught", "person"],
		],
	);
	await mkdir(SHOTS, { recursive: true });
	const shot = `${look.viewport.phone ? "phone" : "desktop"}-${look.colorScheme}`;
	await w.page.browser.screenshot(join(SHOTS, `html-widgets-view-${shot}.png`));
	await w.page.server.host.root(async (ctx) => {
		const ref = await ctx.get(WidgetKind.contract, { workspace: w.team, thing: widget });
		await ref.writeVersion!({ html: FIXED }, ctx);
	}, context);
	await w.shows('iframe[data-html-widgets-frame="2"]');
	await w.shows('[data-html-widgets-version="2"]');
	assert.equal(await w.gone("[data-html-widgets-errors]"), true, "the new version has no errors");
	await w.page.browser.evaluate(`document.querySelector("[data-html-widgets-older]").click()`);
	await w.shows('iframe[data-html-widgets-frame="1"]');
	await w.shows("[data-html-widgets-newest]");
	const newest = 'document.querySelector("[data-html-widgets-newest]")';
	assert.equal(await w.value(`${newest}.innerText`), "Go to newest");
	await w.page.browser.evaluate(`document.querySelector("[data-html-widgets-view]").style.inlineSize = "228px"`);
	assert.equal(await w.value(`${newest}.innerText`), "Newest");
	const older = await w.page.browser.box("[data-html-widgets-older]");
	const jump = await w.page.browser.box("[data-html-widgets-newest]");
	assert.ok(jump.y < older.y + older.height, "the jump stays on the version row in a narrow pane");
	await w.page.browser.click("[data-html-widgets-newest]");
	await w.shows('iframe[data-html-widgets-frame="2"]');
	assert.equal(await w.gone("[data-html-widgets-newest]"), true);
}
