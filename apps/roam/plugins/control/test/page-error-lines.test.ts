// The lines the agents' tools show of the errors pages hit (`page-error-lines.ts`): an error's head line (its plugin or
// the page, its component, kind, message's first line, place, hits, pages and who sent it) and its stack indented,
// "No page errors." for none, the dropped counted; an apply's line of the plugins it touched with page errors, naming
// the errors tool, and none without.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { AgentPageError } from "../agent-contract.ts";
import { appliedPageErrorsLine, pageErrorLines } from "../page-error-lines.ts";

/** A render error of `acme.x`'s `TitleBarView`, three hits in one page of Ann's, an owner. */
const ERROR: AgentPageError = {
	plugin: "acme.x",
	kind: "render",
	message: "TypeError: Cannot read properties of undefined (reading 'toFixed')\nmore",
	where: "web.tsx:41:22",
	component: "TitleBarView",
	stack: ["at TitleBarView (x/web.tsx:41:22)", "at h (/_chord/web/base.1.js:1:2)"],
	count: 3,
	pages: 1,
	first: ids.epochMs(Date.UTC(2026, 11, 18, 12, 4, 0)),
	last: ids.epochMs(Date.UTC(2026, 11, 18, 12, 4, 11)),
	by: { kind: "person", person: ids.person("ann") },
	name: "Ann",
	owner: true,
};

describe("the errors tool's lines", () => {
	it("give each error a head line and its stack, the dropped counted; none says so", () => {
		assert.deepEqual(pageErrorLines({ errors: [ERROR], dropped: 2 }), [
			"acme.x: TitleBarView threw (render) TypeError: Cannot read properties of undefined (reading 'toFixed') at " +
				"web.tsx:41:22, ×3 in 1 page (Ann, owner), last 12:04:11Z",
			"    at TitleBarView (x/web.tsx:41:22)",
			"    at h (/_chord/web/base.1.js:1:2)",
			"2 more dropped by the pages' and the server's bounds",
		]);
		assert.deepEqual(pageErrorLines({ errors: [], dropped: 0 }), ["No page errors."]);
		const own = { ...ERROR, plugin: null, component: null, where: null, pages: 2, name: "Leo", owner: false };
		assert.equal(
			pageErrorLines({ errors: [own], dropped: 0 })[0],
			"the page: (render) TypeError: Cannot read properties of undefined (reading 'toFixed'), ×3 in 2 pages (Leo), " +
				"last 12:04:11Z",
		);
	});
});

describe("an apply's line", () => {
	it("names the plugins it touched with page errors and the errors tool; none without", () => {
		assert.equal(
			appliedPageErrorsLine([{ plugin: "acme.x (x)", errors: 3 }]),
			"page errors: acme.x (x) 3 (pi__control__plugins__errors)",
		);
		assert.equal(appliedPageErrorsLine([]), undefined);
	});
});
