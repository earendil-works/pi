// The page's address (`src/api/v1/route.ts`): `routeOf` reads home with its view and piece, `/me`, a target in a face
// with the view's piece, and nothing else; `targetPath` and `homePath` write them back, so every address round-trips; a
// malformed escape is no address; the reserved first segments are the base's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { homePath, RESERVED_SEGMENTS, type Route, routeOf, targetPath, VIEW_ID } from "../src/api/v1/route.ts";

/** `route`'s address, as the formatters write it. */
function pathOf(route: Route): string {
	switch (route.kind) {
		case "home":
			return homePath(route.piece, route.view);
		case "me":
			return "/me";
		case "target":
			return targetPath(route.target, route.face, route.piece);
		case "unknown":
			return "";
	}
}

describe("routeOf", () => {
	it("reads home with the home view `?view=` names and its piece", () => {
		assert.deepEqual(routeOf("/"), { kind: "home", view: undefined, piece: [] });
		assert.deepEqual(routeOf("/?view=things.admin"), { kind: "home", view: "things.admin", piece: [] });
		assert.deepEqual(routeOf("/w.coding~v.coding.app/deploy-fix/checklist?view=things.admin"), {
			kind: "home",
			view: "things.admin",
			piece: ["w.coding~v.coding.app", "deploy-fix", "checklist"],
		});
	});

	it("reads /me alone, and /me with more as no address", () => {
		assert.deepEqual(routeOf("/me"), { kind: "me" });
		assert.deepEqual(routeOf("/me/x"), { kind: "unknown" });
		assert.deepEqual(routeOf("/w"), { kind: "unknown" });
	});

	it("reads a workspace, thing, person and group target with its view and piece", () => {
		assert.deepEqual(routeOf("/w/coding/deploy-fix/checklist?view=coding.app"), {
			kind: "target",
			target: { kind: "workspace", workspace: "coding" },
			face: { kind: "view", view: "coding.app" },
			piece: ["deploy-fix", "checklist"],
		});
		assert.deepEqual(routeOf("/w/pi/t/openai"), {
			kind: "target",
			target: { kind: "thing", workspace: "pi", thing: "openai" },
			face: { kind: "view", view: undefined },
			piece: [],
		});
		assert.equal((routeOf("/w/f/p/leo") as Extract<Route, { kind: "target" }>).target.kind, "person");
		assert.equal((routeOf("/w/f/g/kids") as Extract<Route, { kind: "target" }>).target.kind, "group");
	});

	it("reads the Settings face, its stray piece kept for the page to replace away", () => {
		assert.deepEqual(routeOf("/w/f/settings"), {
			kind: "target",
			target: { kind: "workspace", workspace: "f" },
			face: { kind: "settings" },
			piece: [],
		});
		assert.deepEqual((routeOf("/w/f/t/n/settings/x") as Extract<Route, { kind: "target" }>).piece, ["x"]);
	});

	it("reads a malformed escape as no address", () => {
		assert.deepEqual(routeOf("/w/%E0%A4%A"), { kind: "unknown" });
	});

	it("round-trips every address the formatters write, ids with any characters", () => {
		for (const path of [
			"/",
			"/?view=things.admin",
			"/me",
			"/w.coding~v.coding.app/deploy-fix?view=things.admin",
			"/t.pi.openai~settings?view=things.admin",
			"/w/coding/w.p3~settings?view=things.admin",
			"/w/coding/deploy-fix/checklist?view=coding.app",
			"/w/f/settings",
			"/w/f/t/n?view=notes.notes",
			"/w/a%2Fb/x%20y?view=test.app",
		]) {
			assert.equal(pathOf(routeOf(path)), path, path);
		}
	});
});

describe("the base's segments", () => {
	it("reserves t, p, g and settings, and takes view ids of slug characters", () => {
		assert.deepEqual([...RESERVED_SEGMENTS].sort(), ["g", "p", "settings", "t"]);
		assert.ok(VIEW_ID.test("coding.app") && VIEW_ID.test("transcript.session"));
		assert.ok(!VIEW_ID.test("Coding") && !VIEW_ID.test("a/b") && !VIEW_ID.test(""));
	});
});
