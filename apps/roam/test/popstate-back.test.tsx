// Back told by `popstate` alone (WebKit's Back in a cross-origin frame, as the Radius shell frames Pi Roam, withholds
// the Navigation API's `currententrychange`), in a page whose browser is
// told to withhold it: the page's address follows it (`useAddress`, what the
// page host draws by), it closes an open stack of sheets at once (a Forward right after it finds none open), and it
// closes an open menu (`usePopup`); a Back told both ways is taken once (the sheet's opener told once).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, Popover, type Sheet, usePopup, useSheet } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { useAddress } from "../src/api/v1/web/route.ts";

/** Whether the browser keeps `currententrychange` to itself: before every listener of the page, which start later. */
let withheld = false;
navigation.addEventListener("currententrychange", (event) => {
	if (withheld) event.stopImmediatePropagation();
});

/** What happens as a traversal is about to land, in the turn that tells the page of it. */
let landing: (() => void) | undefined;
navigation.addEventListener("navigate", () => landing?.());

/** The person's Back (or Forward), told by `popstate` alone or both ways; it has landed, and nothing after it ran yet. */
async function traversed(told: "popstate" | undefined, go: () => void = () => history.back()): Promise<void> {
	withheld = told === "popstate";
	const landed = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
	go();
	await landed;
	withheld = false;
}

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
	const page = await componentPage({ builtIns: [] });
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
		await probe();
		navigate("/w/pi/other");
		await waitFor(() => assert.equal(shown("address"), "/w/pi/other"));
		await traversed("popstate");
		await waitFor(() => assert.equal(shown("address"), "/", "the address follows the Back"));
	});

	it("closes an open stack of sheets, and Back told both ways tells its opener once", async () => {
		const { got } = await probe();
		for (const told of ["popstate", undefined] as const) {
			let ended = 0;
			got.sheet!.open("s", { ended: () => ended++ });
			await waitFor(() => assert.equal(shown("sheet"), "open"));
			// The landing is told as the Back is made: its opener at once, once.
			await traversed(told);
			assert.deepEqual(
				[ended, navigation.currentEntry!.index, got.sheet!.isOpen("s")],
				[1, 0, false],
				`landed, told ${told ?? "both ways"}`,
			);
			await waitFor(() => assert.equal(shown("sheet"), null));
		}
	});

	// Astra, base59 M1 review: the stand-ins told a popstate-only Back a microtask late, when a Forward had already put
	// the page back on the stack's entry, which then kept its stack.
	it("closes the stack at once, so a Forward right after it finds no stack open", async () => {
		const { got } = await probe();
		got.sheet!.open("s");
		await waitFor(() => assert.equal(shown("sheet"), "open"));
		await traversed("popstate");
		await traversed("popstate", () => history.forward());
		assert.equal(got.sheet!.isOpen("s"), false, "no stack after the Forward");
	});

	it("doesn't tell even the caller's own callback of a press delivered after Back", async () => {
		const page = await componentPage({ builtIns: [] });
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
		await traversed("popstate");
		trigger.dispatchEvent(press);
		assert.deepEqual(changes, [], "the old press");
		trigger.click();
		assert.deepEqual(changes, [true], "a fresh press");
	});

	it("cancels a menu asked for before Back but not drawn yet", async () => {
		const { got } = await probe();
		navigate("/w/pi/other");
		await waitFor(() => assert.equal(shown("address"), "/w/pi/other"));
		let asked = 0;
		landing = () => {
			asked++;
			got.openMenu!();
		};
		await traversed("popstate");
		await waitFor(() => assert.equal(shown("address"), "/"));
		assert.equal(asked, 1);
		assert.equal(shown("menu"), null, "no menu on the entry Back landed on");
	});

	it("closes an open menu whose component nothing else draws again", async () => {
		const page = await componentPage({ builtIns: [] });
		let renders = 0;
		let open: (() => void) | undefined;
		function Alone() {
			const popup = usePopup();
			renders++;
			const { onOpenChange } = popup;
			useEffect(() => {
				open = () => onOpenChange(true);
			}, [onOpenChange]);
			return popup.open ? <p data-case="menu">open</p> : null;
		}
		page.render(<Alone />);
		await waitFor(() => assert.ok(open !== undefined));
		navigate("/w/pi/other");
		open!();
		await waitFor(() => assert.equal(shown("menu"), "open"));
		const before = renders;
		await traversed("popstate");
		await waitFor(() => assert.equal(shown("menu"), null, "closed by the traversal's own event"));
		assert.ok(renders > before, "drawn again by the traversal's own event");
	});

	it("closes an open menu", async () => {
		const { got } = await probe();
		navigate("/w/pi/other");
		got.openMenu!();
		await waitFor(() => assert.equal(shown("menu"), "open"));
		await traversed("popstate");
		await waitFor(() => assert.equal(shown("menu"), null));
	});
});
