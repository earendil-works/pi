// The folder picker (`location-picker.tsx`, `location-sheet.tsx`) in a browser on the real server, at the phone's and
// the desktop's widths (a sheet and a popover; one scheme: the looks assert the same): the start screen's pill reads
// This device's home ("Home on This device"), a folder by its name ("code on This device"), its full path its
// description and, on a desktop, its tooltip; a press opens the choices (a sheet on a phone, its one history entry; a
// popover on a desktop, none): This device with its check, Home with the home's full path, the person's recent folders
// there and Browse…; Browse… is the files plugin's folder picker inline, listing the home's folders a level at a time
// (crumbs from `~`, a filter over the names), "Use ~/code" picks the folder shown and closes (the sheet's entry
// traversed back), the pill then reading "code on This device"; Browse… then opens at that folder, its Back returning
// to the choices; a recent folder picks at a tap; on a phone Back closes the sheet, the address kept. Screenshots of
// each state go to `SHOTS`. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/p4/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	type Viewport,
	within,
} from "@earendil-works/p4/v1/testing";
import { type HistoryMove, historyMoves, recordHistory } from "../../../test/page-tools.ts";
import { SessionWorkspace } from "../contract.ts";

/** The start screen's pill. */
const PILL = "[data-coding-start] [data-sessions-location]";

/** Asserts the page's history calls since `since` are `calls`; answers how many there are so far. */
async function moved(page: OpenedPage, since: number, calls: readonly HistoryMove[], flow: string): Promise<number> {
	const moves = await historyMoves(page);
	assert.deepEqual(moves.slice(since), calls, flow);
	return moves.length;
}

/** A page signed in as the owner, at `viewport` in `scheme`, its home holding `code/pi` and `code/webshop`. */
async function picking(viewport: Viewport, scheme: "light" | "dark", test: (page: OpenedPage) => Promise<void>) {
	const page = await openPage({ plugins: [], as: owner, viewport, colorScheme: scheme }, context);
	try {
		for (const folder of ["code/pi", "code/webshop", "notes"])
			await mkdir(join(page.server.home, folder), { recursive: true });
		await recordHistory(page);
		await page.open("/?app=pi.coding.app");
		await test(page);
		assert.deepEqual(page.browser.errors, []);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
	}
}

/** An expression for `Browser.wait`: the folder picker shows the listing of `path`, drawn. */
function listed(path: string): string {
	return `document.querySelector('[data-files-picker-at=${JSON.stringify(path)}] [data-files-rows]') !== null`;
}

