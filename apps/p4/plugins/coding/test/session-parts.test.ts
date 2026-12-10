// The coding app's rule over `SessionParts` (`session-parts.ts`): `header` takes every entry and `side` every entry,
// each in plugin order (the registry's order), the slots told apart by their tag; `toggles` the side entries a toggle
// opens, not those only `open` opens. The page cases draw it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DescriptionIcon, plugin } from "@earendil-works/p4/v1/web";
import { type SessionPart, sidePart } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "../messages.ts";
import { frameParts } from "../session-parts.ts";

const item = () => null;
const pane = () => null;
const title = messages.message("plugin");

describe("the session frame's parts", () => {
	it("gives no header items and no side entries with no entry", () => {
		assert.deepEqual(frameParts([]), { header: [], side: [], toggles: [] });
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
		assert.deepEqual(
			parts.toggles.map((entry) => entry.part),
			["a.pane", "b.pane"],
		);
	});

	it("gives a side entry only `open` opens no toggle", () => {
		const entries: SessionPart[] = [
			sidePart({ token: plugin("a").sidePart<undefined>("pane"), title, Icon: DescriptionIcon, component: pane }),
			sidePart({
				token: plugin("a").sidePart<undefined>("file"),
				title,
				Icon: DescriptionIcon,
				component: pane,
				opens: "open",
			}),
		];
		const parts = frameParts(entries);
		assert.deepEqual(
			parts.side.map((entry) => entry.part),
			["a.pane", "a.file"],
		);
		assert.deepEqual(
			parts.toggles.map((entry) => entry.part),
			["a.pane"],
			"only an entry a toggle opens gets one",
		);
	});
});
