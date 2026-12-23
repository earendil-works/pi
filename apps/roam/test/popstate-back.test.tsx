// Back told by `popstate` alone (WebKit's Back in a cross-origin frame, as the Radius shell frames Pi Roam, withholds
// the Navigation API's `currententrychange`), on page stand-ins: the page's address follows it (`useAddress`, what the
// page host draws by), it closes an open stack of sheets at once (a Forward right after it finds none open), and it
// closes an open menu (`usePopup`); a Back told both ways is taken once (the sheet's opener told once).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { navigate, Popover, type Sheet, usePopup, useSheet } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { useAddress } from "../src/api/v1/web/route.ts";

/** The address, a sheet and a menu, each drawn as it is; its sheets and the menu's setter handed up. */
function Probe({ kept }: { readonly kept: (sheet: Sheet, openMenu: () => void) => void }) {
	const address = useAddress();
	const sheet = useSheet();
	const popup = usePopup();
	const { onOpenChange } = popup;
	useEffect(() => kept(sheet, () => onOpenChange(true)), [kept, sheet, onOpenChange]);
	return (
		<>
			<p data-case="address">{address}</p>
			{sheet.isOpen("s") ? <p data-case="sheet">open</p> : null}
			{popup.open ? <p data-case="menu">open</p> : null}
		</>
	);
}

/** The text of the probe's part `name`, `null` when it isn't drawn. */
const shown = (name: string) => document.querySelector(`[data-case="${name}"]`)?.textContent ?? null;

async function probe() {
	const page = await pageStandIns({}, context);
	const got: { sheet?: Sheet; openMenu?: () => void } = {};
	page.render(
		<Probe
			kept={(sheet, openMenu) => {
				got.sheet = sheet;
				got.openMenu = openMenu;
			}}
		/>,
	);
	await waitFor(() => assert.ok(got.sheet !== undefined));
	return { page, got };
}

describe("Back told by popstate alone (page audit round 2, host bridge P1)", () => {
	it("moves the page's address back", async () => {
		const { page } = await probe();
		try {
			navigate("/w/pi/other");
			await waitFor(() => assert.equal(shown("address"), "/w/pi/other"));
			page.back("popstate");
			await waitFor(() => assert.equal(shown("address"), "/"));
		} finally {
			await page.close(context);
		}
	});

	it("closes an open stack of sheets, and Back told both ways tells its opener once", async () => {
		const { page, got } = await probe();
		try {
			for (const told of ["popstate", undefined] as const) {
				let ended = 0;
				got.sheet!.open("s", { ended: () => ended++ });
				await waitFor(() => assert.equal(shown("sheet"), "open"));
				// The landing is told as the Back is made: its opener at once, once.
				page.back(told);
				assert.deepEqual(
					[ended, page.history.index, got.sheet!.isOpen("s")],
					[1, 0, false],
					`landed, told ${told ?? "both ways"}`,
				);
				await waitFor(() => assert.equal(shown("sheet"), null));
			}
		} finally {
			await page.close(context);
		}
	});

	// Astra, base59 M1 review: the stand-ins told a popstate-only Back a microtask late, when a Forward had already put
	// the page back on the stack's entry, which then kept its stack.
	it("closes the stack at once, so a Forward right after it finds no stack open", async () => {
		const { page, got } = await probe();
		try {
			got.sheet!.open("s");
			await waitFor(() => assert.equal(shown("sheet"), "open"));
			page.back("popstate");
			page.forward();
			assert.equal(got.sheet!.isOpen("s"), false, "no stack after the Forward");
		} finally {
			await page.close(context);
		}
	});

	it("doesn't tell even the caller's own callback of a press delivered after Back", async () => {
		const page = await pageStandIns({}, context);
		try {
			const changes: boolean[] = [];
			page.render(
				<Popover.Root popup={{ open: false, onOpenChange: (open) => changes.push(open) }}>
					<Popover.Trigger data-trigger>open</Popover.Trigger>
				</Popover.Root>,
			);
			navigate("/w/pi/other");
			const press = new window.MouseEvent("click", { bubbles: true });
			await waitFor(() => assert.ok(document.querySelector("[data-trigger]")));
			const trigger = document.querySelector<HTMLButtonElement>("[data-trigger]")!;
			// jsdom stamps events in whole milliseconds. Back must be strictly later.
			await waitFor(() => assert.ok(new window.Event("popstate").timeStamp > press.timeStamp));
			page.back("popstate");
			trigger.dispatchEvent(press);
			assert.deepEqual(changes, [], "the old press");
			trigger.click();
			assert.deepEqual(changes, [true], "a fresh press");
		} finally {
			await page.close(context);
		}
	});

	it("cancels a menu asked for before Back but not drawn yet", async () => {
		const { page, got } = await probe();
		try {
			navigate("/w/pi/other");
			await waitFor(() => assert.equal(shown("address"), "/w/pi/other"));
			got.openMenu!();
			page.back("popstate");
			await waitFor(() => assert.equal(shown("address"), "/"));
			assert.equal(shown("menu"), null, "no menu on the entry Back landed on");
		} finally {
			await page.close(context);
		}
	});

	it("closes an open menu", async () => {
		const { page, got } = await probe();
		try {
			navigate("/w/pi/other");
			got.openMenu!();
			await waitFor(() => assert.equal(shown("menu"), "open"));
			page.back("popstate");
			await waitFor(() => assert.equal(shown("menu"), null));
		} finally {
			await page.close(context);
		}
	});
});
