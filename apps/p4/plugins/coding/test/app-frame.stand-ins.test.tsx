// The coding app's frame (`app-frame.tsx`) on page stand-ins (`coding-stand-ins.tsx`): the sidebar's collapse control in
// the rail's foot, first button when expanded, under ⚙ when compact, its action named and state in `aria-expanded`;
// collapsing and opening the sidebar moves no history (neither is a step); a desktop's title bar holds no item of the
// app, the owner's Plugins chip at its end while a plugin changed; the title bar names the session shown only while the
// rail is out of view (a collapsed sidebar, a phone), its place under it, none for Global. The frame in a browser on the real server:
// `app-frame.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Locate } from "@earendil-works/p4/v1";
import { ControlPlugins, type PluginsStatus } from "@earendil-works/p4/v1/control";
import { DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, standInValue } from "@earendil-works/p4/v1/testing/page";
import { navigate } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, LOOSE, P3, PI, sessionPlace } from "../../../test/coding-stand-ins.tsx";
import { pathTo } from "../../../test/page-tools.ts";
import { CodingApp } from "../contract.ts";
import { Pinned, PinnedSessions } from "../pins.ts";

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

const BAR = "[data-title-bar]";
const FOOT = "[data-coding-sidebar] [data-coding-rail-foot]";
const COLLAPSE = `${FOOT} [data-coding-rail-collapse]`;
const RAIL = "[data-coding-sidebar] [data-coding-rail]";

/** The rail foot's controls in order, by their marks. */
function foot(): string[] {
	return [...document.querySelectorAll<HTMLElement>(`${FOOT} > button`)].map((e) =>
		e.dataset.codingRailCollapse !== undefined
			? "collapse"
			: e.dataset.codingThingsSwitch !== undefined
				? "things"
				: e.dataset.codingInboxEntry !== undefined
					? "inbox"
					: e.dataset.codingPiSettings !== undefined
						? "⚙"
						: e.outerHTML.slice(0, 60),
	);
}

describe("the coding app's sidebar", () => {
	it("has Collapse as the first button when expanded and Expand below Settings when compact (desktop)", async () => {
		page = await codingStandIns({ address: at([PI, P3, DEPLOY_FIX]), viewport: DESKTOP }, context);
		await present(`${FOOT} [data-coding-pi-settings]`);
		assert.deepEqual(foot(), ["collapse", "things", "⚙"]);
		const control = await present(COLLAPSE);
		assert.equal(control.getAttribute("aria-expanded"), "true");
		assert.equal(control.getAttribute("aria-label"), "Collapse sidebar");
		assert.ok(document.querySelector(`${BAR} [data-coding-rail-collapse]`) === null, "not in the title bar");
		await page.user.click(control);
		await waitFor(() => assert.equal(document.querySelector(COLLAPSE)?.getAttribute("aria-expanded"), "false"));
		assert.equal(document.querySelector(COLLAPSE)?.getAttribute("aria-label"), "Expand sidebar");
		assert.deepEqual(foot(), ["inbox", "⚙", "collapse"]);
		assert.ok(document.activeElement === control, "the same control keeps focus when Inbox and Settings move");
		assert.deepEqual(page.errors, []);
	});

	it("moves no history as it collapses and opens: neither is a step (desktop)", async () => {
		page = await codingStandIns({ address: at([PI, P3, DEPLOY_FIX]), viewport: DESKTOP }, context);
		await present(RAIL);
		const before = [page.history.url, page.log.moves.length];
		await page.user.click(await present(COLLAPSE));
		await waitFor(() => assert.equal(document.querySelector(COLLAPSE)?.getAttribute("aria-expanded"), "false"));
		await page.user.click(await present(COLLAPSE));
		await waitFor(() => assert.equal(document.querySelector(COLLAPSE)?.getAttribute("aria-expanded"), "true"));
		await present(RAIL);
		assert.deepEqual([page.history.url, page.log.moves.length], before, "no move");
		assert.deepEqual(page.errors, []);
	});
});

describe("the app's items in the title bar", () => {
	it("holds no item of the app on a desktop, the owner's Plugins chip at its end while a plugin changed (desktop)", async () => {
		// The owner's `pi.control.plugins`: its status the case's, its lists empty.
		const status = standInValue<PluginsStatus>({ kind: "none" });
		page = await codingStandIns(
			{
				address: at([PI, P3, DEPLOY_FIX]),
				viewport: DESKTOP,
				pluginsStatus: status,
			},
			context,
		);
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
				page!.frames.holds().some(({ contract }) => contract === ControlPlugins.name),
				"the owner holds the plugins",
			),
		);
		assert.ok(document.querySelector("[data-plugins-chip]") === null, "no chip while nothing changed");
		status.set({ kind: "changed", count: 1 });
		await present(`${BAR} [data-title-bar-slot="end"] [data-plugins-chip]`);
		assert.ok(
			document.querySelector(`${BAR} [data-title-bar-slot="items"] [data-plugins-chip]`) === null,
			"not among the session's items",
		);
		assert.deepEqual(page.errors, []);
	});
});

