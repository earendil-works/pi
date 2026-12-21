// Sessions' source on the page (`session-mention-web.ts`): the sessions found below a place, labelled by their names;
// a bare `@` lists every one but the composer's own session, newest first, at most 20; a typed query lists only those it
// matches by a word, a prefix or a substring, never letters merely in order, the newest first among equal matches.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { matchingSessions } from "../session-mention-web.ts";
import type { SessionHere } from "../sessions-here.ts";

/** Session `id` named `name`, last touched at `touchedAt`. */
const here = (id: string, name: string, touchedAt: number): SessionHere => ({
	session: ids.session(id),
	name,
	touchedAt: touchedAt as EpochMs,
});

const ROWS = [
	here("old", "Fix login", 1),
	here("new", "Fix deploy", 3),
	here("own", "Fix tests", 4),
	here("docs", "Docs pass", 2),
];

describe("matching sessions", () => {
	it("lists every session but the composer's own for a bare @, newest first", () => {
		const items = matchingSessions(ROWS, "", ids.session("own"));
		assert.deepEqual(
			items.map(({ label }) => label),
			["Fix deploy", "Docs pass", "Fix login"],
		);
		assert.deepEqual(items[0]?.subject, { session: ids.session("new") });
		assert.ok(
			items.every((item, at) => at === 0 || item.score < items[at - 1]!.score),
			"scores keep the order",
		);
	});

	it("lists a typed query's sessions by a word, a prefix or a substring, newest first among equals", () => {
		assert.deepEqual(
			matchingSessions(ROWS, "fix", undefined).map(({ label }) => label),
			["Fix tests", "Fix deploy", "Fix login"],
		);
		assert.deepEqual(
			matchingSessions(ROWS, "fxl", undefined).map(({ label }) => label),
			[],
			"letters in order only",
		);
		assert.deepEqual(
			matchingSessions(ROWS, "pass", undefined).map(({ label }) => label),
			["Docs pass"],
		);
	});

	it("hints only the containing workspace for a nested session, omitting Global and unnamed parents", () => {
		const root = { workspace: ids.workspace("pi"), name: "Pi" };
		const team = { workspace: ids.workspace("team"), name: "Team" };
		const project = { workspace: ids.workspace("project"), name: "Atlas" };
		const session = here("planning", "Planning", 1);
		const end = { workspace: session.session, name: session.name };
		const hint = (path: (typeof root)[]) => matchingSessions([{ ...session, path }], "plan", undefined)[0]?.hint;
		assert.equal(hint([root, team, project, end]), "Atlas");
		assert.equal(hint([root, team, { ...project, name: "" }, end]), undefined);
		assert.equal(hint([root, end]), undefined);
	});

	it("reports at most 20", () => {
		const many = Array.from({ length: 30 }, (_, n) => here(`s${n}`, `Session ${n}`, n));
		assert.equal(matchingSessions(many, "", undefined).length, 20);
	});
});
