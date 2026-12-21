// The figures below the composer in the reader's locale: tokens, cache hit rate and cost, with more precision in
// the cost's popover and accessible name.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLanguage } from "@earendil-works/pi-roam/v1";
import { costFigure, messages } from "../messages.ts";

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

	it("show cents until they round to $100, then whole dollars, compact from $1,000", () => {
		assert.equal(costFigure(en, 0), "$0.00");
		assert.equal(costFigure(en, 0.009), "<$0.01");
		assert.equal(costFigure(en, 0.01), "$0.01");
		assert.equal(costFigure(en, 0.031), "$0.03");
		assert.equal(costFigure(en, 12.4), "$12.40");
		assert.equal(costFigure(en, 99.994), "$99.99");
		assert.equal(costFigure(en, 99.995), "$100");
		assert.equal(costFigure(en, 100.4), "$100");
		assert.equal(costFigure(en, 999.5), "$1,000");
		assert.equal(costFigure(en, 1_000), "$1K");
		assert.equal(costFigure(en, 1_234), "$1.2K");
	});

	it("keep the detailed cost in the popover and accessible name", () => {
		assert.equal(en("money", 1_234), "$1,234.00");
		assert.equal(en("money", 12.4), "$12.40");
		assert.equal(en("money", 0.031), "$0.031");
		assert.equal(en("money", 0), "$0.00");
		assert.equal(en("costFigureName", 0.00041), "Cost of this conversation: $0.00041");
	});

	it("show the figures' numbers in the reader's locale", () => {
		const de = messages.in(language("de"));
		assert.equal(`${de("tokenCount", 9_300)}${de("contextSize", 128_000)}`, "9300/128.000");
		assert.equal(de("cacheFigure", 0.994), "CH 99\u00a0%");
		assert.equal(costFigure(de, 12.4), "12,40\u00a0$");
	});
});
