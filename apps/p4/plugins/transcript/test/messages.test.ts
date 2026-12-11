// The transcript plugin's messages of the figures below the composer: few characters, in the reader's locale: tokens
// short ("9.3K/128K"), the cache hit rate ("CH 99%", "CH –" before a request), the cost in whole dollars ("$0", "<$1",
// "$12", "$1.2K") and exact in its popover.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLanguage } from "@earendil-works/p4/v1";
import { messages } from "../messages.ts";

/** A language of `locale` with no catalog of its own (texts from the first catalog, numbers in the locale's form). */
const language = (locale: string) =>
	createLanguage(locale, { catalogs: new Map(), own: new Map(), locales: [] }, () => {});

const en = messages.in(language("en-US"));

describe("the figures' messages", () => {
	it("show the context as tokens short, used of the window; without a model, no window", () => {
		assert.equal(`${en("tokenCount", 0)}${en("contextSize", 128_000)}`, "0/128K");
		assert.equal(`${en("tokenCount", 9_349)}${en("contextSize", 128_000)}`, "9.3K/128K");
		assert.equal(`${en("tokenCount", 123_456)}${en("contextSize", 1_050_000)}`, "123K/1.1M");
		assert.equal(`${en("tokenCount", 980)}${en("contextSize", null)}`, "980/–");
		assert.equal(en("contextFigureName", 9_349, 128_000), "Context: 9,349 of 128,000 tokens used");
		assert.equal(en("contextShare", 0.073), "7% used");
	});

	it("show the cache hit rate as a share, and none before a request", () => {
		assert.equal(en("cacheFigure", 0.994), "CH 99%");
		assert.equal(en("cacheFigure", null), "CH –");
	});

	it("show the cost in whole dollars below the composer, exact in its popover", () => {
		assert.equal(en("costFigure", 0), "$0");
		assert.equal(en("costFigure", 0.031), "<$1");
		assert.equal(en("costFigure", 12.4), "$12");
		assert.equal(en("costFigure", 1_234), "$1.2K");
		assert.equal(en("money", 12.4), "$12.40");
		assert.equal(en("money", 0.031), "$0.031");
		assert.equal(en("money", 0), "$0.00");
		assert.equal(en("costFigureName", 0.00041), "Cost of this conversation: $0.00041");
	});

	it("show the figures' numbers in the reader's locale", () => {
		const de = messages.in(language("de"));
		assert.equal(`${de("tokenCount", 9_300)}${de("contextSize", 128_000)}`, "9300/128.000");
		assert.equal(de("cacheFigure", 0.994), "CH 99\u00a0%");
		assert.equal(de("costFigure", 12.4), "12\u00a0$");
	});
});
