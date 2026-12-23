// The terminal's key row (`key-row.tsx`) on page stand-ins: the page's own two rows in a browser; in a phone app that
// draws a row over its keyboard, that one instead, its keys the same ones and Ctrl held for one key.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { type DeviceHost, DeviceHosts, type KeyRowEntry } from "@earendil-works/pi-roam/v1/web/host-bridge";
import { waitFor } from "@testing-library/dom";
import { useRef, useState } from "react";
import type { KeyInput } from "../ghostty.ts";
import { KeyRow, NONE } from "../key-row.tsx";

let page: PageStandIns | undefined;
afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The row by itself, its modifiers kept as the terminal keeps them, its keys noted in `pressed`. */
function Row({ pressed }: { readonly pressed: (KeyInput | "paste")[] }) {
	const within = useRef<HTMLDivElement>(null);
	const [modifiers, setModifiers] = useState(NONE);
	return (
		<div ref={within}>
			<KeyRow
				modifiers={modifiers}
				onKey={(input) => pressed.push(input)}
				onModifiers={setModifiers}
				onPaste={() => pressed.push("paste")}
				within={within}
			/>
		</div>
	);
}

/** Opens a page with the row, on a phone app that notes the row it is given in `rows`, or in a browser. */
async function opened(pressed: (KeyInput | "paste")[], rows?: Set<KeyRowEntry>): Promise<PageStandIns> {
	const device: DeviceHost = {
		subscribe: () => () => {},
		support: () => "native",
		haptic: () => {},
		share: async () => "shared",
		keyRow: (entry) => {
			rows?.add(entry);
			return () => rows?.delete(entry);
		},
		shared: () => undefined,
	};
	const facet = defineFacet((host, self) => {
		host.serve(DeviceHosts, { compose: (table) => table[0]?.value });
		self.contribute(DeviceHosts, device);
	});
	const tree = { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" };
	page = await pageStandIns({ tree, facets: rows === undefined ? [] : [{ name: "device", facet }] }, context);
	page.render(<Row pressed={pressed} />);
	return page;
}

const ESC = { code: "Escape", key: "Escape", ctrl: false, alt: false };
const CTRL_LEFT = { code: "ArrowLeft", key: "ArrowLeft", ctrl: true, alt: false };

it("draws its own rows in a browser, Ctrl held for the next key", async () => {
	const pressed: (KeyInput | "paste")[] = [];
	const { screen, user, errors } = await opened(pressed);
	await user.click(await screen.findByRole("button", { name: "Esc" }));
	await user.click(screen.getByRole("button", { name: "Ctrl" }));
	await user.click(screen.getByRole("button", { name: "Left" }));
	assert.deepEqual(pressed, [ESC, CTRL_LEFT]);
	assert.equal(screen.getByRole("button", { name: "Ctrl" }).getAttribute("aria-pressed"), "false");
	assert.deepEqual(errors, []);
});

it("gives a phone app its keys instead, drawing none", async () => {
	const pressed: (KeyInput | "paste")[] = [];
	const rows = new Set<KeyRowEntry>();
	const { screen, errors } = await opened(pressed, rows);
	const row = () => {
		assert.equal(rows.size, 1);
		return [...rows][0]!;
	};
	const ctrl = () => row().keys.find(({ id }) => id === "ctrl")?.pressed;
	await waitFor(() => assert.equal(ctrl(), false));
	assert.equal(screen.queryAllByRole("button").length, 0);
	assert.deepEqual(
		row().keys.map(({ id }) => id),
		["Escape", "Tab", "ctrl", "alt", "ArrowLeft", "ArrowUp", "ArrowDown", "ArrowRight", "paste"],
	);
	row().onKey("Escape");
	row().onKey("ctrl");
	await waitFor(() => assert.equal(ctrl(), true));
	row().onKey("ArrowLeft");
	await waitFor(() => assert.equal(ctrl(), false));
	row().onKey("paste");
	assert.deepEqual(pressed, [ESC, CTRL_LEFT, "paste"]);
	assert.deepEqual(errors, []);
});