/** The text of the first element `selector` finds, once it is there. */
async function textOf(page: OpenedPage, selector: string): Promise<string> {
	await page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	return page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).textContent`);
}

/** Waits for the pill's description (a screen reader's and a touch screen's way to it) to be `path`, the full path. */
async function describedAs(page: OpenedPage, path: string): Promise<void> {
	await page.browser.wait(
		`document.getElementById(document.querySelector(${JSON.stringify(PILL)})?.getAttribute("aria-describedby") ?? "")?.textContent === ${JSON.stringify(path)}`,
	);
}

/** Rests the pointer on the pill and waits for its tooltip to show `path`, the folder's full path. */
async function tipShows(page: OpenedPage, path: string): Promise<void> {
	const box = await page.browser.box(PILL);
	await page.browser.call("Input.dispatchMouseEvent", {
		type: "mouseMoved",
		x: box.x + box.width / 2,
		y: box.y + box.height / 2,
	});
	await page.browser.wait(
		`document.querySelector("[data-sessions-location-tip]")?.textContent === ${JSON.stringify(path)}`,
	);
}

/** A session the owner made in Pi at `folder` of This device: its folder is their recent one there. */
async function madeAt(page: OpenedPage, folder: string): Promise<void> {
	const { host, home } = page.server;
	await host.root(async (ctx) => {
		const device = await until(
			(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
			(id) => id !== "",
			within("This device", ctx),
		);
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const by = (await owner(page.server, ctx)).person;
		const location = { machine: ids.thing(device, MachineV1), folder: ids.folder(join(home, folder)) };
		await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: pi, name: folder, input: { location }, by: { kind: "person", person: by } },
			ctx,
		);
	}, context);
}

describe("the folder picker", { skip: BROWSER_SKIP }, () => {
	for (const [viewport, scheme] of [
		[PHONE, "light"],
		[DESKTOP, "light"],
	] as const) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${scheme}`;
		it(`picks a folder: Home, a recent folder, Browse… and Use (${look})`, async () => {
			await picking(viewport, scheme, async (page) => {
				const { browser } = page;
				const { home } = page.server;
				await madeAt(page, "code/webshop");
				const name = `${viewport.phone ? "phone" : "desktop"}-${scheme}`;
				assert.equal(await textOf(page, PILL), "Home on This device", "the pill reads This device's home");
				await browser.screenshot(join(SHOTS, `location-${name}-1-pill.png`));
				await describedAs(page, home);
				if (!viewport.phone) await tipShows(page, home);
				let seen = (await historyMoves(page)).length;
				await browser.click(PILL);
				await browser.wait(`document.querySelector("[data-sessions-location-choose]") !== null`);
				await browser.wait(`document.querySelector("[data-sessions-location-recent]") !== null`);
				seen = await moved(page, seen, viewport.phone ? ["pushState"] : [], "the picker opened");
				assert.match(
					await textOf(page, "[data-sessions-location-home]"),
					new RegExp(`Home${home}`),
					"Home with the home's full path",
				);
				assert.equal(
					await textOf(page, "[data-sessions-location-recent]"),
					"~/code/webshop",
					"the owner's recent folder, below the home",
				);
				await browser.screenshot(join(SHOTS, `location-${name}-2-choose.png`));
				await browser.click("[data-sessions-location-browse]");
				// Each listing drawn whole before a row of it is clicked (a row drawn later would move it).
				await browser.wait(listed(home));
				await browser.click('[data-files-entry="code"]');
				await browser.wait(listed(join(home, "code")));
				assert.equal(await textOf(page, "[data-files-crumbs]"), "~code", "the crumbs from ~");
				await browser.type("[data-files-filter]", "web");
				await browser.wait(`document.querySelector('[data-files-entry="pi"]') === null`);
				await browser.screenshot(join(SHOTS, `location-${name}-3-browse.png`));
				seen = await moved(page, seen, [], "browsing moves nothing");
				assert.equal(await textOf(page, "[data-files-use]"), "Use ~/code");
				await browser.click("[data-files-use]");
				await browser.wait(
					`document.querySelector("[data-sessions-location-choose], [data-files-picker]") === null`,
				);
				seen = await moved(page, seen, viewport.phone ? ["traverseTo"] : [], "a pick closes the picker");
				assert.equal(
					await textOf(page, PILL),
					"code on This device",
					"the pill reads the folder picked by its name",
				);
				await browser.screenshot(join(SHOTS, `location-${name}-4-picked.png`));
				// Browse… opens the folder picker at the folder shown; its Back returns to the choices.
				await browser.click(PILL);
				await browser.click("[data-sessions-location-browse]");
				await browser.wait(`document.querySelector("[data-files-rows]") !== null`);
				assert.equal(
					await browser.evaluate<string>(`document.querySelector("[data-files-picker]").dataset.filesPickerAt`),
					join(home, "code"),
					"the folder picker opens at the folder shown",
				);
				await browser.click("[data-sessions-location-back]");
				await browser.wait(`document.querySelector("[data-sessions-location-recent]") !== null`);
				await browser.click("[data-sessions-location-recent]");
				await browser.wait(`document.querySelector("[data-sessions-location-choose]") === null`);
				assert.equal(await textOf(page, PILL), "webshop on This device", "a recent folder picked at a tap");
				await describedAs(page, join(home, "code", "webshop"));
				if (!viewport.phone) await tipShows(page, join(home, "code", "webshop"));
				assert.ok(home.length > 0);
			});
		});
	}

	it("closes on the phone's Back, the address kept (phone)", async () => {
		await picking(PHONE, "light", async (page) => {
			const { browser } = page;
			await textOf(page, PILL);
			const address = await browser.evaluate<string>("location.pathname + location.search");
			await browser.click(PILL);
			await browser.wait(`document.querySelector("[data-sessions-location-choose]") !== null`);
			await browser.back();
			await browser.wait(`document.querySelector("[data-sessions-location-choose]") === null`);
			assert.equal(await browser.evaluate<string>("location.pathname + location.search"), address);
		});
	});
});
