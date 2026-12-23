// The German catalogs in a page at a desktop's width: on a device speaking German (`de-DE`), with the plugin's
// page facet beside the chrome's, the person's own modal route (`?modal=pi.chrome.me`) is German, its texts from these
// catalogs: its sections' groups ("Du", "Deine Präferenzen"), the language's row "Browsersprache", this browser's
// sign-in under "Dieser Browser" with its Sign out "In diesem Browser abmelden", the theme's row "Farbschema". In a
// browser (`web.test.ts`): the shipped plugin discovered without a fixture, the page's `lang` (Chord's root element),
// German chosen in the language choice, kept over a new document on an English device, and home's texts (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PAGE_SIGN_IN_STORAGE, until } from "@earendil-works/pi-roam/v1";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";

/** The page's root, as the page draws it: the chrome's frame. */
function Root() {
	const Frame = useRegistry(PageRoot);
	return Frame === undefined ? null : <Frame />;
}

/** The text of `selector`'s element, once it shows. */
function textOf(selector: string): Promise<string | null> {
	return waitFor(() => {
		const found = document.querySelector(selector);
		assert.ok(found !== null, `${selector} there`);
		return found.textContent;
	});
}

describe("the German catalogs", () => {
	it("translate the personal page on a German device", async () => {
		const page = await componentPage({
			as: "outsider",
			builtIns: ["chrome", "things", "layout", "preferences", "translations"],
			address: "/?modal=pi.chrome.me/preferences",
			language: "de-DE",
		});
		// This tab's sign-in: the page's own, as its start keeps it.
		const mine = await page.host.get(MySignIns, {}, context);
		const { rows } = (await until(mine.list, (list) => (list?.rows.length ?? 0) > 0, context))!;
		sessionStorage.setItem(PAGE_SIGN_IN_STORAGE, `${rows[0]!.signIn}.secret`);
		page.render(<Root />);
		const language = '[data-preference-choice="pi.chrome.language"]';
		await waitFor(() =>
			assert.equal(document.querySelector(language)?.textContent, "SpracheBrowsersprache", "the language's row"),
		);
		assert.equal(
			document.querySelector('[data-preference-choice="pi.chrome.theme"]')?.textContent,
			"FarbschemaSystem",
			"the theme's row",
		);
		assert.ok(document.querySelector("[data-me]")?.textContent?.includes("Deine Präferenzen"), "its groups");
		await page.loaded();
		await page.user.click(document.querySelector<HTMLElement>('[data-me-section="sign-ins"]')!);
		assert.equal(await textOf('[data-sign-in-group="here"] h3'), "Dieser Browser", "this browser's sign-in");
		assert.equal(
			document.querySelector("[data-this-browser] [data-sign-in-out]")?.getAttribute("aria-label"),
			"In diesem Browser abmelden",
			"its Sign out",
		);
	});
});
