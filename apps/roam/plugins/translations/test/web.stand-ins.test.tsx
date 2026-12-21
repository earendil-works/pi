// The German catalogs on page stand-ins at a desktop's width: on a device speaking German (`de-DE`), with the plugin's
// page facet beside the chrome's, the person's own modal route (`?modal=pi.chrome.me`) is German, its texts from these
// catalogs: its sections' groups ("Du", "Deine Präferenzen"), the language's row "Browsersprache", this browser's
// sign-in under "Dieser Browser" with its Sign out "In diesem Browser abmelden", the theme's row "Farbschema". In a
// browser (`web.test.ts`): the shipped plugin discovered without a fixture, the page's `lang` (Chord's root element),
// German chosen in the language choice, kept over a new document on an English device, and home's texts (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	ordered,
	PAGE_SIGN_IN_STORAGE,
	type PiPersonRow,
} from "@earendil-works/pi-roam/v1";
import { MySignIn, MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";

const anna = ids.person("anna");

/** Anna's sign-ins: this browser's, `s1`. */
const SIGN_INS: StandIn = (() => {
	const own: MySignIn = {
		signIn: "s1" as MySignIn["signIn"],
		provider: "test",
		label: "Chrome · Linux",
		kind: "browser",
		createdAt: 1000 as EpochMs,
		lastUsedAt: 2000 as EpochMs,
	};
	const rows = standInRows("my-sign-ins", ordered(MySignIn, { key: ["signIn"] }), [own]);
	return {
		serve: (host) => {
			rows.serve(host);
			host.serve(MySignIns, (_params, _principal, self) => ({
				list: rows.list(self, "list").value,
				more: async () => null,
				revoke: async () => true,
				linkDevice: async () => {
					throw new Error("no device link in this case");
				},
			}));
		},
	};
})();

/** Anna in Pi's people, a member. */
const ANNA: PiPersonRow = {
	person: anna,
	name: "Anna",
	owner: false,
	machineOwner: false,
	firstRole: null,
	roleCount: 0,
};

/** The page's root, as the page draws it: the chrome's frame. */
function Root() {
	const Frame = useRegistry(PageRoot);
	return Frame === undefined ? null : <Frame />;
}

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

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
		page = await pageStandIns(
			{
				as: { person: anna, name: "Anna" },
				tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
				people: [ANNA],
				serve: [SIGN_INS],
				builtIns: ["chrome", "things", "layout", "preferences", "translations"],
				address: "/?modal=pi.chrome.me/preferences",
				language: "de-DE",
				viewport: DESKTOP,
			},
			context,
		);
		// This tab's sign-in: `s1`.
		sessionStorage.setItem(PAGE_SIGN_IN_STORAGE, "s1.secret");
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
		await page.user.click(document.querySelector<HTMLElement>('[data-me-section="sign-ins"]')!);
		assert.equal(await textOf('[data-sign-in-group="here"] h3'), "Dieser Browser", "this browser's sign-in");
		assert.equal(
			document.querySelector("[data-this-browser] [data-sign-in-out]")?.getAttribute("aria-label"),
			"In diesem Browser abmelden",
			"its Sign out",
		);
		assert.deepEqual(page.errors, []);
	});
});
