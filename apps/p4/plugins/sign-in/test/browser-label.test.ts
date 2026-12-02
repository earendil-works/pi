// A sign-in's browser label (`browser-label.ts`): the browser and its system from a `User-Agent`, joined by "·",
// either alone when only it is named, empty (the page names it in the reader's language) for none or no header.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { browserLabel } from "../browser-label.ts";

describe("a sign-in's browser label", () => {
	it("names the browser and its system from the User-Agent", () => {
		const cases: readonly (readonly [string, string])[] = [
			[
				"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
				"Chrome · Android",
			],
			[
				"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
				"Safari · iPhone",
			],
			[
				"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1",
				"Chrome · iPhone",
			],
			["Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:132.0) Gecko/20100101 Firefox/132.0", "Firefox · Mac"],
			[
				"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
				"Edge · Windows",
			],
			[
				"Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
				"Chrome · ChromeOS",
			],
			[
				"Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
				"Samsung Internet · Android",
			],
			["Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0", "Firefox · Linux"],
			["curl/8.5.0", ""],
		];
		for (const [userAgent, label] of cases) assert.equal(browserLabel(userAgent), label, userAgent);
	});

	// Opus and Astra, ERNDL-1271 polish round 1: English stored in a row reads English forever.
	it("is the one it can name alone, and empty for neither or without a header: no English stored", () => {
		assert.equal(browserLabel("SomeBot (Windows)"), "Windows");
		for (const userAgent of [null, "", "curl/8.5", "OddClient [locale=fr]"])
			assert.equal(browserLabel(userAgent), "");
	});
});
