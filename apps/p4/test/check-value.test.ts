// `checkValue` (`src/api/v1/check-value.ts`, in `/v1` and again in `/v1/server`): a value checked against a schema at
// a plugin's own trust boundary answers `undefined` when it has the schema's shape, else its first error with the JSON
// Pointer path (`/` for the root); a schema's compiled validator is kept while the schema lives and goes with it
// (testing.md rule 8). On the page, a web facet's `checkValue` of `/v1` (the packages probe,
// `test/plugins/packages-probe/`) passes a good value and refuses a bad one with its path: once, at the desktop's width
// in light, as it draws nothing of its own; skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { arr, checkValue, BACKGROUND_CONTEXT as context, int, obj, opt, str } from "@earendil-works/p4/v1";
import { checkValue as serverCheckValue } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, openPage } from "@earendil-works/p4/v1/testing";
import { collected } from "./until.ts";

const Note = obj({ text: str({ max: 5 }), tags: opt(arr(obj({ name: str(), weight: int() }))) });

describe("checkValue", () => {
	it("answers nothing for a value of the schema's shape", () => {
		assert.equal(checkValue(Note, { text: "milk" }), undefined);
		assert.equal(checkValue(Note, { text: "milk", tags: [{ name: "food", weight: 1 }] }), undefined);
	});

	it("answers the first error with its path: a nested miss its pointer, a miss at the root `/`", () => {
		assert.match(
			checkValue(Note, { text: "milk", tags: [{ name: "food", weight: "heavy" }] })!,
			/^\/tags\/0\/weight: /,
		);
		assert.match(checkValue(Note, { text: "too long" })!, /^\/text: /);
		assert.match(checkValue(Note, 42)!, /^\/: /);
	});

	it("keeps a schema's validator no longer than the schema", async () => {
		const schema = (() => {
			const dropped = obj({ n: int() });
			assert.equal(checkValue(dropped, { n: 1 }), undefined);
			return new WeakRef(dropped);
		})();
		assert.ok(await collected([schema]));
	});

	it("is one function in `/v1` and `/v1/server`", () => {
		assert.equal(serverCheckValue, checkValue, "/v1/server re-exports /v1's checkValue");
	});
});

describe("checkValue on the page", { skip: BROWSER_SKIP }, () => {
	it("passes a good value and refuses a bad one with its path, in a web facet", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/packages-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await page.open("/w/pi");
			await page.browser.wait(`document.querySelector("[data-packages-probe]") !== null`);
			const mark = (name: string) =>
				page.browser.evaluate<string>(`document.querySelector("[data-${name}]").getAttribute("data-${name}")`);
			assert.equal(await mark("check-good"), "true");
			assert.match(await mark("check-bad"), /^\/n: /);
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
