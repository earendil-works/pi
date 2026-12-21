// `useMessageText` and `useErrorText` (`src/things/texts.ts`) kept past a language change, on page stand-ins: a function
// a component took at its mount renders the current language when called later, as a fresh one does, and keeps no
// other; the language a plugin apply replaced (the host's reloads moving around the change) goes once the reader
// settled (`useSettled`), so a retired generation's translations aren't kept by a captured function.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { applying } from "@earendil-works/chord/surfaces";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	hostLanguage,
	type MessageData,
	plugin,
	Translations,
} from "@earendil-works/pi-roam/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useErrorText, useMessageText } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useRef } from "react";
import { collected } from "../until.ts";

/** A plugin's catalogs: one word, in English and German. */
const words = plugin("test.texts").messages({ en: { word: "one" }, de: { word: "eins" } });

/** The plugin's page facet: its catalogs. */
const catalogs = defineFacet((_host, self) => self.contribute(Translations, words.translations));

const WORD: MessageData = words.message("word");

/** A refusal carrying the word as its message, as the server sends one. */
const REFUSAL = { code: "denied", details: { message: WORD } };

/** The word through the functions of this render and through those its mount took: `now|kept|error now|error kept`. */
function Kept() {
	const text = useMessageText();
	const errorText = useErrorText();
	const kept = useRef({ text, errorText });
	return (
		<p data-texts="">
			{[text(WORD), kept.current.text(WORD), errorText(REFUSAL), kept.current.errorText(REFUSAL)].join("|")}
		</p>
	);
}

/** What `Kept` shows. */
const text = () => document.querySelector("[data-texts]")?.textContent;

describe("a message function kept past a language change", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("renders the current language and, once the apply's reader settled, keeps the replaced one not", async () => {
		page = await pageStandIns({ facets: [{ name: "texts", facet: catalogs }] }, context);
		page.behavior.setLanguage("en");
		page.render(<Kept />);
		await waitFor(() => assert.equal(text(), "one|one|one|one"));
		const english = new WeakRef(hostLanguage(page.host).read()!);
		// The language changes inside a plugin apply, as a reload's new translations change it (the client's `applying`).
		const shown = page;
		await applying(shown.host, async () => {
			shown.rendered("Kept");
			shown.behavior.setLanguage("de");
			await waitFor(() => assert.equal(text(), "eins|eins|eins|eins", "the kept functions read the language now"));
			// The reader settles: the change's render and two of its own, after which React keeps nothing of the English one.
			const renders: unknown[] = [];
			await waitFor(() => {
				renders.push(...shown.rendered("Kept"));
				assert.ok(renders.length >= 3, `${renders.length} renders`);
			});
		});
		assert.ok(await collected([english]), "the replaced language collected");
		assert.deepEqual(page.errors, []);
	});
});
