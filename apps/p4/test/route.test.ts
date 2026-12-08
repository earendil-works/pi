// The page's address (`src/api/v1/route.ts`): `routeOf` reads home with its app (`?app=`, or `?pick=` for one picked
// from the switcher) and its piece after `-`, `/me`, a target at its full path of workspace ids in a face (Settings, an
// app, a picked app, a view, nothing named) with its piece after `-` (a Settings face carrying a choice marked stray),
// and nothing else (two of `?app=`, `?pick=` and `?view=` anywhere, a person's or group's Settings face, a reserved
// segment out of place, a home piece without `-`);
// `targetPath` and `homePath` write them back, so every address round-trips (a view's or an app's id as it is in the
// query, `:` as it is in a segment); a malformed escape is no address; the reserved segments are the base's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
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
	it("reads home with the app `?app=` or `?pick=` names and its piece after `-`", () => {
		assert.deepEqual(routeOf("/"), { kind: "home", app: undefined, piece: [] });
		assert.deepEqual(routeOf("/?app=acme.board.app"), {
			kind: "home",
			app: { kind: "app", app: "acme.board.app" },
			piece: [],
		});
		assert.deepEqual(routeOf("/-/w.coding~v.notes.notes/n1?app=acme.board.app"), {
			kind: "home",
			app: { kind: "app", app: "acme.board.app" },
			piece: ["w.coding~v.notes.notes", "n1"],
		});
		assert.deepEqual(routeOf("/-/x?pick=p4.coding.app"), {
			kind: "home",
			app: { kind: "pick", app: "p4.coding.app" },
			piece: ["x"],
		});
	});

	it("reads a home piece without `-`, /me with more and a bare /w as no address", () => {
		assert.deepEqual(routeOf("/x"), { kind: "unknown" });
		assert.deepEqual(routeOf("/me"), { kind: "me" });
		assert.deepEqual(routeOf("/me/x"), { kind: "unknown" });
		assert.deepEqual(routeOf("/w"), { kind: "unknown" });
	});

	it("reads a target at its full path, the last id its workspace, with its choice and its piece after `-`", () => {
		assert.deepEqual(routeOf("/w/pi/coding/p3/deploy-fix/-/checklist?app=p4.coding.app"), {
			kind: "target",
			path: ["pi", "coding", "p3", "deploy-fix"],
			target: { kind: "workspace", workspace: "deploy-fix" },
			face: { kind: "app", app: "p4.coding.app" },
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
		assert.deepEqual((routeOf("/w/pi/f?pick=p4.coding.app") as Extract<Route, { kind: "target" }>).face, {
			kind: "pick",
			app: "p4.coding.app",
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
		assert.equal((routeOf("/w/pi/f/settings?pick=a") as Extract<Route, { kind: "target" }>).stray, true);
		// Only `?app=`, `?pick=` and `?view=` are a choice: another query is no stray choice (Opus, round 1, N1).
		assert.equal((routeOf("/w/pi/f/settings?utm=x") as Extract<Route, { kind: "target" }>).stray, false);
		assert.equal((routeOf("/w/pi/f?view=v") as Extract<Route, { kind: "target" }>).stray, false);
	});

	// Astra, round 1, should 6: home and /me read both as well.
	it("reads two of `?app=`, `?pick=` and `?view=` anywhere, and a reserved segment out of place, as no address", () => {
		for (const at of ["/w/pi/f", "/", "/-/x", "/me"]) {
			for (const query of ["app=a&view=b", "pick=a&view=b", "app=a&pick=b", "app=a&pick=a"])
				assert.deepEqual(routeOf(`${at}?${query}`), { kind: "unknown" }, `${at}?${query}`);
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
		for (const at of ["/?app=flowers%26view%3Dgarden", "/w/pi/f?view=Bad%20view", "/w/pi/f?app=a~b", "/?pick=a~b"]) {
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
			"/?app=acme.board.app",
			"/-/w.coding~v.p4.notes.notes?app=acme.board.app",
			"/me",
			"/w/pi?app=acme.board.app",
			"/w/pi/coding/p3/deploy-fix?app=p4.coding.app",
			"/w/pi/coding/p3/deploy-fix/-/checklist/item-4?app=p4.coding.app",
			"/?pick=p4.coding.app",
			"/-/w.coding?pick=acme.board.app",
			"/w/pi/blog/s/-/checklist?pick=p4.coding.app",
			"/w/pi/f/settings",
			"/w/pi/f/t/n?view=p4.notes.notes",
			"/w/pi/f/t/n/settings",
			"/w/pi/f/p/leo?view=test.person",
			"/w/pi/a%2Fb/x%20y?view=test.app",
			"/w/pi/f/-/a:b/c%40d",
		]) {
			assert.equal(pathOf(routeOf(path)), path, path);
		}
	});

	it("writes a segment's `:` as it is and encodes everything else, `@` too (no name or id holds one)", () => {
		const pi = ids.workspace("pi");
		const piece = targetPath([pi], { kind: "workspace", workspace: pi }, undefined, ["a:b", "c@d"]);
		assert.equal(piece, "/w/pi/-/a:b/c%40d", "a segment's @ is encoded");
	});
});

describe("the base's segments", () => {
	it("reserves t, p, g, settings and -, and takes view and app ids of a plugin name's characters", () => {
		assert.deepEqual([...RESERVED_SEGMENTS].sort(), ["-", "g", "p", "settings", "t"]);
		assert.ok(VIEW_ID.test("p4.coding.app") && VIEW_ID.test("acme.polls.results"));
		assert.ok(!VIEW_ID.test("Coding") && !VIEW_ID.test("a~b") && !VIEW_ID.test("a:b") && !VIEW_ID.test(""));
		assert.ok(!VIEW_ID.test("@acme/polls.results") && !VIEW_ID.test("a/b"), "a view id holds no `@` or `/`");
		assert.ok(VIEW_ID.test("a".repeat(256)) && !VIEW_ID.test("a".repeat(257)));
		assert.ok(!["a_b.c", "a.b--c", "a.-b", "a.b-", "a..b"].some((id) => VIEW_ID.test(id)), "a view id is kebab case");
		assert.ok(
			!["2d.polls.x", "acme.9.x", "acme.polls.2x"].some((id) => VIEW_ID.test(id)),
			"each part starts with a letter",
		);
		assert.ok(VIEW_ID.test("acme.polls-2x.x2"));
	});
});
