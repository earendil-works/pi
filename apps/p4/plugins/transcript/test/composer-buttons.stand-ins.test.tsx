// The composer's buttons (`composer-buttons.tsx`, `composer.tsx`) on page stand-ins (`test/mentions-stand-ins.ts`: the
// session's composer with the mention probes, two probe repositories): the buttons of a slot come in plugin order
// across plugins, a desktop showing every one, a phone two and the rest in More, in order; a composer where no session
// is takes the row below and the suggestions, not the buttons beside Send. In a browser (`composer-buttons.test.ts`): a
// press on a button, and a pick in More, leaving the focus and the caret in the field.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { insertText, type PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { Composer } from "@earendil-works/p4/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { mentionsStandIns, SESSION_PLACE, WHERE } from "../../../test/mentions-stand-ins.ts";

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

/** The composer at `viewport`, writing in the session (`noSession`: where no session is, the session's place). */
async function composer(viewport: Viewport, noSession = false): Promise<PageStandIns> {
	page = await mentionsStandIns(viewport, context);
	page.render(
		<Composer
			where={noSession ? { workspace: SESSION_PLACE } : WHERE}
			draft="buttons"
			check={async (mentions) => mentions.map(() => "readable")}
			send={async () => null}
		/>,
	);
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

describe("the composer's buttons on stand-ins", () => {
	it("come in plugin order across plugins, every one in the row (desktop)", async () => {
		await composer(DESKTOP);
		await present('[data-probe-button="footer-z"]');
		assert.deepEqual(footerButtons(), ["footer-a", "footer-b", "footer-c", "footer-z"], "every one, in order");
		assert.ok(document.querySelector("[data-composer-more]") === null, "no More");
	});

	it("come in plugin order across plugins: two in the row, the rest in More, in order (phone)", async () => {
		const opened = await composer(PHONE);
		await present('[data-probe-button="footer-a"]');
		assert.deepEqual(footerButtons(), ["footer-a", "footer-b"], "two in the row");
		await opened.user.click(await present("[data-composer-more]"));
		await present('[data-composer-more-popup] [data-probe-button="footer-z"]');
		assert.deepEqual(footerButtons("[data-composer-more-popup]"), ["footer-c", "footer-z"], "the rest in More");
	});

	for (const viewport of [PHONE, DESKTOP])
		it(`a composer where no session is takes the row below and the suggestions, not the buttons beside Send (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const opened = await composer(viewport, true);
			await present('[data-probe-button="footer-a"]');
			assert.ok(document.querySelector('[data-probe-button="voice"]') === null, "no button beside Send");
			const field = await present("[data-message]");
			await opened.user.click(field);
			insertText(field, "@open");
			await present('[data-suggestion="Open plan"]');
		});
});
