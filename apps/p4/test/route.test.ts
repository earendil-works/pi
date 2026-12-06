// The page's address (`src/api/v1/route.ts`): `routeOf` reads home with its app and its piece after `-`, `/me`, a
// target at its full path of workspace ids in a face (Settings, an app, a view, nothing named) with its piece after
// `-` (a Settings face carrying a choice marked stray), and nothing else (both `?app=` and `?view=` anywhere, a
// person's or group's Settings face, a reserved segment out of place, a home piece without `-`);
// `targetPath` and `homePath` write them back, so every address round-trips (a view's or an app's id as it is in the
// query, `@` and `:` as they are in a segment); a malformed escape is no address; the reserved segments are the base's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { homePath, RESERVED_SEGMENTS, type Route, routeOf, targetPath, VIEW_ID } from "../src/api/v1/route.ts";

/** `route`'s address, as the formatters write it. */
function pathOf(route: Route): string {
	switch (route.kind) {
		case "home":
			return homePath(route.piece, route.app);
		case "me":
			return "/me";
		case "target":
			return targetPath(route.path, route.target, route.face, route.piece);
		case "unknown":
			return "";
	}
}

describe("routeOf", () => {
	it("reads home with the app `?app=` names and its piece after `-`", () => {
		assert.deepEqual(routeOf("/"), { kind: "home", app: undefined, piece: [] });
		assert.deepEqual(routeOf("/?app=@earendil-works/p4-admin.app"), {
			kind: "home",
			app: "@earendil-works/p4-admin.app",
			piece: [],
		});
		assert.deepEqual(routeOf("/-/w.coding~v.notes.notes/n1?app=@earendil-works/p4-admin.app"), {
			kind: "home",
			app: "@earendil-works/p4-admin.app",
			piece: ["w.coding~v.notes.notes", "n1"],
		});
	});

	it("reads a home piece without `-`, /me with more and a bare /w as no address", () => {
		assert.deepEqual(routeOf("/x"), { kind: "unknown" });
		assert.deepEqual(routeOf("/me"), { kind: "me" });
		assert.deepEqual(routeOf("/me/x"), { kind: "unknown" });
		assert.deepEqual(routeOf("/w"), { kind: "unknown" });
	});

	it("reads a target at its full path, the last id its workspace, with its choice and its piece after `-`", () => {
		assert.deepEqual(routeOf("/w/pi/coding/p3/deploy-fix/-/checklist?app=@earendil-works/p4-coding.app"), {
			kind: "target",
			path: ["pi", "coding", "p3", "deploy-fix"],
			target: { kind: "workspace", workspace: "deploy-fix" },
			face: { kind: "app", app: "@earendil-works/p4-coding.app" },
			piece: ["checklist"],
			stray: false,
		});
		assert.deepEqual(routeOf("/w/pi/t/openai?view=logins.login"), {
			kind: "target",
			path: ["pi"],
			target: { kind: "thing", workspace: "pi", thing: "openai" },
			face: { kind: "view", view: "logins.login" },
			piece: [],
			stray: false,
		});
		assert.deepEqual((routeOf("/w/pi/f") as Extract<Route, { kind: "target" }>).face, { kind: "none" });
		assert.equal((routeOf("/w/pi/f/p/leo") as Extract<Route, { kind: "target" }>).target.kind, "person");
		assert.equal((routeOf("/w/pi/f/g/kids") as Extract<Route, { kind: "target" }>).target.kind, "group");
	});

	it("reads the Settings face, a stray choice and piece left for the page to replace away", () => {
		assert.deepEqual(routeOf("/w/pi/f/settings"), {
			kind: "target",
			path: ["pi", "f"],
			target: { kind: "workspace", workspace: "f" },
			face: { kind: "settings" },
			piece: [],
			stray: false,
		});
		const stray = routeOf("/w/pi/f/t/n/settings/-/x?app=a") as Extract<Route, { kind: "target" }>;
		assert.deepEqual([stray.face, stray.piece, stray.stray], [{ kind: "settings" }, ["x"], true]);
		// Only `?app=` and `?view=` are a choice: another query is no stray choice (Opus, round 1, N1).
		assert.equal((routeOf("/w/pi/f/settings?utm=x") as Extract<Route, { kind: "target" }>).stray, false);
		assert.equal((routeOf("/w/pi/f?view=v") as Extract<Route, { kind: "target" }>).stray, false);
	});

	// Astra, round 1, should 6: home and /me read both as well.
	it("reads both `?app=` and `?view=` anywhere, and a reserved segment out of place, as no address", () => {
		for (const at of ["/w/pi/f", "/", "/-/x", "/me"]) {
			assert.deepEqual(routeOf(`${at}?app=a&view=b`), { kind: "unknown" }, at);
		}
		assert.deepEqual(routeOf("/w/t/x"), { kind: "unknown" });
		assert.deepEqual(routeOf("/w/pi/t"), { kind: "unknown" });
		assert.deepEqual(routeOf("/w/pi/t/settings"), { kind: "unknown" });
		assert.deepEqual(routeOf("/w/pi/t/n/x"), { kind: "unknown" });
		assert.deepEqual(routeOf("/w/pi/settings/x"), { kind: "unknown" });
	});

	// Astra, round 1, must 4: a person or a group has no Settings face.
	it("reads a person's or a group's Settings face as no address", () => {
		assert.deepEqual(routeOf("/w/pi/f/p/leo/settings"), { kind: "unknown" });
		assert.deepEqual(routeOf("/w/pi/f/g/kids/settings"), { kind: "unknown" });
	});

	// Astra should 1, round 1: the formatter writes an id as it is, so the parser takes only an id's characters.
	it("reads an `?app=` or `?view=` of other characters as none named, and writes the address back as it read it", () => {
		assert.deepEqual(
			routeOf("/?app=flowers%26view%3Dgarden"),
			{ kind: "home", app: undefined, piece: [] },
			"a malformed app names nothing",
		);
		for (const at of ["/?app=flowers%26view%3Dgarden", "/w/pi/f?view=Bad%20view", "/w/pi/f?app=a~b"]) {
			const route = routeOf(at);
			assert.notEqual(route.kind, "unknown", at);
			assert.deepEqual(routeOf(pathOf(route)), route, at);
		}
	});

	// Astra's recheck, round 1: both choices, and Settings' stray choice, are decided by the query as written.
	it("reads both `?app=` and `?view=` as no address, and a choice on Settings as stray, also with a malformed id", () => {
		for (const prefix of ["/", "/me", "/w/pi"])
			assert.deepEqual(routeOf(`${prefix}?app=flowers&view=`), { kind: "unknown" }, "both choices are no address");
		const parsed = routeOf("/w/pi/settings?view=");
		assert.equal(parsed.kind === "target" && parsed.stray, true, "a malformed choice on Settings is stray");
	});

	it("reads a malformed escape as no address", () => {
		assert.deepEqual(routeOf("/w/%E0%A4%A"), { kind: "unknown" });
	});

	it("round-trips every address the formatters write, ids with any characters", () => {
		for (const path of [
			"/",
			"/?app=@earendil-works/p4-admin.app",
			"/-/w.coding~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app",
			"/me",
			"/w/pi?app=@earendil-works/p4-admin.app",
			"/w/pi/coding/p3/deploy-fix?app=@earendil-works/p4-coding.app",
			"/w/pi/coding/p3/deploy-fix/-/checklist/item-4?app=@earendil-works/p4-coding.app",
			"/w/pi/f/settings",
			"/w/pi/f/t/n?view=@earendil-works/p4-notes.notes",
			"/w/pi/f/t/n/settings",
			"/w/pi/f/p/leo?view=test.person",
			"/w/pi/a%2Fb/x%20y?view=test.app",
		]) {
			assert.equal(pathOf(routeOf(path)), path, path);
		}
	});
});

describe("the base's segments", () => {
	it("reserves t, p, g, settings and -, and takes view and app ids of Chord's name characters", () => {
		assert.deepEqual([...RESERVED_SEGMENTS].sort(), ["-", "g", "p", "settings", "t"]);
		assert.ok(VIEW_ID.test("@earendil-works/p4-coding.app") && VIEW_ID.test("@acme/p4.polls.results"));
		assert.ok(!VIEW_ID.test("Coding") && !VIEW_ID.test("a~b") && !VIEW_ID.test("a:b") && !VIEW_ID.test(""));
		assert.ok(VIEW_ID.test(`@${"a".repeat(255)}`) && !VIEW_ID.test(`@${"a".repeat(256)}`));
	});
});
