// The page's address (`src/api/v1/route.ts`): `routeOf` reads home with its app and its piece after `-`, `/me`, a
// target at its full path of workspace ids in a face (Settings, an app, a view, nothing named) with its piece after
// `-` (a Settings face carrying a choice marked stray), and nothing else (both `?app=` and `?view=` anywhere, a
// person's or group's Settings face, a reserved segment out of place, a home piece without `-`);
// `targetPath` and `homePath` write them back, so every address round-trips; a malformed escape is no address; the
// reserved segments are the base's.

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
		assert.deepEqual(routeOf("/?app=things.admin"), { kind: "home", app: "things.admin", piece: [] });
		assert.deepEqual(routeOf("/-/w.coding~v.notes.notes/n1?app=things.admin"), {
			kind: "home",
			app: "things.admin",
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
		assert.deepEqual(routeOf("/w/pi/coding/p3/deploy-fix/-/checklist?app=coding.app"), {
			kind: "target",
			path: ["pi", "coding", "p3", "deploy-fix"],
			target: { kind: "workspace", workspace: "deploy-fix" },
			face: { kind: "app", app: "coding.app" },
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

	it("reads a malformed escape as no address", () => {
		assert.deepEqual(routeOf("/w/%E0%A4%A"), { kind: "unknown" });
	});

	it("round-trips every address the formatters write, ids with any characters", () => {
		for (const path of [
			"/",
			"/?app=things.admin",
			"/-/w.coding~v.notes.notes?app=things.admin",
			"/me",
			"/w/pi?app=things.admin",
			"/w/pi/coding/p3/deploy-fix?app=coding.app",
			"/w/pi/coding/p3/deploy-fix/-/checklist/item-4?app=coding.app",
			"/w/pi/f/settings",
			"/w/pi/f/t/n?view=notes.notes",
			"/w/pi/f/t/n/settings",
			"/w/pi/f/p/leo?view=test.person",
			"/w/pi/a%2Fb/x%20y?view=test.app",
		]) {
			assert.equal(pathOf(routeOf(path)), path, path);
		}
	});
});

describe("the base's segments", () => {
	it("reserves t, p, g, settings and -, and takes view and app ids of slug characters", () => {
		assert.deepEqual([...RESERVED_SEGMENTS].sort(), ["-", "g", "p", "settings", "t"]);
		assert.ok(VIEW_ID.test("coding.app") && VIEW_ID.test("transcript.session"));
		assert.ok(!VIEW_ID.test("Coding") && !VIEW_ID.test("a/b") && !VIEW_ID.test(""));
	});
});
