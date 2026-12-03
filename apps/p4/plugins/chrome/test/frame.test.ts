// The frame (`frame.tsx`) in a browser: the page host asked once, the bar around the main area, the view keeping its
// place, inset as the bar is (a whole-page view to the window's edges), at both widths; `/me` and an unknown path the
// chrome's own; home without an app says there is nothing yet, its address as it is; the things plugin's page hold of
// the install's default app is held from the page's start, whatever the address (the page's holds across navigations:
// `workspace-switcher.test.ts`, `hold-boundary.test.ts`). The page's view host is bound to the chrome's own pages too:
// a page-level open pending on `/me` is dropped at Back, and its refusal shows there until the next move; one owner
// binds it, so another reader of the page, mounted or gone, changes nothing. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, openPage, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import {
	gatedFrames,
	gateFrames,
	heldFrames,
	recordFrames,
	releaseFrames,
	sentFrames,
	sentHolds,
} from "../../things/test/page-world.ts";
import { at, chromePage, pathTo } from "./chrome-page.ts";

describe("the frame", { skip: BROWSER_SKIP }, () => {
	it("shows the bar around the page's view", async () => {
		await chromePage("anna", async (page, { pi, A, C }) => {
			await page.open(`/w/${pi}/${A}/${C}?app=test-app.app`);
			await page.browser.wait(`document.querySelector("[data-top-bar]") !== null`);
			await page.browser.wait(`document.querySelector("[data-app] [data-items]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-frame]").dataset.frame`), "app");
		});
	});

	it("draws /me and an unknown path itself", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/me");
			await page.browser.wait(`document.querySelector("[data-me]") !== null`);
			await page.open("/me/elsewhere");
			await page.browser.wait(`document.querySelector("[data-note='notFound']") !== null`);
			await at(page, "/me/elsewhere");
		});
	});

	it("holds the install's default app from the page's start, whatever the address", async () => {
		await chromePage("anna", async (page, { pi, A }) => {
			await recordFrames(page);
			await page.open(`/w/${pi}/${A}?view=test-app.wide`);
			await page.browser.wait(`document.querySelector("[data-wide]") !== null`);
			const holds = (await sentHolds(page)).filter(({ contract }) => contract === "things.default-app");
			assert.equal(holds.length, 1);
		});
	});

	it("says there is nothing yet at home when no app is registered", async () => {
		const page = await openPage(
			{
				plugins: [],
				as: { kind: "person", id: "anna", name: "anna" },
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-note='nothingToShow']") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-frame]").dataset.frame`), "nothing");
			// No app to pin: the address stays as it is.
			assert.equal(await page.browser.evaluate("location.pathname + location.search"), "/");
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	// b1311's real-frame screenshots, ERNDL-1271 round 2: main-area views sat flush against the window's edge.
	for (const [width, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`insets a main-area view as the bar is, and a whole-page view not at all (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					const padding = `(() => {
						const main = getComputedStyle(document.querySelector("[data-frame] > main"));
						const bar = document.querySelector("[data-top-bar]");
						return {
							inline: main.paddingInlineStart,
							end: main.paddingInlineEnd,
							block: main.paddingBlockStart,
							bar: bar === null ? null : getComputedStyle(bar).paddingInlineStart,
						};
					})()`;
					await page.open(`/w/${pi}/${A}?view=test-app.wide`);
					await page.browser.wait(`document.querySelector("[data-wide]") !== null`);
					const main = await page.browser.evaluate<{ inline: string; end: string; block: string; bar: string }>(
						padding,
					);
					assert.equal(main.inline, main.bar, JSON.stringify(main));
					assert.equal(main.end, main.bar, JSON.stringify(main));
					assert.notEqual(main.inline, "0px", JSON.stringify(main));
					assert.notEqual(main.block, "0px", JSON.stringify(main));
					await page.open(`/w/${pi}/${A}?view=test-app.whole`);
					await page.browser.wait(`document.querySelector("[data-whole]") !== null`);
					const whole = await page.browser.evaluate<{ inline: string; block: string }>(padding);
					assert.deepEqual([whole.inline, whole.block], ["0px", "0px"]);
				},
				{ viewport },
			);
		});
	}
});

