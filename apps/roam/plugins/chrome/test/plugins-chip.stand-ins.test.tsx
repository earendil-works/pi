// The Plugins chip (`plugins-chip.tsx`) on page stand-ins (`chrome-stand-ins.tsx`'s frame, no app registered; the
// browser's `plugins-chip.test.ts`, ERNDL-1768): a person who isn't an owner is shown no chip and never holds
// `pi.control.plugins`, the page decided (the account shown) all the same.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { PluginsStatus } from "@earendil-works/pi-roam/v1/control";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import {
	ErrorIcon,
	PolicyIcon,
	PublishedWithChangesIcon,
	RestartAltIcon,
	ShapesIcon,
} from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { renderToStaticMarkup } from "react-dom/server";
import { ownerPluginsStandIn } from "../../../test/owner-plugins-stand-in.ts";
import { chromeStandIns, PI, Root } from "./chrome-stand-ins.tsx";

let page: PageStandIns | undefined;
afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

describe("the Plugins status on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`names each status in full and uses its own icon (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const status = standInValue<PluginsStatus>({ kind: "none" });
			page = await chromeStandIns(
				{ address: "/", owner: true, viewport, serve: ownerPluginsStandIn(status) },
				context,
			);
			for (const [state, Icon, text, count] of [
				[{ kind: "updates", count: 2 }, ShapesIcon, "2 plugin updates", "2"],
				[{ kind: "changed", count: 25 }, PublishedWithChangesIcon, "25 plugins changed", "9+"],
				[{ kind: "restart" }, RestartAltIcon, "Restart needed", ""],
				[{ kind: "failed", count: 3 }, ErrorIcon, "3 plugins failed", ""],
				[{ kind: "policy" }, PolicyIcon, "Device policy has a problem", ""],
			] as const) {
				status.set(state);
				const shown = await waitFor(() => {
					const element = document.querySelector(`[data-plugins-chip="${state.kind}"]`);
					assert.ok(element !== null, text);
					return element;
				});
				assert.equal(shown.getAttribute("aria-label"), text);
				assert.equal(shown.getAttribute("aria-live"), "polite");
				assert.equal(shown.closest("a")?.getAttribute("href"), "/?app=pi.chrome.plugins");
				assert.equal(shown.closest("a")?.getAttribute("aria-labelledby"), shown.id);
				assert.equal(shown.querySelector("svg")?.outerHTML, renderToStaticMarkup(<Icon />));
				assert.equal(shown.textContent, viewport.phone ? count : text);
			}
		});
	}

	it("is not shown to a person who isn't an owner, who never holds pi.control.plugins", async () => {
		page = await pageStandIns(
			{
				as: { person: ids.person("kim"), name: "Kim" },
				tree: { workspace: PI, kind: ids.kind("pi.things.pi"), name: "Root" },
				builtIns: ["chrome", "things", "layout", "preferences"],
				address: "/",
			},
			context,
		);
		page.render(<Root />);
		await waitFor(() => assert.ok(document.querySelector("[data-account]") !== null, "the account shown"));
		await waitFor(() => assert.ok(document.querySelector("[data-note='nothingToShow']") !== null, "home"));
		assert.ok(document.querySelector("[data-plugins-chip]") === null, "no chip");
		// Me is in (the account shows): the page decided, and asked for no pi.control.plugins.
		assert.deepEqual(
			page.frames.holds().filter(({ contract }) => contract === "pi.control.plugins"),
			[],
			"pi.control.plugins never held",
		);
	});
});
