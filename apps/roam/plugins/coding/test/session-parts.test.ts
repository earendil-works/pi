// The coding app's rule over `SessionParts` (`session-parts.ts`): `header` takes every entry and `side` every entry,
// each in plugin order (the registry's order), the slots told apart by their tag; `menu` the side entries the area's
// "+" menu offers, not those only `open` opens. The page cases draw it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DescriptionIcon, plugin } from "@earendil-works/pi-roam/v1/web";
import { type SessionPart, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "../messages.ts";
import { frameParts } from "../session-parts.ts";

const item = () => null;
const pane = () => null;
const title = messages.message("app");

describe("the session frame's parts", () => {
	it("gives no header items and no side entries with no entry", () => {
		assert.deepEqual(frameParts([]), { header: [], side: [], menu: [] });
	});

	it("takes every header item and every side entry, each in plugin order", () => {
		const entries: SessionPart[] = [
			{ slot: "header", part: "a.chip", component: item },
			sidePart({ token: plugin("a").sidePart<undefined>("pane"), title, icon: DescriptionIcon, component: pane }),
			{ slot: "header", part: "b.chip", component: item },
			sidePart({ token: plugin("b").sidePart<undefined>("pane"), title, icon: DescriptionIcon, component: pane }),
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
			parts.menu.map((entry) => entry.part),
			["a.pane", "b.pane"],
		);
	});

	it("leaves a side entry only `open` opens out of the + menu", () => {
		const entries: SessionPart[] = [
			sidePart({ token: plugin("a").sidePart<undefined>("pane"), title, icon: DescriptionIcon, component: pane }),
			sidePart({
				token: plugin("a").sidePart<undefined>("file"),
				title,
				icon: DescriptionIcon,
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
			parts.menu.map((entry) => entry.part),
			["a.pane"],
			"only an entry the menu opens is in it",
		);
	});
});
