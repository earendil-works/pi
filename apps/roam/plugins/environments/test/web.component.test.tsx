// The environments plugin's page side (`web.tsx`) in a page (the things probe's `settings` and `settings-thing`,
// `test/plugins/things-probe`) at a desktop's width, for Pi's owner, over This device as the plugin seeds it, fixed in Pi:
// Pi's Settings lists it (its Here row) with its kind's title and icon; its own Settings face has no Share (a machine is
// shared through its place) and its 🔒 line under the head. In a browser (`web.test.ts`): the phone's run, and
// `useMachines` (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { idOf } from "@earendil-works/pi-roam/v1";
import { ComputerIcon, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import probeWeb from "../../../test/plugins/things-probe/web.tsx";
import { absent, present, worldPage } from "../../../test/world-page.tsx";
import { ThisDevice } from "../contract.ts";

/** The page's root, as the page draws it: the probe's page. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

/** The things probe's `probe` at Pi (of This device: `t`), the environments plugin's page facet loaded, all it asked for there. */
async function probed(probe: string) {
	const { page, device } = await worldPage(
		{
			as: "owner",
			builtIns: ["things", "environments"],
			facets: [{ name: "things-probe", facet: probeWeb }],
		},
		async ({ pi, things }) => {
			const device = (await things.placesIn(pi))
				.map((place) => idOf(ThisDevice, place))
				.find((id) => id !== undefined)!;
			return { device, address: `/w/${pi}?${new URLSearchParams({ probe, w: pi, t: device })}` };
		},
	);
	page.render(<Root />);
	await page.loaded();
	return device;
}

describe("the environments plugin's page side (desktop)", () => {
	it("This device in Pi's Settings, by its kind's title and icon", async () => {
		const device = await probed("settings");
		const row = await present(`[data-things-row="${device}"]`);
		assert.deepEqual(
			{ name: row.querySelector('[class*="label"]')?.textContent, icon: row.querySelector("svg")?.outerHTML },
			{ name: "This device", icon: renderToStaticMarkup(createElement(ComputerIcon)) },
		);
	});

	it("This device's own Settings: its 🔒 line, no Share", async () => {
		await probed("settings-thing");
		await present("[data-things-thing-settings]:not([data-drawing]) [data-things-fixed-line]");
		assert.ok(absent("[data-things-share]"), "no Share on a machine");
	});
});
