// The base's page facet (`src/web/page-facet.ts`) on page stand-ins: `KeyRules` (`pi.key-rules`) at version 2 takes a
// contribution of version 1 (a commands plugin built before the device policy's layer), its rules with an empty
// device policy's layer, the Pi's and the person's as given.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { defineRegistry } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT as context, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type KeyChange, KeyRules, type KeyRulesValue } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect } from "react";

let page: PageStandIns | undefined;

afterEach(async () => {
	const errors = page?.errors ?? [];
	await page?.close(context);
	page = undefined;
	assert.deepEqual(errors, [], "the page reported nothing");
});

/** `KeyRules` as version 1 declared it: the Pi's and the person's changes. */
const KeyRulesV1 = defineRegistry<Omit<KeyRulesValue, "admin">, unknown>("pi.key-rules", { version: 1 });

/** The Pi's changes a version 1 contribution gives. */
const PI: ReadonlyMap<string, KeyChange> = new Map([["acme.tools.run", { add: ["mod+r"] }]]);

/** A plugin built against version 1, contributing its rules. */
const oldRules = defineFacet((host) => {
	contribute(host, "test.old-rules", (self) => {
		self.contribute(KeyRulesV1, self.writable({ pi: PI, person: new Map() }));
	});
});

/** The rules the page has, as a component reads them. */
const read: { rules: KeyRulesValue | undefined } = { rules: undefined };

/** Keeps the page's rules in `read`. */
function Rules() {
	const rules = useRegistry(KeyRules);
	useLayoutEffect(() => {
		read.rules = rules;
	});
	return null;
}

describe("the page's key rules", () => {
	it("take a version 1 contribution with an empty device policy's layer", async () => {
		read.rules = undefined;
		page = await pageStandIns({ facets: [{ name: "test.old-rules", facet: oldRules }] }, context);
		page.render(<Rules />);
		const rules = await waitFor(() => {
			assert.ok(read.rules !== undefined, "the rules contributed");
			return read.rules;
		});
		assert.equal(rules.admin?.size, 0, "a version 1 contribution has an empty device policy's layer");
		assert.ok(rules.pi === PI, "the Pi's changes as given");
		assert.equal(rules.person.size, 0);
	});
});
