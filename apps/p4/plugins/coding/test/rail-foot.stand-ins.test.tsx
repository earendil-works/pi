// The rail's foot (`rail-foot.tsx`) on page stand-ins, with the chrome's real page facet (its `Account`) and the coding
// app drawing the address (so ⚙ opens Settings in it, as the page's view host does): the person, a link to their own
// modal route over the page shown (on a phone from the drawer, taking the drawer's entry; Back closes it); ⚙ for a
// reader present at Pi, opening Pi's Settings face in the app in one push, from an open sheet (the phone's drawer) a
// replace of the sheet's entry, pressed while open, closing on the next press; none for a reader inert at Pi, the
// person still there; the things switch before ⚙, pressed while things show, named by what a press does, its press the
// switch's one call and no history step, none in the compact foot (the collapsed sidebar's). The modal route opened
// from the foot and the phone's real drawer: `rail-foot.test.ts`, in a browser.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, ids, PHONE, targetPath, type Viewport } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/p4/v1/testing/page";
import { redirect, useSheet } from "@earendil-works/p4/v1/web";
import type { ChromeVariant } from "@earendil-works/p4/v1/web/chrome";
import { useRoute } from "@earendil-works/p4/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { at, codingStandIns, DEPLOY_FIX, P3, PI } from "../../../test/coding-stand-ins.tsx";
import { meOver } from "../../../test/page-tools.ts";
import { codingRoute, SETTINGS as SETTINGS_ROUTE } from "../app-route.ts";
import { CodingApp, Project } from "../contract.ts";
import { RailFoot } from "../rail-foot.tsx";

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
let switched: boolean[] = [];

/**
 * As in the app, give the foot Close only when Global settings is open, and the things switch as the rail model's
 * (its calls recorded in `switched`).
 */
function Foot({ variant = "default" }: { readonly variant?: ChromeVariant }) {
	const route = useRoute();
	const open = route.kind === "target" && route.target.workspace === pi && route.piece[0] === SETTINGS_PIECE[0];
	const [showThings, setShowThings] = useState(false);
	return (
		<RailFoot
			closeGlobal={open ? () => redirect(START) : undefined}
			setShowThings={(on) => {
				switched.push(on);
				setShowThings(on);
			}}
			showThings={showThings}
			variant={variant}
		/>
	);
}

