// The environments plugin's page side (`web.tsx`) on page stand-ins (the things probe's `settings` and
// `settings-thing`, `test/plugins/things-probe`) at a desktop's width, This device seeded fixed in Pi: Pi's Settings
// lists it (its Here row) with its kind's title and icon; its own Settings face has no Share (a machine is shared
// through its place) and its 🔒 line under the head. In a browser (`web.test.ts`): the phone's run on the real store,
// where the plugin seeds This device, and `useMachines` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { ComputerIcon, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import probeWeb from "../../../test/plugins/things-probe/web.tsx";
import { ThisDevice } from "../contract.ts";

const PI = ids.workspace("pi");
const device = ids.thing("device", ThisDevice);

/**
 * Pi, holding This device (fixed, as the plugin seeds it; the reader may share it, so only its face keeps Share off),
 * the reader its owner.
 */
const TREE: StandInPlace = {
	workspace: PI,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	ticks: ["move", "rename", "hide", "share"],
	things: [{ thing: device, kind: ThisDevice.name, name: "This device", ticks: ["use"], fixed: true, shares: true }],
};

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The page's root, as the page draws it: the probe's page. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

/** The things probe's `probe` at Pi, with `params`, the environments plugin's page facet loaded. */
async function probed(probe: string, params: Readonly<Record<string, string>>): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: TREE,
			kinds: [ThisDevice],
			workspaceKinds: [Place],
			builtIns: ["things", "environments"],
			facets: [{ name: "things-probe", facet: probeWeb }],
			address: `/w/${PI}?${new URLSearchParams({ probe, w: PI, ...params })}`,
			viewport: DESKTOP,
		},
		context,
	);
	page.render(<Root />);
	return page;
}

describe("the environments plugin's page side on stand-ins (desktop)", () => {
	it("This device in Pi's Settings, by its kind's title and icon", async () => {
		await probed("settings", {});
		const row = await present(`[data-things-row="${device}"]`);
		assert.deepEqual(
			{ name: row.querySelector('[class*="label"]')?.textContent, icon: row.querySelector("svg")?.outerHTML },
			{ name: "This device", icon: renderToStaticMarkup(createElement(ComputerIcon)) },
		);
	});

	it("This device's own Settings: its 🔒 line, no Share", async () => {
		await probed("settings-thing", { t: device });
		await present("[data-things-thing-settings]:not([data-drawing]) [data-things-fixed-line]");
		assert.ok(document.querySelector("[data-things-share]") === null, "no Share on a machine");
	});
});
