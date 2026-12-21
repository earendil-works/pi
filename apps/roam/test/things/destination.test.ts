// Where a link or a move asks to go (`destination.ts`, `arrivalAt`), as the arrival address names it from the app
// drawing the page: left out, `?from=` the drawing app (none with no app); a piece pins the drawing app (an empty piece
// too), dropped with no app drawing; the Settings face with `?from=`, none for a person or a group; an app or a view
// outright with its piece; the target's defaults naming nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import "@earendil-works/pi-roam/v1";
import { atPath } from "../../src/api/v1/web/route.ts";
import { arrivalAt } from "../../src/things/destination.ts";

const ws = { kind: "workspace", workspace: ids.workspace("s1") } as const;
const person = { kind: "person", workspace: ids.workspace("s1"), person: ids.person("leo") } as const;
const herd = ids.view("acme.herd.app");

describe("a destination's arrival address", () => {
	it("left out: the target, made in the drawing app; with none drawing, nothing named", () => {
		assert.equal(atPath(arrivalAt(ws, undefined, herd)), "/at/w/s1?from=acme.herd.app");
		assert.equal(atPath(arrivalAt(ws, undefined, undefined)), "/at/w/s1");
	});

	it("a piece pins the drawing app, an empty one too; with no app drawing it is dropped", () => {
		assert.equal(
			atPath(arrivalAt(ws, { kind: "piece", piece: ["~space", "tasks"] }, herd)),
			"/at/w/s1/-/~space/tasks?app=acme.herd.app",
		);
		assert.equal(atPath(arrivalAt(ws, { kind: "piece", piece: [] }, herd)), "/at/w/s1?app=acme.herd.app");
		assert.equal(atPath(arrivalAt(ws, { kind: "piece", piece: ["x"] }, undefined)), "/at/w/s1");
	});

	it("the Settings face, made in the drawing app; a person or a group has none", () => {
		assert.equal(atPath(arrivalAt(ws, { kind: "settings" }, herd)), "/at/w/s1/settings?from=acme.herd.app");
		assert.equal(atPath(arrivalAt(ws, { kind: "settings" }, undefined)), "/at/w/s1/settings");
		assert.equal(atPath(arrivalAt(person, { kind: "settings" }, herd)), "/at/w/s1/p/leo");
	});

	it("an app or a view outright, with its piece, whatever draws", () => {
		const board = ids.view("acme.board.app");
		assert.equal(atPath(arrivalAt(ws, { kind: "app", app: board }, herd)), "/at/w/s1?app=acme.board.app");
		assert.equal(
			atPath(arrivalAt(ws, { kind: "app", app: board, piece: ["a"] }, herd)),
			"/at/w/s1/-/a?app=acme.board.app",
		);
		const document = ids.view("pi.markdown-documents.document");
		assert.equal(
			atPath(arrivalAt(ws, { kind: "view", view: document, piece: ["n"] }, herd)),
			"/at/w/s1/-/n?view=pi.markdown-documents.document",
		);
	});

	it("the target's defaults: nothing named, whatever draws", () => {
		assert.equal(atPath(arrivalAt(ws, { kind: "default" }, herd)), "/at/w/s1");
	});
});
