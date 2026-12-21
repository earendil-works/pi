// The rail's foot (`rail-foot.tsx`) on page stand-ins, with the chrome's real page facet and the coding app drawing the
// address (so ⚙ opens Settings in it, as the page's view host does): no account (the chrome's title bar has it); the
// Pi mark, a link to Home, then Collapse, the things switch and ⚙ (the collapsed sidebar's: ⚙
// over the control, no switch), the drawer's with no control; ⚙ for a reader present at Pi, opening Pi's Settings face in
// the app in one push, from an open sheet (the phone's drawer) a replace of the sheet's entry, pressed while open,
// closing on the next press; none for a reader inert at Pi; the things switch before ⚙, turning none, content, all,
// named by what a press does, its press the switch's one call and no history step; a redesign replacing `RailFootView`
// with `replaces`, its own controls driving the sidebar, the drawer and the things switch. The phone's real drawer:
// `rail-foot.test.ts`, in a browser; the real collapse control: `app-frame.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Sidebar } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE, targetPath, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { redirect, useSheet } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { at, codingStandIns, DEPLOY_FIX, P3, PI } from "../../../test/coding-stand-ins.tsx";
import codingFootReplaced from "../../../test/plugins/coding-foot-replaced/web.tsx";
import { codingRoute, SETTINGS as SETTINGS_ROUTE } from "../app-route.ts";
import { CodingApp, Project } from "../contract.ts";
import { RailFoot, type RailFootProps } from "../rail-foot.tsx";
import type { RailThings } from "../rail-model.ts";

const pi = ids.workspace("pi");
const p3 = ids.workspace("p3");
const APP = { kind: "app", app: CodingApp } as const;

/** Pi (`ticks`: how the reader stands there) > p3, a project the reader is present in. */
function tree(ticks: StandInPlace["ticks"]): StandInPlace {
	return {
		workspace: pi,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		ticks,
		children: [{ workspace: p3, kind: Project.name, name: "p3", ticks: [] }],
	};
}

/** The coding app's piece showing the focus's Settings face. */
const SETTINGS_PIECE = codingRoute.format(SETTINGS_ROUTE);

/** Pi's Settings face in the coding app: what ⚙ opens. */
const SETTINGS = targetPath([pi], { kind: "workspace", workspace: pi }, APP, SETTINGS_PIECE);

const START = targetPath([pi], { kind: "workspace", workspace: pi }, APP);

/** The things switch's calls, in order. */
let switched: RailThings[] = [];

/** The expanded sidebar's frame. */
const SIDEBAR: RailFootProps["frame"] = { kind: "sidebar", collapsed: false };

/**
 * As in the app, give the foot Close only when Global settings is open, and the things switch as the rail model's
 * (its calls recorded in `switched`).
 */
function Foot({ frame = SIDEBAR }: { readonly frame?: RailFootProps["frame"] }) {
	const route = useRoute();
	const open = route.kind === "target" && route.target.workspace === pi && route.piece[0] === SETTINGS_PIECE[0];
	const [shown, setShown] = useState<RailThings>("none");
	const foot = (
		<RailFoot
			closeGlobal={open ? () => redirect(START) : undefined}
			frame={frame}
			show={(things) => {
				switched.push(things);
				setShown(things);
			}}
			shown={shown}
		/>
	);
	return frame.kind === "sidebar" ? <Sidebar.Root collapsed={frame.collapsed}>{foot}</Sidebar.Root> : foot;
}

/** The foot in a sheet, as the phone's drawer holds it: open at once. */
function Drawer() {
	const sheet = useSheet();
	return (
		<>
			<button type="button" onClick={() => sheet.open("drawer")}>
				Drawer
			</button>
			{sheet.isOpen("drawer") ? <Foot frame={{ kind: "drawer", close: sheet.close }} /> : null}
		</>
	);
}

/** A page stand-in at Pi in the coding app, as Anna, an owner, with the chrome's page facet. */
function opened(viewport: Viewport, ticks: StandInPlace["ticks"] = undefined): Promise<PageStandIns> {
	return pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: tree(ticks),
			// The coding app registered, so it draws the address: ⚙ opens Settings as the page's view host does in it.
			builtIns: ["chrome", "coding", "preferences", "things"],
			address: START,
			viewport,
		},
		context,
	);
}

/** ⚙, once drawn; its pressed state as `data-coding-pi-settings`. */
function gear(): HTMLElement | null {
	return document.querySelector("[data-coding-rail-foot] [data-coding-pi-settings]");
}

/** The things switch, once drawn; its state as `data-coding-things-switch`. */
function thingsSwitch(): HTMLElement | null {
	return document.querySelector("[data-coding-rail-foot] [data-coding-things-switch]");
}

