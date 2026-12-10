// The notes plugin's messages: every key of its catalog has a text, and a second catalog renders instead; a note's
// `written` shows its time in the reader's language (`formatTime`, target §5).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLanguage, formatTime } from "@earendil-works/p4/v1";
import { checkCatalog } from "../../../test/things/catalog.ts";
import { messages } from "../messages.ts";

/** A language of `locale` with no catalog of its own (texts fall back to the first catalog, times follow the locale). */
const language = (locale: string) =>
	createLanguage(locale, { catalogs: new Map(), own: new Map(), locales: [] }, () => {});

describe("the notes plugin's messages", () => {
	it("have a text for every key, and a second catalog renders in their place", () => {
		checkCatalog(messages);
	});

	it("show when a note was written in the reader's language", () => {
		const at = new Date(2026, 10, 3, 14, 5).getTime();
		assert.equal(messages.in(language("de"))("written", "Ada", at), "Ada · 03.11.2026, 14:05");
		assert.equal(messages.in(language("en-US"))("written", "Ada", at), "Ada · Nov 3, 2026, 2:05 PM");
		// Outside a render: the platform's locale, as `formatTime` itself.
		assert.equal(
			messages("written", "Ada", at),
			`Ada · ${formatTime(at, { dateStyle: "medium", timeStyle: "short" })}`,
		);
	});
});