describe("the screen's title in the title bar", () => {
	const TITLE = `${BAR} [data-title-bar-title]`;

	it("names the session only while the sidebar is collapsed, its place under it (desktop)", async () => {
		page = await codingStandIns({ address: at([PI, P3, DEPLOY_FIX]), viewport: DESKTOP }, context);
		await present(RAIL);
		await present(`[data-coding-session='${DEPLOY_FIX}']`);
		assert.ok(document.querySelector(TITLE) === null, "no title beside the expanded rail");
		await page.user.click(await present(COLLAPSE));
		const title = await present(TITLE);
		await waitFor(() => assert.equal(title.querySelector("h1")?.textContent, "Deploy fix"));
		assert.match(title.textContent ?? "", /p3$/, "its place under it");
		await page.user.click(await present(COLLAPSE));
		await waitFor(() => assert.ok(document.querySelector(TITLE) === null, "gone as the rail comes back"));
		assert.deepEqual(page.errors, []);
	});

	it("names the session on a phone, its rail a drawer (phone)", async () => {
		page = await codingStandIns({ address: at([PI, P3, DEPLOY_FIX]), viewport: PHONE }, context);
		const title = await present(TITLE);
		await waitFor(() => assert.equal(title.querySelector("h1")?.textContent, "Deploy fix"));
		assert.deepEqual(page.errors, []);
	});
});

describe("the workspace the address is opening", () => {
	const opening = "[data-coding-opening]";
	const pending = (id: string) => `[data-coding-row='${id}'] [aria-busy=true]`;

	it("follows the newest address, not a late answer, and never opens a held row again", async () => {
		const start = ids.session("release-notes");
		page = await codingStandIns(
			{ address: at([PI, start]), inPi: [sessionPlace(start, "Release notes")], viewport: DESKTOP },
			context,
		);
		const outgoing = await present(`[data-coding-session='${start}']`);
		const label = await present(opening);
		const { frames, user } = page;
		frames.gate(Locate.name);
		try {
			await user.click(await present(`[data-coding-row='${LOOSE}']`));
			await present(pending(LOOSE));
			assert.equal(label.textContent, "Opening Loose ends…");
			// An exact address can name a row the folded rail doesn't show.
			navigate(at([PI, P3, DEPLOY_FIX]));
			await waitFor(() => assert.equal(label.textContent, "Opening…"));
			assert.ok(document.querySelector(pending(LOOSE)) === null);
			assert.ok(outgoing.closest("[inert]"), "both picks leave Release notes in place but inert");
			await waitFor(() =>
				assert.equal(frames.held().filter((f) => f.kind === "hold" && f.contract === Locate.name).length, 2),
			);
		} finally {
			frames.release();
		}
		await present(`[data-coding-session='${DEPLOY_FIX}']`);
		assert.equal(label.textContent, "");
		// A second visit with the answer held needs only the arrival address replaced. Observe even a transient status.
		const seen: MutationRecord[] = [];
		const watch = new MutationObserver((changes) => seen.push(...changes));
		watch.observe(label, { childList: true });
		try {
			await user.click(await present(`[data-coding-row='${LOOSE}']`));
			await present(`[data-coding-session='${LOOSE}']`);
			navigate(pathTo([PI, LOOSE], `/-/~settings?app=${CodingApp}`));
			await present(`[data-coding-place-settings='${LOOSE}']`);
			assert.equal(seen.length, 0);
		} finally {
			watch.disconnect();
		}
		assert.deepEqual(page.errors, []);
	});

	it("keeps the name as Pinned takes the row and its copy in the tree goes away", async () => {
		page = await codingStandIns({ address: at([PI, P3, DEPLOY_FIX]), viewport: DESKTOP }, context);
		const label = await present(opening);
		page.frames.gate(Locate.name);
		try {
			await page.user.click(await present(`[data-coding-row='${LOOSE}']`));
			await present(pending(LOOSE));
			page.behavior.setMark(LOOSE, Pinned.name, true);
			page.behavior.setRows(PinnedSessions, PI, [LOOSE]);
			await present(`[data-coding-pinned-item='${LOOSE}'] ${pending(LOOSE)}`);
			await waitFor(() => assert.equal(document.querySelectorAll(pending(LOOSE)).length, 1));
			assert.equal(label.textContent, "Opening Loose ends…");
		} finally {
			page.frames.release();
		}
		await present(`[data-coding-session='${LOOSE}']`);
		assert.equal(label.textContent, "");
		assert.deepEqual(page.errors, []);
	});

	it("drops the name when the row goes away, then shows the denial", async () => {
		page = await codingStandIns({ address: at([PI, P3, DEPLOY_FIX]), viewport: DESKTOP }, context);
		const label = await present(opening);
		page.frames.gate(Locate.name);
		try {
			await page.user.click(await present(`[data-coding-row='${LOOSE}']`));
			await present(pending(LOOSE));
			page.behavior.setTicks(LOOSE, "none");
			await waitFor(() => assert.equal(label.textContent, "Opening…"));
		} finally {
			page.frames.release();
		}
		await present("[data-things-not-available]");
		assert.ok(document.querySelector(opening) === null);
		assert.ok(document.querySelector(`[data-coding-session='${LOOSE}']`) === null);
		assert.ok(document.querySelector("[data-composer-placeholder]") === null);
		assert.deepEqual(page.errors, []);
	});
});

describe("the screen's title at Global", () => {
	it("names a session right in Global with no place under it (phone)", async () => {
		page = await codingStandIns({ address: at([PI, LOOSE]), viewport: PHONE }, context);
		const title = await present(`${BAR} [data-title-bar-title]`);
		await waitFor(() => assert.equal(title.querySelector("h1")?.textContent, "Loose ends"));
		assert.equal(title.textContent, "Loose ends", "no Global under it");
		assert.deepEqual(page.errors, []);
	});
});
