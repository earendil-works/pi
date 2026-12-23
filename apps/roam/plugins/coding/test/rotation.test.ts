// A session in the coding app over a turn of the phone, in a browser (skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`). The sizes are an iPhone 18 Pro's, as the app's web view gave them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";

/** A test plugin that writes an answer. */
const ANSWER = fileURLToPath(new URL("../../../test/plugins/transcript-answer/", import.meta.url));

const UPRIGHT = { width: 402, height: 874, phone: true };
const FIELD = "[data-composer] [data-message]";

/** The reader's place: the row at the transcript's top, by its anchor, and the share of it above. */
const PLACE = `(() => {
	const scroller = document.querySelector("[data-transcript-scroller]");
	const top = scroller.getBoundingClientRect().top;
	const row = [...scroller.querySelectorAll("[data-scroll-anchor]")].find((row) => row.getBoundingClientRect().bottom > top + 1);
	const box = row.getBoundingClientRect();
	return { row: row.dataset.scrollAnchor, above: (top - box.top) / box.height };
})()`;

/** Waits until the list has not scrolled for 30 frames: a fling over, and the list's own rest after it. */
const RESTED = `new Promise((done) => {
	const scroller = document.querySelector("[data-transcript-scroller]");
	let [top, still] = [scroller.scrollTop, 0];
	const look = () => {
		still = scroller.scrollTop === top ? still + 1 : 0;
		top = scroller.scrollTop;
		if (still < 30) requestAnimationFrame(look);
		else done();
	};
	look();
})`;

describe("a short window on a touch laptop", { skip: BROWSER_SKIP }, () => {
	it("keeps Share and the composer footer without a phone keyboard", async () => {
		const w = await codingWorld({ width: 1280, height: 720, phone: true }, "light", "owner");
		const { browser } = w.page;
		const resize = async (width: number, height: number) => {
			await browser.call("Emulation.setDeviceMetricsOverride", {
				width,
				height,
				screenWidth: 1920,
				screenHeight: 1080,
				deviceScaleFactor: 1,
				mobile: false,
			});
			await browser.wait(`innerWidth === ${width} && innerHeight === ${height}`);
		};
		try {
			await resize(1280, 230);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(
				`document.querySelector("[data-coding-here]") && document.querySelector("[data-composer-footer]")`,
			);
			assert.equal(await browser.evaluate(`matchMedia("(pointer: coarse)").matches`), true);
			for (const selector of ["[data-coding-here]", "[data-composer-footer]"])
				assert.equal(
					await browser.evaluate(`document.querySelector("${selector}").checkVisibility()`),
					true,
					selector,
				);
			// Close the keyboard and resize the window together, without blurring the field.
			await resize(1280, 720);
			await browser.click(FIELD);
			await resize(1280, 400);
			await browser.wait(`document.querySelector("[data-composer][data-keyboard-up]") !== null`);
			await resize(1240, 720);
			await browser.evaluate(RESTED);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-composer-footer]").checkVisibility()`),
				true,
			);
		} finally {
			await w.close();
		}
	});
});

describe("a phone turned", { skip: BROWSER_SKIP }, () => {
	it("keeps the phone's form, the composer's focus and draft and the reader's place, its keyboard up", async () => {
		const w = await codingWorld(UPRIGHT, "light", "owner", [ANSWER]);
		const { browser } = w.page;
		/** Shows the page `width` by `height` of the phone's screen, as iOS tells it: upright always. */
		const turn = async (width: number, height: number) => {
			await browser.call("Emulation.setDeviceMetricsOverride", {
				width,
				height,
				screenWidth: UPRIGHT.width,
				screenHeight: UPRIGHT.height,
				deviceScaleFactor: 1,
				mobile: true,
			});
			await browser.wait(`innerWidth === ${width} && innerHeight === ${height}`);
			// Two frames: the resize's own, and the list keeping its row after it.
			await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
		};
		try {
			for (let at = 1; at <= 12; at++)
				await w.page.server.host.root(async (ctx) => {
					const text = `Answer ${at}. ${"The build reads its settings once and keeps them. ".repeat(12)}`;
					return (await ctx.get(TranscriptAnswer, { session: w.deployFix })).answer({ text }, ctx);
				}, context);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelectorAll("[data-transcript-scroller] [data-scroll-anchor]").length > 5`);
			await browser.click(FIELD);
			await turn(402, 490);
			await browser.type(FIELD, "A draft in progress");
			await browser.evaluate(`void (window.field = document.querySelector(${JSON.stringify(FIELD)}))`);
			// Up by a finger, resting in the middle of a message higher than the view.
			await browser.swipe(200, 220, 200, 420);
			await browser.swipe(200, 220, 200, 420);
			await browser.wait(`document.querySelector("[data-transcript-to-end]").hasAttribute("data-shown")`);
			await browser.evaluate(RESTED);
			type Place = { readonly row: string; readonly above: number };
			const place = await browser.evaluate<Place>(PLACE);
			const kept = async (what: string) => {
				assert.deepEqual(
					await browser.evaluate(
						`({ form: document.querySelector("[data-coding-app]").dataset.codingApp, same: window.field.isConnected, focused: window.field.contains(document.activeElement), draft: window.field.textContent })`,
					),
					{ form: "phone", same: true, focused: true, draft: "A draft in progress" },
					what,
				);
			};
			const still = async (what: string) => {
				const now = await browser.evaluate<Place>(PLACE);
				assert.ok(
					now.row === place.row && Math.abs(now.above - place.above) < 0.02,
					`the reader's place, ${what}: ${JSON.stringify(now)}, was ${JSON.stringify(place)}`,
				);
			};
			// The web view turns whole, then the keyboard takes its room again.
			await turn(874, 402);
			await kept("turned");
			await still("turned");
			await turn(874, 122);
			await kept("turned over the keyboard");
			const seen = await browser.evaluate<Record<"bar" | "field" | "send", { top: number; bottom: number }>>(
				`Object.fromEntries(Object.entries({ bar: "[data-title-bar]", field: "[data-composer-field]", send: "[data-composer-send]" }).map(([name, at]) => [name, document.querySelector(at).getBoundingClientRect().toJSON()]))`,
			);
			assert.ok(
				seen.bar.top >= 0 &&
					seen.field.top >= seen.bar.bottom &&
					seen.field.bottom <= 122 &&
					seen.send.bottom <= 122,
				`the bar and the field in view: ${JSON.stringify(seen)}`,
			);
			await turn(402, 490);
			await kept("upright again");
			await still("upright again");
			await browser.wait(`document.querySelector("[data-coding-strip]").checkVisibility()`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
