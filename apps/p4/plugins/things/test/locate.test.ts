// `Locate`'s answer (`locate.ts`): tagged by `placement`, a thing's placement carries its management row, `people` a
// party row, `workspace` the workspace's own child row; a row of another form for a placement is refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LocateAnswer } from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";

const child = { workspace: "w", kind: "things.plain", name: "W", sort: "w", archived: { kind: "no" } };
const managed = {
	thing: "t",
	kind: "notes.notes",
	implements: "",
	name: "T",
	sort: "t",
	view: null,
	from: { kind: "here" },
	hidden: false,
	available: true,
	letIn: true,
	fixed: false,
	onlyHere: true,
};
const party = {
	party: { kind: "person", person: "leo" },
	key: "person/leo",
	label: "Leo",
	unnamed: false,
	sort: "leo",
	from: { kind: "here" },
	hidden: false,
};

describe("Locate's answer", () => {
	it("is tagged by placement, each with its row", () => {
		for (const answer of [
			{ kind: "denied" },
			{ kind: "ready", placement: "here", path: [child], row: managed },
			{ kind: "ready", placement: "people", path: [child], row: party },
			{ kind: "ready", placement: "workspace", path: [child], row: child },
		])
			assert.equal(checkValue(LocateAnswer, answer), undefined, JSON.stringify(answer));
		assert.notEqual(
			checkValue(LocateAnswer, { kind: "ready", placement: "people", path: [], row: managed }),
			undefined,
		);
		assert.notEqual(checkValue(LocateAnswer, { kind: "ready", placement: "here", path: [], row: party }), undefined);
	});
});
