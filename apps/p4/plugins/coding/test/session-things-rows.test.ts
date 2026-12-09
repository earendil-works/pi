// Which of a session's things Things · N lists (`session-things-rows.ts`, D999): a thing living there that is no fixed
// part of it; never a fixed one of any kind (the session's own agent thing, another kind's fixed part) nor one coming
// down from above.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName, ManagedRow, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { sessionThingRows } from "../session-things-rows.ts";

/** A management row of `kind`, living here (`from` null) or above, fixed or not. */
const row = (thing: string, kind: string, fixed: boolean, from: string | null = null): ManagedRow => ({
	thing: thing as ThingId,
	kind: kind as KindName,
	implements: "" as KindName,
	name: thing,
	view: null,
	from: from as WorkspaceId | null,
	level: 1,
	hidden: false,
	available: true,
	letIn: true,
	fixed,
	shares: false,
	ticks: ["read"],
});

describe("Things · N's rows", () => {
	it("lists what lives in the session but its fixed parts, whatever their kind, and nothing from above", () => {
		const rows = [
			row("plan", "p4.notes.notes", false),
			row("agent", "p4.sessions.agent", true),
			row("badge", "p4-test-fixed-probe.badge", true),
			row("defaults", "p4.sessions.defaults", false, "pi"),
		];
		assert.deepEqual(
			sessionThingRows(rows).map((each) => each.thing),
			["plan"],
		);
	});
});
