// The composer's buttons (`composer-buttons.tsx`, `composer.tsx`) in Chromium (the
// session's composer with the two mention probes): the buttons of a slot come in plugin order
// across plugins, a desktop showing every one, a phone two and the rest in More, in order; a composer where no session
// is (a new-session screen) takes every slot, the buttons beside Send among them; the row under the composer's frame
// (`below`) holds its parts outside the frame, every one at a phone's width too, a press inserting as any button's, and
// shows no row where the placing view leaves the slot out. In the full app (`composer-buttons.test.ts`): a
// press on a button, and a pick in More, leaving the focus and the caret in the field.

// roam-test: plugins test/plugins/mention-kind test/plugins/mention-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { Composer, type ComposerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { CardKind } from "../../../test/plugins/mention-kind/contract.ts";
import mentionKind from "../../../test/plugins/mention-kind/web.tsx";
import mentionProbe from "../../../test/plugins/mention-probe/web.tsx";
import mentionProbe2 from "../../../test/plugins/mention-probe-2/web.tsx";
import { worldPage } from "../../../test/world-page.tsx";

/**
 * The composer at `viewport`, writing in the session (`noSession`: where no session is, the session's place), taking
 * `slots` (none given: every slot).
 */
async function composer(viewport: Viewport, noSession = false, slots?: readonly ComposerPart["slot"][]) {
	const { page, workspace } = await worldPage(
		{
			viewport,
			builtIns: ["things", "preferences", "transcript", "mentions", "providers"],
			facets: [
				{ name: "mention-kind", facet: mentionKind },
				{ name: "mention-probe", facet: mentionProbe },
				{ name: "mention-probe-2", facet: mentionProbe2 },
			],
		},
		async ({ team, place, someone, thing }) => {
			await someone("Leo", "editor");
			await thing(CardKind, "Card");
			return { workspace: await place("Deploy fix", team, SessionWorkspace) };
		},
	);
	page.render(
		<Composer
			where={noSession ? { workspace } : { workspace, session: sessionOf(workspace) }}
			draft="buttons"
			check={async (mentions) => mentions.map(() => "readable")}
			send={async () => null}
			slots={slots}
		/>,
	);
	await present('[data-probe-button="footer-a"]');
	await page.loaded();
	return page;
}

/** The probe buttons of the row below the field (`within`: inside that element), in the order drawn. */
const footerButtons = (within = "[data-composer-footer]") =>
	[...document.querySelectorAll<HTMLElement>(`${within} [data-probe-button^=footer]`)].map(
		(button) => button.dataset.probeButton,
	);

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

describe("the composer's buttons", () => {
	it("come in plugin order across plugins, every one in the row (desktop)", async () => {
		await composer(DESKTOP);
		await present('[data-probe-button="footer-z"]');
		assert.deepEqual(footerButtons(), ["footer-a", "footer-b", "footer-c", "footer-z"], "every one, in order");
		assert.ok(document.querySelector("[data-composer-more]") === null, "no More");
	});

	it("come in plugin order across plugins: two in the row, the rest in More, in order (phone)", async () => {
		const opened = await composer(PHONE);
		assert.deepEqual(footerButtons(), ["footer-a", "footer-b"], "two in the row");
		await opened.user.click(await present("[data-composer-more]"));
		await present('[data-composer-more-popup][data-open] [data-probe-button="footer-z"]');
		assert.deepEqual(footerButtons("[data-composer-more-popup]"), ["footer-c", "footer-z"], "the rest in More");
	});

	for (const viewport of [PHONE, DESKTOP])
		it(`a composer where no session is takes every slot: the buttons beside Send, the row below and the suggestions (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const opened = await composer(viewport, true);
			await present('[data-composer-field] [data-probe-button="voice"]');
			const field = await present("[data-message]");
			await opened.user.click(field);
			await opened.user.keyboard("@open");
			assert.equal(field.textContent?.trim(), "@open");
			await present('[data-suggestions]:not([data-stale]) [data-suggestion="Open plan"]');
		});

	it("holds the row under the frame's parts outside the frame, every one on a phone, a press inserting", async () => {
		const opened = await composer(PHONE, true);
		const chip = await present('[data-composer-below] [data-probe-button="below-idea"]');
		assert.ok(chip.closest("[data-composer]") === null, "outside the composer's frame");
		await opened.user.click(chip);
		await waitFor(() => assert.equal(document.querySelector("[data-message]")?.textContent?.trim(), "an idea"));
	});

	it("shows no row under the frame where the placing view leaves its slot out", async () => {
		await composer(DESKTOP, true, ["controls", "footer", "suggestions", "attach"]);
		assert.ok(document.querySelector("[data-composer-below]") === null, "no row");
	});
});