/** The foot's controls in order. */
function controls(): string[] {
	return [...document.querySelectorAll<HTMLElement>("[data-coding-rail-foot] > button")].map((e) =>
		e.dataset.codingRailCollapse !== undefined
			? "collapse"
			: e.dataset.codingThingsSwitch !== undefined
				? "things"
				: e.dataset.codingPiSettings !== undefined
					? "⚙"
					: e.outerHTML.slice(0, 60),
	);
}

describe("the rail's foot", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));
	beforeEach(() => {
		switched = [];
	});

	it("shows the Pi mark, a link to Home, before Collapse, Things and Settings, no account (desktop)", async () => {
		page = await opened(DESKTOP);
		page.render(<Foot />);
		await waitFor(() => assert.ok(gear() !== null, "⚙ drawn"));
		const mark = document.querySelector("[data-coding-rail-foot] > [data-coding-pi-mark]");
		assert.equal(mark?.tagName, "A");
		assert.equal(mark?.getAttribute("href"), "/");
		assert.equal(mark?.getAttribute("aria-label"), "Home");
		assert.equal(mark?.querySelector("svg")?.getAttribute("aria-hidden"), "true");
		assert.ok(mark?.nextElementSibling?.hasAttribute("data-coding-rail-collapse"), "the mark precedes Collapse");
		assert.deepEqual(controls(), ["collapse", "things", "⚙"]);
		assert.ok(document.querySelector("[data-account]") === null, "no account: the title bar has it");
		assert.deepEqual(page.errors, []);
	});

	it("toggles Global settings without leaving a second start entry (desktop)", async () => {
		page = await opened(DESKTOP);
		page.render(<Foot />);
		await waitFor(() => assert.equal(gear()?.dataset.codingPiSettings, "off"));
		const before = page.log.moves.length;
		await page.user.click(gear()!);
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "push", to: SETTINGS }], "Pi's Settings in one push");
		await waitFor(() => assert.equal(gear()?.dataset.codingPiSettings, "on"));
		await page.user.click(gear()!);
		// Replacing with the address below returns to that entry, so Back won't repeat the start.
		assert.deepEqual(page.log.moves.slice(before + 1), [
			{ kind: "replace", to: START },
			{ kind: "traverse", to: START },
		]);
		await waitFor(() => assert.equal(gear()?.getAttribute("aria-pressed"), "false"));
		assert.deepEqual(page.errors, []);
	});

	it("has no collapse control and no account in the drawer; ⚙ from it takes the drawer's entry (phone)", async () => {
		page = await opened(PHONE);
		page.render(<Drawer />);
		const start = page.history.index;
		await page.user.click(await page.screen.findByText("Drawer"));
		await waitFor(() => assert.ok(gear() !== null, "the foot drawn in the drawer"));
		assert.equal(page.history.index, start + 1, "the drawer is one entry");
		assert.deepEqual(controls(), ["things", "⚙"]);
		assert.ok(document.querySelector("[data-account]") === null, "no account");
		const before = page.log.moves.length;
		await page.user.click(gear()!);
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: SETTINGS }], "the drawer's entry taken");
		assert.equal(page.history.index, start + 1);
		assert.deepEqual(page.errors, []);
	});

	it("has no ⚙ for a reader inert at Pi (desktop)", async () => {
		page = await opened(DESKTOP, "inert");
		page.render(<Foot />);
		await waitFor(() => assert.ok(thingsSwitch() !== null, "the foot drawn"));
		assert.deepEqual(controls(), ["collapse", "things"]);
		assert.deepEqual(page.errors, []);
	});

	it("turns the things switch before ⚙ through none, content and all, named by what a press does, with no history step (desktop)", async () => {
		page = await opened(DESKTOP);
		page.render(<Foot />);
		await waitFor(() => assert.ok(gear() !== null, "⚙ drawn"));
		const toggle = thingsSwitch()!;
		assert.ok(toggle.nextElementSibling === gear(), "the switch right before ⚙");
		const state = () => {
			const at = thingsSwitch();
			return [at?.dataset.codingThingsSwitch, at?.getAttribute("aria-label")];
		};
		assert.deepEqual(state(), ["none", "Show content"]);
		const before = page.log.moves.length;
		await page.user.click(toggle);
		assert.deepEqual(switched, ["content"], "the switch's one call");
		await waitFor(() => assert.deepEqual(state(), ["content", "Show all things"]));
		await page.user.click(thingsSwitch()!);
		await waitFor(() => assert.deepEqual(state(), ["all", "Hide things"]));
		await page.user.click(thingsSwitch()!);
		assert.deepEqual(switched, ["content", "all", "none"]);
		await waitFor(() => assert.deepEqual(state(), ["none", "Show content"]));
		assert.deepEqual(page.log.moves.slice(before), [], "no history step");
		assert.deepEqual(page.errors, []);
	});

	it("has the things switch in the drawer's foot too (phone)", async () => {
		page = await opened(PHONE);
		page.render(<Drawer />);
		await page.user.click(await page.screen.findByText("Drawer"));
		await waitFor(() => assert.ok(thingsSwitch() !== null, "the switch in the drawer's foot"));
		await page.user.click(thingsSwitch()!);
		assert.deepEqual(switched, ["content"]);
		await waitFor(() => assert.equal(thingsSwitch()?.dataset.codingThingsSwitch, "content"));
		assert.deepEqual(page.errors, []);
	});

	it("keeps only ⚙ and Expand in the collapsed sidebar's foot (desktop)", async () => {
		page = await opened(DESKTOP);
		page.render(<Foot frame={{ kind: "sidebar", collapsed: true }} />);
		await waitFor(() => assert.ok(gear() !== null, "⚙ drawn"));
		assert.deepEqual(controls(), ["⚙", "collapse"]);
		assert.deepEqual(page.errors, []);
	});
});