describe("the page's view host on the chrome's own pages", { skip: BROWSER_SKIP }, () => {
	/** Waits for the page opener (`test/plugins/page-opener`) and has it open `workspace` through the page's host. */
	async function open(page: OpenedPage, workspace: string): Promise<void> {
		await page.browser.wait(`document.documentElement.dataset.pageOpener !== undefined`);
		await page.browser.evaluate(
			`window.dispatchEvent(new CustomEvent("page-opener.open", { detail: ${JSON.stringify(workspace)} }))`,
		);
	}

	// Astra, round 2: on `/me` nothing bound the page's host to the screen, so Back lost to the late answer.
	it("drops a page-level open pending on /me at Back to another chrome page: its late answer moves nothing", async () => {
		await chromePage(
			"anna",
			async (page, { N }) => {
				await recordFrames(page);
				await page.open("/no-such-screen");
				await page.browser.wait(NOT_FOUND);
				await page.browser.click("[data-account-menu]");
				await page.browser.click("[data-account-me]");
				await page.browser.wait(ME);
				await gateFrames(page, "things.locate");
				await open(page, N);
				await gatedFrames(page);
				const [pending] = await heldFrames(page);
				if (pending?.kind !== "hold") throw new Error("the gate holds no Locate hold first");
				await page.browser.back();
				await page.browser.wait(NOT_FOUND);
				await releaseFrames(page);
				await eventually(
					() => sentFrames(page),
					(frames) => frames.some((frame) => frame.kind === "release" && frame.id === pending.id),
				).catch(() => {
					throw new Error("the dropped open's Locate was never released");
				});
				// Two frames: whatever the answer would have done is done.
				await page.browser.evaluate(
					"new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))",
				);
				assert.equal(await page.browser.evaluate("location.pathname"), "/no-such-screen");
			},
			{ plugins: ["test/plugins/page-opener"] },
		);
	});

	// Astra, round 2: a refusal on `/me` showed nothing.
	it("shows a page-level open's refusal on /me as Not available in place, until the next move", async () => {
		await chromePage(
			"anna",
			async (page) => {
				await page.open("/me");
				await page.browser.wait(ME);
				const before = await page.browser.history();
				await open(page, "missing-id");
				await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
				await at(page, "/me");
				assert.deepEqual((await page.browser.history()).urls, before.urls);
				// The next move (Me again, a new entry) shows the page.
				await page.browser.click("[data-account-menu]");
				await page.browser.click("[data-account-me]");
				await page.browser.wait(ME);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-things-not-available]") === null`),
					true,
				);
			},
			{ plugins: ["test/plugins/page-opener"] },
		);
	});
});

describe("the page's view host and the page's readers", { skip: BROWSER_SKIP }, () => {
	/** Has the test app's opening probe open `id` through the page's view host. */
	async function opening(page: OpenedPage, id: string): Promise<void> {
		await page.browser.evaluate(`document.querySelector("[data-open-id]").value = ""`);
		await page.browser.type("[data-open-id]", id);
		await page.browser.click("[data-open-target]");
	}

	// Opus, round 3, S1: a second `usePageView()` caller bound the host; unmounted, it left the host bound to nothing.
	it("a second usePageView caller neither binds nor unbinds the page's view host, and reads its refusal", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C, secret }) => {
				await page.open(pathTo([pi, A, C], "?app=test-app.app"));
				await page.browser.wait(`document.documentElement.dataset.pageReader === "app"`);
				await opening(page, secret);
				await page.browser.wait(NOT_AVAILABLE);
				await page.browser.wait(`document.documentElement.dataset.pageReader === "denied"`);
				await page.open(pathTo([pi, A, C], "?app=test-app.app"));
				await page.browser.wait(`document.documentElement.dataset.pageReader === "app"`);
				await page.browser.evaluate(`window.dispatchEvent(new Event("page-reader.hide"))`);
				await page.browser.wait(`document.documentElement.dataset.pageReader === undefined`);
				await opening(page, secret);
				await page.browser.wait(NOT_AVAILABLE);
			},
			{ plugins: ["test/plugins/page-reader"] },
		);
	});
});

const ME = `document.querySelector("[data-me]") !== null`;

const NOT_AVAILABLE = `document.querySelector("[data-things-not-available]") !== null`;

const NOT_FOUND = `document.querySelector("[data-note='notFound']") !== null`;