/** The foot in a sheet, as the phone's drawer holds it: open at once. */
function Drawer() {
	const sheet = useSheet();
	return (
		<>
			<button type="button" onClick={() => sheet.open("drawer")}>
				Drawer
			</button>
			{sheet.isOpen("drawer") ? <Foot /> : null}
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

describe("the rail's foot", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));
	beforeEach(() => {
		switched = [];
	});

	it("holds the account's link and toggles Global settings without leaving a second start entry (desktop)", async () => {
		page = await opened(DESKTOP);
		page.render(<Foot />);
		const account = await waitFor(() => {
			const trigger = document.querySelector<HTMLElement>("[data-coding-rail-foot] [data-account]");
			assert.ok(trigger?.textContent?.endsWith("Anna") === true, "the person drawn");
			return trigger!;
		});
		assert.ok(
			account.getAttribute("href")?.endsWith("modal=pi.chrome.me") === true,
			"a link to their own modal route",
		);
		assert.equal(gear()?.dataset.codingPiSettings, "off");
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

	it("opens the person's modal route from the drawer in its entry, Back closing it; ⚙ takes the drawer's entry too (phone)", async () => {
		page = await opened(PHONE);
		page.render(<Drawer />);
		const start = page.history.index;
		await page.user.click(await page.screen.findByText("Drawer"));
		const account = await waitFor(() => {
			const trigger = document.querySelector<HTMLElement>("[data-coding-rail-foot] [data-account]");
			assert.ok(trigger !== null, "the foot drawn in the drawer");
			return trigger;
		});
		assert.equal(page.history.index, start + 1, "the drawer is one entry");
		await page.user.click(account);
		// The modal route over the page shown (the chrome's frame draws it, not rendered here).
		await waitFor(() => assert.equal(page!.history.url, meOver(START)));
		assert.equal(page.history.index, start + 1, "the modal route takes the drawer's entry");
		await waitFor(() => assert.ok(document.querySelector("[data-coding-rail-foot]") === null, "the drawer closed"));
		page.back();
		await waitFor(() => assert.equal(page!.history.url, START));
		// Back closed it (the drawer went as it opened): open the drawer again, then ⚙ from it.
		await waitFor(() => assert.equal(page!.history.index, start));
		await page.user.click(page.screen.getByText("Drawer"));
		await waitFor(() => assert.ok(gear() !== null));
		const before = page.log.moves.length;
		await page.user.click(gear()!);
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: SETTINGS }], "the drawer's entry taken");
		assert.equal(page.history.index, start + 1);
		assert.deepEqual(page.errors, []);
	});

	it("has no ⚙ for a reader inert at Pi, the person still there (desktop)", async () => {
		page = await opened(DESKTOP, "inert");
		page.render(<Foot />);
		await waitFor(() => {
			const trigger = document.querySelector("[data-coding-rail-foot] [data-account]");
			assert.ok(trigger?.textContent?.endsWith("Anna") === true, "the person drawn");
		});
		assert.ok(gear() === null);
		assert.deepEqual(page.errors, []);
	});

	it("toggles the things switch before ⚙, named by what a press does, with no history step (desktop)", async () => {
		page = await opened(DESKTOP);
		page.render(<Foot />);
		await waitFor(() => assert.ok(gear() !== null, "⚙ drawn"));
		const toggle = thingsSwitch()!;
		assert.ok(toggle.nextElementSibling === gear(), "the switch right before ⚙");
		assert.equal(toggle.dataset.codingThingsSwitch, "off");
		assert.equal(toggle.getAttribute("aria-pressed"), "false");
		assert.equal(toggle.getAttribute("aria-label"), "Show things");
		const before = page.log.moves.length;
		await page.user.click(toggle);
		assert.deepEqual(switched, [true], "the switch's one call");
		await waitFor(() => assert.equal(thingsSwitch()?.getAttribute("aria-pressed"), "true"));
		assert.equal(thingsSwitch()?.dataset.codingThingsSwitch, "on");
		assert.equal(thingsSwitch()?.getAttribute("aria-label"), "Hide things");
		await page.user.click(thingsSwitch()!);
		assert.deepEqual(switched, [true, false]);
		await waitFor(() => assert.equal(thingsSwitch()?.getAttribute("aria-pressed"), "false"));
		assert.deepEqual(page.log.moves.slice(before), [], "no history step");
		assert.deepEqual(page.errors, []);
	});

	it("has the things switch in the drawer's foot too (phone)", async () => {
		page = await opened(PHONE);
		page.render(<Drawer />);
		await page.user.click(await page.screen.findByText("Drawer"));
		await waitFor(() => assert.ok(thingsSwitch() !== null, "the switch in the drawer's foot"));
		await page.user.click(thingsSwitch()!);
		assert.deepEqual(switched, [true]);
		await waitFor(() => assert.equal(thingsSwitch()?.getAttribute("aria-pressed"), "true"));
		assert.deepEqual(page.errors, []);
	});

	it("has no things switch in the compact foot, ⚙ still there (desktop)", async () => {
		page = await opened(DESKTOP);
		page.render(<Foot variant="compact" />);
		await waitFor(() => assert.ok(gear() !== null, "⚙ drawn"));
		assert.ok(thingsSwitch() === null);
		assert.deepEqual(page.errors, []);
	});
});

// The browser's `rail-foot.test.ts` keeps the phone's run (the real drawer twice); the desktop's in the coding app's
// world, its session returned to (ERNDL-1768).
describe("the rail's foot in the coding app", () => {
	let shown: PageStandIns | undefined;
	afterEach(() => shown?.close(context));

	it("the gear goes from session settings to Global, then closes back to the session (desktop)", async () => {
		const session = at([PI, P3, DEPLOY_FIX]);
		shown = await codingStandIns({ address: session, viewport: DESKTOP }, context);
		const present = (selector: string) =>
			waitFor(() => {
				const found = document.querySelector<HTMLElement>(selector);
				assert.ok(found !== null, `${selector} there`);
				return found;
			});
		await shown.user.click(await present("[data-coding-settings-gear]"));
		await present(`[data-coding-place-settings="${DEPLOY_FIX}"]`);
		const gear = "[data-coding-sidebar] [data-coding-rail-foot] [data-coding-pi-settings]";
		await shown.user.click(await present(`${gear}[aria-pressed="false"]`));
		await present(`[data-coding-place-settings="${PI}"]`);
		await shown.user.click(await present(`${gear}[aria-pressed="true"]`));
		await waitFor(() => assert.equal(shown!.history.url, session));
		await present("[data-coding-session]");
		assert.deepEqual(shown.errors, []);
	});
});
