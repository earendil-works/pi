// The version control plugin's texts: every key has a text, and a second catalog renders in its place.

import assert from "node:assert/strict";
import { it } from "node:test";
import { createLanguage } from "@earendil-works/pi-roam/v1";
import { checkCatalog } from "../../../test/things/catalog.ts";
import { messages, treeLineCount } from "../messages.ts";

it("has every text", () => checkCatalog(messages));

it("keeps K and M in the file tree, with a localized decimal and at most three significant digits", () => {
	const inLocale = (locale: string) =>
		messages.in(createLanguage(locale, { catalogs: new Map(), own: new Map(), locales: [] }, () => {}));
	const en = inLocale("en-US");
	assert.equal(treeLineCount(en, 999), "999");
	assert.equal(treeLineCount(en, 1_000), "1K");
	assert.equal(treeLineCount(en, 12_345), "12.3K");
	assert.equal(treeLineCount(en, 987_654), "988K");
	assert.equal(treeLineCount(en, 999_499), "999K");
	assert.equal(treeLineCount(en, 999_500), "1M");
	assert.equal(treeLineCount(en, 999_999), "1M");
	assert.equal(treeLineCount(en, 1_050_000), "1.1M");
	const de = inLocale("de");
	assert.equal(treeLineCount(de, 12_345), "12,3K");
	assert.equal(treeLineCount(de, 1_234_567), "1,2M");
});
