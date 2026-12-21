// A session row's status (`status.ts`, `markOf`; target §20): failed, then working, then unread, else idle, over every
// combination of attention and read state (a run under way is working, whatever it answered before), for a Selection's
// row and a level's child (its presence); a row without the read mark stored is never unread, nor one whose summary has
// no answer yet; a failed row's reason (`reasonOf`) is its summary's text. `SessionMark` drawing them:
// `session-mark.stand-ins.test.tsx` (page stand-ins), its look in a browser `session-mark.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChildPresence, SelectionRow } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ReadAt, ROOT_MAIN } from "../contract.ts";
import { markOf, reasonOf, type SessionStatus } from "../status.ts";

const ATTENTIONS = ["none", "working", "needs-you", "failed"] as const;

/** A Selection's row of a session with `attention`, answered at `answeredAt`, its viewer's read mark `read`. */
function selectionRow(attention: SelectionRow["attention"], answered: number, read?: number): SelectionRow {
	const answeredAt = ids.epochMs(answered);
	return {
		row: ids.workspace("s"),
		kind: ids.kind("pi.sessions.session"),
		name: "S",
		parent: ids.workspace("p"),
		touchedAt: answeredAt,
		attention,
		summary: { run: "idle", busy: 0, answeredAt, main: ROOT_MAIN },
		kinds: [],
		marks: read === undefined ? {} : { [ReadAt.name]: read },
		g: "",
		m1: false,
		n1: 0,
		s1: "",
		m2: false,
		n2: 0,
		s2: "",
		t: "",
	};
}

/** The same session as a level's child: its presence, present. */
function childPresence(row: SelectionRow): Extract<ChildPresence, { kind: "present" }> {
	const { touchedAt, attention, summary, marks } = row;
	const access = { private: false, count: 0, elevated: 0 };
	return { kind: "present", touchedAt, attention, summary, access, kinds: [], marks };
}

describe("a session row's status", () => {
	it("is failed, then working, then unread, else idle, for every attention and read state, on either row", () => {
		const reads = [
			{ read: undefined, unread: false },
			{ read: 900, unread: true },
			{ read: 1200, unread: false },
			{ read: 1500, unread: false },
		];
		for (const attention of ATTENTIONS) {
			for (const { read, unread } of reads) {
				const expected: SessionStatus =
					attention === "failed" ? "failed" : attention === "working" ? "working" : unread ? "unread" : "idle";
				const row = selectionRow(attention, 1200, read);
				assert.equal(markOf(row), expected, `${attention}, read at ${read}`);
				assert.equal(markOf(childPresence(row)), expected, `a child: ${attention}, read at ${read}`);
			}
		}
	});

	// Mario, 2026-12-09: two sessions told to sleep 60 s showed unread while they worked.
	it("is working, not unread, while a run is under way, though its viewer read less than was answered", () => {
		assert.equal(markOf(selectionRow("working", 1200, 900)), "working");
		assert.equal(markOf(selectionRow("none", 1200, 900)), "unread");
	});

	it("is never unread without the read mark stored, nor before the first answer, nor from another mark", () => {
		assert.equal(markOf(selectionRow("none", 1200)), "idle");
		assert.equal(markOf({ ...selectionRow("none", 0, 5), summary: null }), "idle");
		assert.equal(
			markOf({ ...selectionRow("none", 1200), marks: { "coding.pinned": true, "other.read-at": 1 } }),
			"idle",
		);
	});

	it("reads a failed row's reason from its summary: a text only", () => {
		assert.equal(reasonOf({ attention: "failed", summary: { reason: "no_model" }, marks: {} }), "no_model");
		assert.equal(reasonOf({ attention: "failed", summary: { reason: 3 }, marks: {} }), undefined);
		assert.equal(reasonOf({ attention: "failed", summary: null, marks: {} }), undefined);
	});
});
