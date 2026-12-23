// The Plugins chip (`plugins-chip.tsx`) in a page of its own: each status the owner's plugins can have, named in full
// with its own icon, a count on a phone's compact chip (the bar draws it of the server's own status in a browser:
// `plugins-chip.test.ts`); in the chrome's frame, no app registered, a person who isn't an owner is shown no chip and
// never holds `pi.control.plugins`, the page decided (the account shown) all the same.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import {
	ErrorIcon,
	PolicyIcon,
	PublishedWithChangesIcon,
	RestartAltIcon,
	ShapesIcon,
} from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { renderToStaticMarkup } from "react-dom/server";
import { PluginsChip } from "../plugins-chip.tsx";
import { CHROME, Root } from "./chrome-world.tsx";

describe("the Plugins status", () => {
	for (const form of ["desktop", "phone"] as const) {
		it(`names each status in full and uses its own icon (${form})`, async () => {
			const page = await componentPage({ builtIns: CHROME });
			const compact = form === "phone";
			for (const [state, Icon, text, count] of [
				[{ kind: "updates", count: 2 }, ShapesIcon, "2 plugin updates", "2"],
				[{ kind: "changed", count: 25 }, PublishedWithChangesIcon, "25 plugins changed", "9+"],
				[{ kind: "restart" }, RestartAltIcon, "Restart needed", ""],
				[{ kind: "failed", count: 3 }, ErrorIcon, "3 plugins failed", ""],
				[{ kind: "policy" }, PolicyIcon, "Device policy has a problem", ""],
			] as const) {
				page.render(<PluginsChip compact={compact} state={state} />);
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
				assert.equal(shown.textContent, compact ? count : text);
			}
		});
	}

	it("is not shown to a person who isn't an owner, who never holds pi.control.plugins", async () => {
		const page = await componentPage({ as: "viewer", builtIns: CHROME });
		page.render(<Root />);
		await waitFor(() => assert.ok(document.querySelector("[data-account]") !== null, "the account shown"));
		await waitFor(() => assert.ok(document.querySelector("[data-note='nothingToShow']") !== null, "home"));
		await page.loaded();
		assert.ok(document.querySelector("[data-plugins-chip]") === null, "no chip");
		// Me is in (the account shows): the page decided, and asked for no pi.control.plugins.
		assert.deepEqual(
			page.frames.holds().filter(({ contract }) => contract === "pi.control.plugins"),
			[],
			"pi.control.plugins never held",
		);
	});
});
