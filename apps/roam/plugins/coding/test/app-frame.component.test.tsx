// The coding app's frame (`app-frame.tsx`) in a page (`test/coding-page.tsx`): the sidebar's collapse control in
// the rail's foot, first button when expanded, under Inbox and ⚙ when compact, its action named and state in
// `aria-expanded`; the compact rail's top holds New;
// collapsing and opening the sidebar moves no history (neither is a step); a desktop's title bar holds no item of the
// app, the owner's Plugins chip at its end while a plugin changed; the title bar names the session shown only while the
// rail is out of view (a collapsed sidebar, a phone), its place under it, none for Global. The frame in a browser on the real server:
// `app-frame.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { at, codingPage } from "../../../test/coding-page.tsx";
import { absent, gone, here, present } from "../../../test/world-page.tsx";
import { editPlugin, loadPlugin } from "./plugins.node.ts";

const BAR = "[data-title-bar]";
const FOOT = "[data-coding-sidebar] [data-coding-rail-foot]";
const COLLAPSE = `${FOOT} [data-coding-rail-collapse]`;
const RAIL = "[data-coding-sidebar] [data-coding-rail]";
const TOP = "[data-coding-sidebar] [data-coding-compact-top]";

/** The rail foot's controls in order, by their marks. */
function foot(): string[] {
	return [...document.querySelectorAll<HTMLElement>(`${FOOT} > button`)].map((e) =>
		e.dataset.codingRailCollapse !== undefined
			? "collapse"
			: e.dataset.codingInboxEntry !== undefined
				? "inbox"
				: e.dataset.codingThingsSwitch !== undefined
					? "things"
					: e.dataset.codingPiSettings !== undefined
						? "⚙"
						: e.outerHTML.slice(0, 60),
	);
}

describe("the coding app's sidebar", () => {
	it("has Collapse as the first button when expanded and Expand below Inbox and Settings when compact (desktop)", async () => {
		const { page } = await codingPage({ viewport: DESKTOP }, ({ pi, p3, deployFix }) => ({
			address: at([pi, p3, deployFix]),
		}));
		await present(`${FOOT} [data-coding-pi-settings]`);
		await page.loaded();
		assert.deepEqual(foot(), ["collapse", "inbox", "things", "⚙"]);
		assert.ok(document.querySelector(TOP) === null, "no compact top while expanded");
		const control = await present(COLLAPSE);
		assert.equal(control.getAttribute("aria-expanded"), "true");
		assert.equal(control.getAttribute("aria-label"), "Collapse sidebar");
		assert.ok(document.querySelector(`${BAR} [data-coding-rail-collapse]`) === null, "not in the title bar");
		await page.user.click(control);
		await waitFor(() => assert.equal(document.querySelector(COLLAPSE)?.getAttribute("aria-expanded"), "false"));
		assert.equal(document.querySelector(COLLAPSE)?.getAttribute("aria-label"), "Expand sidebar");
		assert.deepEqual(foot(), ["inbox", "⚙", "collapse"]);
		await present(`${TOP} [data-coding-new]`);
		assert.ok(document.activeElement === control, "the same control keeps focus when Settings moves");
	});

	it("moves no history as it collapses and opens: neither is a step (desktop)", async () => {
		const { page } = await codingPage({ viewport: DESKTOP }, ({ pi, p3, deployFix }) => ({
			address: at([pi, p3, deployFix]),
		}));
		await present(RAIL);
		await page.loaded();
		const before = [here(), page.moves.length];
		await page.user.click(await present(COLLAPSE));
		await waitFor(() => assert.equal(document.querySelector(COLLAPSE)?.getAttribute("aria-expanded"), "false"));
		await page.user.click(await present(COLLAPSE));
		await waitFor(() => assert.equal(document.querySelector(COLLAPSE)?.getAttribute("aria-expanded"), "true"));
		await present(RAIL);
		assert.deepEqual([here(), page.moves.length], before, "no move");
	});
});

describe("the app's items in the title bar", () => {
	it("holds no item of the app on a desktop, the owner's Plugins chip at its end while a plugin changed (desktop)", async () => {
		const { page } = await codingPage({ viewport: DESKTOP }, ({ pi, p3, deployFix }) => ({
			address: at([pi, p3, deployFix]),
		}));
		await present(RAIL);
		await present(`${BAR} [data-title-bar-slot="end"]`);
		assert.deepEqual(
			[...document.querySelectorAll(`${BAR} [data-title-bar-slot="items"] :is(button, a):not([hidden])`)].map((e) =>
				e.outerHTML.slice(0, 60),
			),
			[],
			"no item of the app in a desktop's bar",
		);
		await waitFor(() =>
			assert.ok(
				page.frames.holds().some(({ contract }) => contract === ControlPlugins.name),
				"the owner holds the plugins",
			),
		);
		await loadPlugin("probe");
		await page.loaded();
		assert.ok(absent("[data-plugins-chip]"), "no chip while nothing changed");
		await editPlugin("probe");
		await present(`${BAR} [data-title-bar-slot="end"] [data-plugins-chip="changed"]`);
		assert.ok(
			document.querySelector(`${BAR} [data-title-bar-slot="items"] [data-plugins-chip]`) === null,
			"not among the session's items",
		);
	});
});

describe("the screen's title in the title bar", () => {
	const TITLE = `${BAR} [data-title-bar-title]`;

	it("names the session only while the sidebar is collapsed, its place under it (desktop)", async () => {
		const { page, deployFix } = await codingPage({ viewport: DESKTOP }, ({ pi, p3, deployFix }) => ({
			address: at([pi, p3, deployFix]),
		}));
		await present(RAIL);
		await present(`[data-coding-session='${deployFix}']`);
		await page.loaded();
		assert.ok(absent(TITLE), "no title beside the expanded rail");
		await page.user.click(await present(COLLAPSE));
		const title = await present(TITLE);
		await waitFor(() => assert.equal(title.querySelector("h1")?.textContent, "Deploy fix"));
		assert.match(title.textContent ?? "", /p3$/, "its place under it");
		await page.user.click(await present(COLLAPSE));
		await gone(TITLE);
	});

	it("names the session on a phone, its rail a drawer (phone)", async () => {
		await codingPage({ viewport: PHONE }, ({ pi, p3, deployFix }) => ({
			address: at([pi, p3, deployFix]),
		}));
		const title = await present(TITLE);
		await waitFor(() => assert.equal(title.querySelector("h1")?.textContent, "Deploy fix"));
	});
});

describe("the screen's title at Global", () => {
	it("names a session right in Global with no place under it (phone)", async () => {
		const { page } = await codingPage({ viewport: PHONE }, ({ pi, loose }) => ({ address: at([pi, loose]) }));
		const title = await present(`${BAR} [data-title-bar-title]`);
		await waitFor(() => assert.equal(title.querySelector("h1")?.textContent, "Loose ends"));
		await page.loaded();
		assert.equal(title.textContent, "Loose ends", "no Global under it");
	});
});
