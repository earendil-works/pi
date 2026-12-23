// The rail's foot (`rail-foot.tsx`) in the whole coding app on page stand-ins (`coding-stand-ins.tsx`): from a session's
// settings ⚙ goes to Global and closes back to the tab; a redesign replacing `RailFootView` with `replaces`, its own
// controls driving the sidebar, the drawer and the things switch. The foot alone: `rail-foot.component.test.tsx`; the phone's real
// drawer: `rail-foot.test.ts`, in a browser.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, P3, PI } from "../../../test/coding-stand-ins.tsx";
import codingFootReplaced from "../../../test/plugins/coding-foot-replaced/web.tsx";

// The browser's `rail-foot.test.ts` keeps the phone's run (the real drawer twice); the desktop's in the coding app's
// world, its session returned to (ERNDL-1768).
describe("the rail's foot in the coding app", () => {
	let shown: PageStandIns | undefined;
	afterEach(() => shown?.close(context));

	it("the gear goes from session settings to Global, then closes back to the tab (desktop)", async () => {
		const session = at([PI, P3, DEPLOY_FIX]);
		shown = await codingStandIns({ address: session, viewport: DESKTOP }, context);
		const present = (selector: string) =>
			waitFor(() => {
				const found = document.querySelector<HTMLElement>(selector);
				assert.ok(found !== null, `${selector} there`);
				return found;
			});
		// The session's Settings from its rail row's ⋯.
		await shown.user.click(await present(`[data-coding-item='${DEPLOY_FIX}'] [data-coding-more]`));
		await shown.user.click(await present('[data-coding-action="pi.coding.settings"]'));
		await present('[data-coding-session-settings="things"]');
		const settings = shown.history.url;
		const gear = "[data-coding-sidebar] [data-coding-rail-foot] [data-coding-pi-settings]";
		await shown.user.click(await present(`${gear}[aria-pressed="false"]`));
		await present(`[data-coding-place-settings="${PI}"]`);
		await shown.user.click(await present(`${gear}[aria-pressed="true"]`));
		await waitFor(() => assert.equal(shown!.history.url, settings));
		await present('[data-coding-session-settings="things"]');
		assert.deepEqual(shown.errors, []);
	});
});

describe("a redesigned rail foot", () => {
	let shown: PageStandIns | undefined;
	afterEach(() => shown?.close(context));

	/** The element `selector` finds, once there. */
	const present = (selector: string) =>
		waitFor(() => {
			const found = document.querySelector<HTMLElement>(selector);
			assert.ok(found !== null, `${selector} there`);
			return found;
		});

	it("replaces RailFootView through Components with replaces: its own collapse, things switch and ⚙ (desktop)", async () => {
		shown = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				facets: [{ name: "coding-foot-replaced", facet: codingFootReplaced }],
			},
			context,
		);
		const foot = '[data-coding-sidebar] [data-test-my-foot="sidebar"]';
		await present(`${foot} [data-test-my-settings="off"]`);
		assert.ok(document.querySelector("[data-coding-rail-foot]") === null, "the built-in foot replaced");
		await shown.user.click(await present(`${foot} [data-test-my-things="content"]`));
		await present(`${foot} [data-test-my-things="all"]`);
		await shown.user.click(await present(`${foot} [data-test-my-collapse]`));
		await present("[data-coding-sidebar][data-collapsed]");
		await shown.user.click(await present(`${foot} [data-test-my-collapse]`));
		await waitFor(() =>
			assert.ok(document.querySelector("[data-coding-sidebar][data-collapsed]") === null, "expanded again"),
		);
		await shown.user.click(await present(`${foot} [data-test-my-settings="off"]`));
		await present(`[data-coding-place-settings="${PI}"]`);
		await present(`${foot} [data-test-my-settings="on"]`);
		assert.deepEqual(shown.errors, []);
	});

	it("gives the drawer's foot its close (phone)", async () => {
		shown = await codingStandIns(
			{ address: at([PI]), viewport: PHONE, facets: [{ name: "coding-foot-replaced", facet: codingFootReplaced }] },
			context,
		);
		await shown.user.click(await present("[data-coding-rail-open]"));
		await shown.user.click(await present('[data-coding-drawer] [data-test-my-foot="drawer"] [data-test-my-close]'));
		await waitFor(() => assert.ok(document.querySelector("[data-coding-drawer]") === null, "the drawer closed"));
		assert.deepEqual(shown.errors, []);
	});
});
