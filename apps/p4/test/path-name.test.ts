// An id in a text holding no `/` (`src/api/v1/path-name.ts`): `pathName` writes its `/` as `:`, `idOfPath` reads it
// back against its brand's schema, and refuses a text the schema refuses.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { idOfPath, pathName, ThingId, ViewId } from "@earendil-works/p4/v1";

describe("an id in a path segment", () => {
	it("writes an id's `/` as `:` and reads it back, `.` and `@` kept", () => {
		const view = "@acme/p4.polls.results";
		assert.equal(pathName(view), "@acme:p4.polls.results");
		assert.equal(idOfPath(pathName(view), ViewId), view);
		assert.equal(idOfPath("plain.view", ViewId), "plain.view");
	});

	it("reads a segment its brand's schema refuses as no id", () => {
		assert.equal(idOfPath("Bad:view", ViewId), undefined);
		assert.equal(idOfPath("a~b", ViewId), undefined);
		// A brand without a pattern takes any text: the segment's id as written.
		assert.equal(idOfPath("x:y", ThingId), "x/y");
	});
});