// The browser's `rail-foot.test.ts` keeps the phone's run (the real drawer twice); the desktop's in the coding app's
// world, its session returned to (ERNDL-1768).
describe("the rail's foot in the coding app", () => {
	let shown: PageStandIns | undefined;
	afterEach(() => shown?.close(context));

	it("the gear goes from session settings to Global, then closes back to the tab (desktop)", async () => {
		const session = at([PI, P3, DEPLOY_FIX]);
		shown = await codingStandIns({ address: session, viewport: DESKTOP }, context);
		const present = (selector: string) =>
			waitFor(() => {
				const found = document.querySelector<HTMLElement>(selector);
				assert.ok(found !== null, `${selector} there`);
				return found;
			});
		// The session's Settings from its rail row's ⋯.
		await shown.user.click(await present(`[data-coding-item='${DEPLOY_FIX}'] [data-coding-more]`));
		await shown.user.click(await present('[data-coding-action="pi.coding.settings"]'));
		await present('[data-coding-session-settings="things"]');
		const settings = shown.history.url;
		const gear = "[data-coding-sidebar] [data-coding-rail-foot] [data-coding-pi-settings]";
		await shown.user.click(await present(`${gear}[aria-pressed="false"]`));
		await present(`[data-coding-place-settings="${PI}"]`);
		await shown.user.click(await present(`${gear}[aria-pressed="true"]`));
		await waitFor(() => assert.equal(shown!.history.url, settings));
		await present('[data-coding-session-settings="things"]');
		assert.deepEqual(shown.errors, []);
	});
});

describe("a redesigned rail foot", () => {
	let shown: PageStandIns | undefined;
	afterEach(() => shown?.close(context));

	/** The element `selector` finds, once there. */
	const present = (selector: string) =>
		waitFor(() => {
			const found = document.querySelector<HTMLElement>(selector);
			assert.ok(found !== null, `${selector} there`);
			return found;
		});

	it("replaces RailFootView through Components with replaces: its own collapse, things switch and ⚙ (desktop)", async () => {
		shown = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				facets: [{ name: "coding-foot-replaced", facet: codingFootReplaced }],
			},
			context,
		);
		const foot = '[data-coding-sidebar] [data-test-my-foot="sidebar"]';
		await present(`${foot} [data-test-my-settings="off"]`);
		assert.ok(document.querySelector("[data-coding-rail-foot]") === null, "the built-in foot replaced");
		await shown.user.click(await present(`${foot} [data-test-my-things="content"]`));
		await present(`${foot} [data-test-my-things="all"]`);
		await shown.user.click(await present(`${foot} [data-test-my-collapse]`));
		await present("[data-coding-sidebar][data-collapsed]");
		await shown.user.click(await present(`${foot} [data-test-my-collapse]`));
		await waitFor(() =>
			assert.ok(document.querySelector("[data-coding-sidebar][data-collapsed]") === null, "expanded again"),
		);
		await shown.user.click(await present(`${foot} [data-test-my-settings="off"]`));
		await present(`[data-coding-place-settings="${PI}"]`);
		await present(`${foot} [data-test-my-settings="on"]`);
		assert.deepEqual(shown.errors, []);
	});

	it("gives the drawer's foot its close (phone)", async () => {
		shown = await codingStandIns(
			{ address: at([PI]), viewport: PHONE, facets: [{ name: "coding-foot-replaced", facet: codingFootReplaced }] },
			context,
		);
		await shown.user.click(await present("[data-coding-rail-open]"));
		await shown.user.click(await present('[data-coding-drawer] [data-test-my-foot="drawer"] [data-test-my-close]'));
		await waitFor(() => assert.ok(document.querySelector("[data-coding-drawer]") === null, "the drawer closed"));
		assert.deepEqual(shown.errors, []);
	});
});
