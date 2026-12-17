// The coding app's piece (`app-route.ts`): none is its main area (every segment the hosted view's piece), `~settings`
// the focus's Settings face (Global can also name a tab and its detail), `~side/<part>` a session's
// area's focused side entry with the entry's own piece after it, `~thing/<thing>` its focused thing with that view's
// piece after it (`~side` or `~thing` without a name is malformed), `~c/<conversation>` the area of a subagent's
// conversation, its transcript alone or its own area's focused view after it (a key that isn't a conversation's, or
// anything but a view after it, malformed), and each value formats back to the segments it parses from.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import { addressedMessage, codingRoute, MAIN, SETTINGS } from "../app-route.ts";
import { CodingApp } from "../plugin.ts";

describe("the coding app's route", () => {
	it("round trips a message's exact conversation and committed entry", () => {
		const piece = ["~c", "7", "~entry", "132"];
		const value = { kind: "message", conversation: ids.conversation("7"), entry: ids.entry(132) } as const;
		assert.deepEqual(codingRoute.parse(piece), { value, inner: [] });
		assert.deepEqual(codingRoute.format(value), piece);
		for (const entry of ["", "0", "-1", "01", "2e3", "1.5", "9007199254740992"]) {
			assert.equal(codingRoute.parse(["~c", "7", "~entry", entry]), undefined, entry);
		}
		assert.equal(codingRoute.parse(["~c", "7", "~entry"]), undefined);
		assert.equal(codingRoute.parse(["~c", "7", "~entry", "132", "extra"]), undefined);
		assert.equal(codingRoute.parse(["~entry", "132"]), undefined);
	});

	it("only reveals the message at the resolved address while the host may still draw the previous route", () => {
		const session = ids.session("a");
		const conversation = ids.conversation("7");
		const entry = ids.entry(132);
		const drawn = { kind: "message", conversation, entry } as const;
		const target = { kind: "workspace", workspace: session } as const;
		const face = { kind: "app", app: CodingApp } as const;
		const piece = codingRoute.format(drawn);
		const address = {
			kind: "target",
			path: [ids.workspace("pi"), session],
			target,
			face,
			piece,
			stray: false,
		} as const;
		assert.equal(addressedMessage(session, drawn, address), entry);
		assert.equal(addressedMessage(session, drawn, { kind: "at", target, face, piece, from: undefined }), undefined);
		assert.equal(addressedMessage(session, drawn, { ...address, piece: ["~c", "7", "~entry", "133"] }), undefined);
		assert.equal(addressedMessage(ids.session("other"), drawn, address), undefined);
	});

	it("parses the main area, its hosted view's piece and the Settings face; formats them back", () => {
		assert.deepEqual(codingRoute.parse([]), { value: MAIN, inner: [] });
		assert.deepEqual(codingRoute.parse(["checklist", "x"]), { value: MAIN, inner: ["checklist", "x"] });
		assert.deepEqual(codingRoute.parse(["~settings"]), { value: SETTINGS, inner: [] });
		assert.deepEqual(codingRoute.format(MAIN), []);
		assert.deepEqual(codingRoute.format(SETTINGS), ["~settings"]);
	});

	it("round trips Global Settings tabs and their details", () => {
		for (const segments of [
			["~settings", "shelf"],
			["~settings", "this-pi", "plugins", "policy"],
			["~settings", "settings", "mcp", "server", "the-server", "tools"],
			["~settings", "settings", "defaults"],
			["~settings", "this-pi", "vault"],
			["~settings", "settings", "things"],
			["~settings", "settings", "things", "thing", "notes"],
			["~settings", "settings", "things", "new", "kind", "pi.markdown-documents.document"],
		]) {
			const read = codingRoute.parse(segments);
			assert.ok(read !== undefined);
			assert.equal(read.value.kind, "settings");
			assert.deepEqual(codingRoute.format(read.value), segments);
		}
	});

	it("opens old All things links in the Global Settings tab", () => {
		const old = codingRoute.parse(["~settings", "this-pi", "manage", "things", "thing", "notes"]);
		const current = ["~settings", "settings", "things", "thing", "notes"];
		assert.ok(old !== undefined);
		assert.deepEqual(old, codingRoute.parse(current));
		assert.deepEqual(codingRoute.format(old.value), current);
	});

	it("refuses unknown or malformed Global Settings details", () => {
		for (const segments of [
			["~settings", "pi.tools.tools"],
			["~settings", ""],
			["~settings", "shelf", "thing"],
			["~settings", "this-pi", "defaults"],
			["~settings", "this-pi", "manage", "things", "thing"],
			["~settings", "settings", "model"],
		])
			assert.equal(codingRoute.parse(segments), undefined, segments.join("/"));
	});

	it("parses a side entry with its own piece after it; `~side` alone is malformed; formats it back", () => {
		assert.deepEqual(codingRoute.parse(["~side", "pi.files.pane", "m1", "src", "app.ts"]), {
			value: { kind: "side", part: "pi.files.pane", conversation: null },
			inner: ["m1", "src", "app.ts"],
		});
		assert.deepEqual(codingRoute.parse(["~side", "pi.files.pane"]), {
			value: { kind: "side", part: "pi.files.pane", conversation: null },
			inner: [],
		});
		assert.equal(codingRoute.parse(["~side"]), undefined);
		assert.deepEqual(codingRoute.format({ kind: "side", part: "pi.files.pane", conversation: null }), [
			"~side",
			"pi.files.pane",
		]);
	});

	it("parses a thing with its view's piece after it; `~thing` alone is malformed; formats it back", () => {
		assert.deepEqual(codingRoute.parse(["~thing", "t1", "notes", "2"]), {
			value: { kind: "thing", thing: "t1", conversation: null },
			inner: ["notes", "2"],
		});
		assert.equal(codingRoute.parse(["~thing"]), undefined);
		assert.equal(codingRoute.parse(["~thing", ""]), undefined);
		assert.deepEqual(codingRoute.format({ kind: "thing", thing: ids.thing("t1"), conversation: null }), [
			"~thing",
			"t1",
		]);
	});

	it("parses a subagent's area: its transcript, or its focused view with that view's piece; formats it back (ERNDL-1631)", () => {
		const seven = ids.conversation("7");
		assert.deepEqual(codingRoute.parse(["~c", "7"]), {
			value: { kind: "conversation", conversation: "7" },
			inner: [],
		});
		assert.deepEqual(codingRoute.parse(["~c", "7", "~side", "pi.files.pane", "m1", "src"]), {
			value: { kind: "side", part: "pi.files.pane", conversation: "7" },
			inner: ["m1", "src"],
		});
		assert.deepEqual(codingRoute.parse(["~c", "7", "~thing", "t1", "notes"]), {
			value: { kind: "thing", thing: "t1", conversation: "7" },
			inner: ["notes"],
		});
		for (const segments of [
			["~c"],
			["~c", "07"],
			["~c", "x"],
			["~c", "7", "more"],
			["~c", "7", "~side"],
			["~c", "7", "~settings"],
			["~c", "7", "~c", "8"],
		])
			assert.equal(codingRoute.parse(segments), undefined, segments.join("/"));
		assert.deepEqual(codingRoute.format({ kind: "conversation", conversation: seven }), ["~c", "7"]);
		assert.deepEqual(codingRoute.format({ kind: "side", part: "pi.files.pane", conversation: seven }), [
			"~c",
			"7",
			"~side",
			"pi.files.pane",
		]);
		assert.deepEqual(codingRoute.format({ kind: "thing", thing: ids.thing("t1"), conversation: seven }), [
			"~c",
			"7",
			"~thing",
			"t1",
		]);
	});
});
