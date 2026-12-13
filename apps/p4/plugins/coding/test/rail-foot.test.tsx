// The rail's foot (`rail-foot.tsx`) on page stand-ins, with the chrome's real page facet (its `Account`) and the coding
// app drawing the address (so ⚙ opens Settings in it, as the page's view host does): the person,
// their account menu on a desktop (Escape closes it) and the account sheet on a phone (one entry, Back closes it); ⚙
// for a reader present at Pi, opening Pi's Settings face in the app in one push, from an open sheet (the phone's drawer)
// a replace of the sheet's entry, pressed while open, closing on the next press; none for a reader inert at Pi,
// the person still there. The menu opening upward and the phone's real drawer: `rail-foot.test.ts`, in a browser.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, ids, PHONE, targetPath, type Viewport } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/p4/v1/testing/page";
import { redirect, useRoute, useSheet } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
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

/** As in the app, give the foot Close only when Global settings is open. */
function Foot() {
	const route = useRoute();
	const open = route.kind === "target" && route.target.workspace === pi && route.piece[0] === SETTINGS_PIECE[0];
	return <RailFoot closeGlobal={open ? () => redirect(START) : undefined} variant="default" />;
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

describe("the rail's foot", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("holds the account menu and toggles Global settings without leaving a second start entry (desktop)", async () => {
		page = await opened(DESKTOP);
		page.render(<Foot />);
		const account = await waitFor(() => {
			const trigger = document.querySelector<HTMLElement>("[data-coding-rail-foot] [data-account-menu]");
			assert.ok(trigger?.textContent?.endsWith("Anna") === true, "the person drawn");
			return trigger!;
		});
		await page.user.click(account);
		await waitFor(() => assert.ok(document.querySelector("[data-account-popup] [data-account-me]") !== null));
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-account-popup]") === null));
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

	it("opens the account sheet as one entry, Back closing it; from the drawer ⚙ takes the drawer's entry (phone)", async () => {
		page = await opened(PHONE);
		page.render(<Drawer />);
		const start = page.history.index;
		await page.user.click(await page.screen.findByText("Drawer"));
		const account = await waitFor(() => {
			const trigger = document.querySelector<HTMLElement>("[data-coding-rail-foot] [data-account-menu]");
			assert.ok(trigger !== null, "the foot drawn in the drawer");
			return trigger;
		});
		assert.equal(page.history.index, start + 1, "the drawer is one entry");
		await page.user.click(account);
		await waitFor(() => assert.ok(document.querySelector("[data-account-sheet] [data-account-me]") !== null));
		assert.equal(page.history.index, start + 1, "a sheet above the drawer pushes nothing");
		page.back();
		await waitFor(() => assert.ok(document.querySelector("[data-account-sheet]") === null));
		// Back closed the stack (the drawer with it): open the drawer again, then ⚙ from it.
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
			const trigger = document.querySelector("[data-coding-rail-foot] [data-account-menu]");
			assert.ok(trigger?.textContent?.endsWith("Anna") === true, "the person drawn");
		});
		assert.ok(gear() === null);
		assert.deepEqual(page.errors, []);
	});
});
