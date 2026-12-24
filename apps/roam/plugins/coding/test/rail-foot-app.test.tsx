// The rail's foot (`rail-foot.tsx`) in the whole coding app on its server (`codingPage`): from a session's settings ⚙ goes to
// Global and closes back to the tab; a redesign replacing `RailFootView` with `replaces`, its own controls driving the
// sidebar, the drawer and the things switch. The foot alone: `rail-foot.component.test.tsx`; the phone's real drawer, twice:
// `rail-foot.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { at, codingPage } from "../../../test/coding-page.tsx";
import codingFootReplaced from "../../../test/plugins/coding-foot-replaced/web.tsx";
import { absent, gone, here, present } from "../../../test/world-page.tsx";

/** The foot redesigned. */
const REDESIGNED = [{ name: "coding-foot-replaced", facet: codingFootReplaced }];

describe("the rail's foot in the coding app", () => {
	it("the gear goes from session settings to Global, then closes back to the tab", async () => {
		const { page, pi, deployFix } = await codingPage({}, ({ pi, p3, deployFix }) => ({
			address: at([pi, p3, deployFix]),
		}));
		// The session's Settings from its rail row's ⋯.
		await page.user.click(await present(`[data-coding-item='${deployFix}'] [data-coding-more]`));
		await page.user.click(await present('[data-coding-action="pi.coding.settings"]'));
		await present('[data-coding-session-settings="things"]');
		const settings = here();
		const gear = "[data-coding-sidebar] [data-coding-rail-foot] [data-coding-pi-settings]";
		await page.user.click(await present(`${gear}[aria-pressed="false"]`));
		await present(`[data-coding-place-settings="${pi}"]`);
		await page.user.click(await present(`${gear}[aria-pressed="true"]`));
		await waitFor(() => assert.equal(here(), settings));
		await present('[data-coding-session-settings="things"]');
	});
});

describe("a redesigned rail foot", () => {
	it("replaces RailFootView through Components with replaces: its own collapse, things switch and ⚙", async () => {
		const { page, pi } = await codingPage({ facets: REDESIGNED }, ({ pi }) => ({ address: at([pi]) }));
		const foot = '[data-coding-sidebar] [data-test-my-foot="sidebar"]';
		await present(`${foot} [data-test-my-settings="off"]`);
		assert.ok(absent("[data-coding-rail-foot]"), "the built-in foot replaced");
		await page.user.click(await present(`${foot} [data-test-my-things="content"]`));
		await present(`${foot} [data-test-my-things="all"]`);
		await page.user.click(await present(`${foot} [data-test-my-collapse]`));
		await present("[data-coding-sidebar][data-collapsed]");
		await page.user.click(await present(`${foot} [data-test-my-collapse]`));
		await gone("[data-coding-sidebar][data-collapsed]");
		await page.user.click(await present(`${foot} [data-test-my-settings="off"]`));
		await present(`[data-coding-place-settings="${pi}"]`);
		await present(`${foot} [data-test-my-settings="on"]`);
	});

	it("gives the drawer's foot its close (phone)", async () => {
		const { page } = await codingPage({ viewport: PHONE, facets: REDESIGNED }, ({ pi }) => ({ address: at([pi]) }));
		await page.user.click(await present("[data-coding-rail-open]"));
		await page.user.click(await present('[data-coding-drawer] [data-test-my-foot="drawer"] [data-test-my-close]'));
		await gone("[data-coding-drawer]");
	});
});
