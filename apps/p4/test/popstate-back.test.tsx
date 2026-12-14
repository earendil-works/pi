// Back told by `popstate` alone (WebKit's Back in a cross-origin frame, as the Radius shell frames p4, withholds the
// Navigation API's `currententrychange`), on page stand-ins: the page's address follows it (`useAddress`, what the page
// host draws by), it closes an open stack of sheets, and it closes an open menu (`usePopup`); a Back told both ways is
// taken once (the sheet's opener told once).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { navigate, type Sheet, usePopup, useSheet } from "@earendil-works/p4/v1/web";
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
			navigate("/me");
			await waitFor(() => assert.equal(shown("address"), "/me"));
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
				page.back(told);
				await waitFor(() => assert.equal(shown("sheet"), null));
				await new Promise((resolve) => setTimeout(resolve, 20));
				assert.deepEqual([ended, page.history.index], [1, 0], told ?? "both");
			}
		} finally {
			await page.close(context);
		}
	});

	it("closes an open menu", async () => {
		const { page, got } = await probe();
		try {
			navigate("/me");
			got.openMenu!();
			await waitFor(() => assert.equal(shown("menu"), "open"));
			page.back("popstate");
			await waitFor(() => assert.equal(shown("menu"), null));
		} finally {
			await page.close(context);
		}
	});
});
