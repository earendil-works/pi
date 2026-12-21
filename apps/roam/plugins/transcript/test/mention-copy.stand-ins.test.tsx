// A paste of a copy of sent chips into a composer (`chips.tsx`, `pastedValue`) on page stand-ins: a copy's words and
// mentions go in as words and chips; past ten lines the paste is a paste chip, its parts aside. The chips a copy keeps
// (`mention-copy.ts`, `keepChip`) go with their elements. Reading the copy's data at the paste (its origin, its fit):
// `plugins/mentions/test/mention-drag.test.tsx`; the copy itself, which needs a browser's layout: `mention-copy.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { MentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { KnownPath } from "../../../test/plugins/answer-paths/contract.ts";
import { collected } from "../../../test/until.ts";
import { pastedValue } from "../chips.tsx";
import { keepChip } from "../mention-copy.ts";

const PLAN: MentionPart = {
	kind: "mention",
	type: KnownPath.name,
	subject: { path: "/home/me/plan.md" },
	label: "plan.md",
};

let page: PageStandIns | undefined;

beforeEach(async () => {
	page = await pageStandIns(
		{ tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" } },
		context,
	);
});

afterEach(async () => {
	const opened = page;
	page = undefined;
	await opened?.close(context);
});

describe("a paste of copied chips on stand-ins", () => {
	it("pastes a copy's words and mentions as words and chips", () => {
		const value = pastedValue("See /home/me/plan.md now.", (lines) => `${lines} lines`, ["See ", PLAN, " now."]);
		assert.deepEqual(
			value.map((segment) => (typeof segment === "string" ? segment : { ...segment, id: "" })),
			["See ", { ...PLAN, id: "" }, " now."],
		);
	});

	it("pastes past ten lines as a paste chip, its parts aside", () => {
		const text = Array.from({ length: 11 }, (_, at) => `line ${at}`).join("\n");
		const value = pastedValue(text, (lines) => `${lines} lines`, [text]);
		assert.equal(value.length, 1);
		const [chip] = value;
		assert.ok(typeof chip !== "string" && chip?.kind === "paste");
	});

	it("lets a kept chip go with its element", async () => {
		const refs = (() => {
			const element = document.createElement("button");
			const chip = { copy: "/home/me/plan.md", mention: PLAN };
			keepChip(element, chip);
			return [new WeakRef(element), new WeakRef(chip)];
		})();
		assert.ok(await collected(refs));
	});
});
