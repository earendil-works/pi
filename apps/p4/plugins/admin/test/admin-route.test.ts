// Super Admin's piece of the address (admin-route.ts): every tab key with its face round-trips, a key without a face is
// the tab to resolve, a phone level is `w.<ws>~tree`, and anything else is malformed (the host falls back to no tab).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import { adminRoute, paneOf, type TabKey, tabOf } from "../admin-route.ts";

/** `segments` parsed then formatted again. */
function roundTrip(segments: readonly string[]): readonly string[] | undefined {
	const parsed = adminRoute.parse(segments);
	return parsed === undefined ? undefined : [...adminRoute.format(parsed.value), ...parsed.inner];
}

describe("adminRoute", () => {
	it("round-trips every tab key with its view or Settings face, the hosted piece after it", () => {
		for (const key of ["w.ws-1", "t.ws-1.th-2", "p.ws-1.pe-3", "g.ws-1.gr-4"]) {
			assert.deepEqual(
				roundTrip([`${key}~v.p4.transcript.session`, "pane-1", "x"]),
				[`${key}~v.p4.transcript.session`, "pane-1", "x"],
				"a tab key round-trips",
			);
		}
		for (const key of ["w.ws-1", "t.ws-1.th-2"])
			assert.deepEqual(roundTrip([`${key}~settings`]), [`${key}~settings`]);
		assert.deepEqual(roundTrip(["plugins"]), ["plugins"]);
	});

	it("writes the view id last as it is, read back after the first `~` against its schema: a view id holding `.`", () => {
		const view = ids.view("acme.polls.results");
		const piece = {
			kind: "tab",
			tab: { kind: "workspace", workspace: ids.workspace("ws-1") },
			face: { kind: "view", view },
		} as const;
		const [segment] = adminRoute.format(piece);
		assert.equal(segment, "w.ws-1~v.acme.polls.results");
		assert.deepEqual(adminRoute.parse([segment!]), { value: piece, inner: [] });
		// A view id the schema refuses is no face.
		assert.equal(adminRoute.parse(["w.ws-1~v.Acme:polls"]), undefined, "a view id its schema refuses is no face");
	});

	it("reads a key without a face as its tab with the face to resolve, and nothing as no tab", () => {
		assert.deepEqual(adminRoute.parse(["w.ws-1"]), {
			value: { kind: "tab", tab: { kind: "workspace", workspace: "ws-1" }, face: undefined },
			inner: [],
		});
		assert.deepEqual(adminRoute.parse([]), { value: undefined, inner: [] });
	});

	it("reads a phone tree level, and drops what follows it", () => {
		assert.deepEqual(adminRoute.parse(["w.ws-1~tree", "rest"]), {
			value: { kind: "level", workspace: "ws-1" },
			inner: [],
		});
		assert.deepEqual(adminRoute.format({ kind: "level", workspace: ids.workspace("ws-1") }), ["w.ws-1~tree"]);
	});

	it("refuses malformed pieces", () => {
		for (const segment of [
			"x.ws-1",
			"w.ws-1.extra",
			"t.ws-1",
			"w.ws.1~settings",
			"p.ws-1.pe-3~settings",
			"g.ws-1.gr-4~settings",
			"t.ws-1.th-2~tree",
			"w.ws-1~v.Bad",
			"w.ws-1~v.a~b",
			"w.ws-1~view",
			"plugins~settings",
			"w.ws/1",
			"w.",
		])
			assert.equal(adminRoute.parse([segment]), undefined, segment);
	});

	it("names each tab by the text its key is kept under, and reads it back", () => {
		const a = ids.workspace("a");
		const tabs: readonly TabKey[] = [
			{ kind: "plugins" },
			{ kind: "workspace", workspace: a },
			{ kind: "thing", workspace: a, thing: ids.thing("b") },
			{ kind: "person", workspace: a, person: ids.person("c") },
			{ kind: "group", workspace: a, group: ids.group("d") },
		];
		for (const tab of tabs) assert.deepEqual(tabOf(paneOf(tab)), tab);
	});
});
