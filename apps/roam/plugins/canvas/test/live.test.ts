// What another's events leave on the page (`live.ts`, `heardWith`): a stroke's points gathered and its cursor at its
// end; a shape an agent's draw shows first kept as it stands, its cursor at it; `end` or `cancel` dropping either.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { callerKeyOf } from "@earendil-works/pi-roam/v1";
import type { ItemId, Motion, NewItem } from "../contract.ts";
import { heardWith } from "../live.ts";

/** The agent of a test's session, as the server stamps it. */
const AGENT = { kind: "agent", session: "s1" } as unknown as Extract<Motion, { kind: "end" }>["who"];

/** A rectangle `id` being drawn. */
const box: NewItem = {
	// A test's id, as the agent's tools mint one.
	id: "box" as ItemId,
	x: 10,
	y: 20,
	w: 100,
	h: 50,
	rotation: 0,
	style: { color: "blue", stroke: "medium", fill: "none" },
	body: { kind: "rect" },
};

describe("another's events", () => {
	it("gather a stroke's points, its cursor at their end, and drop it at its end", () => {
		const style = { color: "ink", stroke: "thin", fill: "none" } as const;
		let heard = heardWith(new Map(), "a", {
			kind: "stroke",
			item: "s" as ItemId,
			style,
			points: [0, 0, 5, 5],
			who: AGENT,
		});
		heard = heardWith(heard, "a", { kind: "stroke", item: "s" as ItemId, style, points: [9, 9], who: AGENT });
		assert.deepEqual(heard.get("a")?.strokes.get("s" as ItemId)?.points, [0, 0, 5, 5, 9, 9]);
		assert.deepEqual(heard.get("a")?.cursor, [9, 9]);
		heard = heardWith(heard, "a", { kind: "end", item: "s" as ItemId, who: AGENT });
		assert.equal(heard.get("a")?.strokes.size, 0);
	});

	it("keep a shape an agent shows before adding it, until it ends or is cancelled", () => {
		let heard = heardWith(new Map(), callerKeyOf(AGENT), { kind: "shape", item: box, who: AGENT });
		assert.deepEqual([...(heard.get(callerKeyOf(AGENT))?.shapes.values() ?? [])], [box]);
		assert.deepEqual(heard.get(callerKeyOf(AGENT))?.cursor, [10, 20]);
		heard = heardWith(heard, callerKeyOf(AGENT), { kind: "cancel", item: box.id, who: AGENT });
		assert.equal(heard.get(callerKeyOf(AGENT))?.shapes.size, 0);
	});
});
