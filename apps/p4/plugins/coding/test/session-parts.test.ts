// The coding app's rule over `SessionParts` (`session-parts.ts`): `header` takes every entry and `side` every entry,
// each in plugin order (the registry's order), the slots told apart by their tag. The page cases draw it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DescriptionIcon, plugin, type SessionPart, sidePart } from "@earendil-works/p4/v1/web";
import { messages } from "../messages.ts";
import { frameParts } from "../session-parts.ts";

const item = () => null;
const pane = () => null;
const title = messages.message("plugin");

describe("the session frame's parts", () => {
	it("gives no header items and no side entries with no entry", () => {
		assert.deepEqual(frameParts([]), { header: [], side: [] });
	});

	it("takes every header item and every side entry, each in plugin order", () => {
		const entries: SessionPart[] = [
			{ slot: "header", part: "a.chip", component: item },
			sidePart({ token: plugin("a").sidePart<undefined>("pane"), title, Icon: DescriptionIcon, component: pane }),
			{ slot: "header", part: "b.chip", component: item },
			sidePart({ token: plugin("b").sidePart<undefined>("pane"), title, Icon: DescriptionIcon, component: pane }),
		];
		const parts = frameParts(entries);
		assert.deepEqual(
			parts.header.map((entry) => entry.part),
			["a.chip", "b.chip"],
		);
		assert.deepEqual(
			parts.side.map((entry) => entry.part),
			["a.pane", "b.pane"],
		);
	});
});
