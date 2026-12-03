// A session row's status (`contract.web.ts`, `markOf`; target §20): failed, then unread, then working, else idle, over
// every combination of attention and read state, for a Selection's row and a level's child (its presence); a row
// without the read mark stored is never unread, nor one whose summary has no answer yet. Its source is run alone
// (`mark-of.ts`: `/v1/web` loads the page's modules, which this tier can't). `SessionMark` in a browser:
// `session-mark.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChildPresence, SelectionRow } from "@earendil-works/p4/v1";
import { ReadAt } from "../contract.ts";
import type { SessionStatus } from "../contract.web.ts";
import { loadMarkOf } from "./mark-of.ts";

const markOf = loadMarkOf();

const ATTENTIONS = ["none", "working", "needs-you", "failed"] as const;

/** A Selection's row of a session with `attention`, answered at `answeredAt`, its viewer's read mark `read`. */
function selectionRow(attention: SelectionRow["attention"], answeredAt: number, read?: number): SelectionRow {
	return {
		id: "s",
		kind: "sessions.session",
		name: "S",
		parent: "p",
		touchedAt: answeredAt,
		attention,
		summary: { run: "idle", busy: 0, answeredAt },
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
	return { kind: "present", touchedAt, attention, summary, marks };
}

describe("a session row's status", () => {
	it("is failed, then unread, then working, else idle, for every attention and read state, on either row", () => {
		const reads = [
			{ read: undefined, unread: false },
			{ read: 900, unread: true },
			{ read: 1200, unread: false },
			{ read: 1500, unread: false },
		];
		for (const attention of ATTENTIONS) {
			for (const { read, unread } of reads) {
				const expected: SessionStatus =
					attention === "failed" ? "failed" : unread ? "unread" : attention === "working" ? "working" : "idle";
				const row = selectionRow(attention, 1200, read);
				assert.equal(markOf(row), expected, `${attention}, read at ${read}`);
				assert.equal(markOf(childPresence(row)), expected, `a child: ${attention}, read at ${read}`);
			}
		}
	});

	it("is never unread without the read mark stored, nor before the first answer, nor from another mark", () => {
		assert.equal(markOf(selectionRow("none", 1200)), "idle");
		assert.equal(markOf({ ...selectionRow("none", 0, 5), summary: null }), "idle");
		assert.equal(
			markOf({ ...selectionRow("none", 1200), marks: { "coding.pinned": true, "other.read-at": 1 } }),
			"idle",
		);
	});
});
