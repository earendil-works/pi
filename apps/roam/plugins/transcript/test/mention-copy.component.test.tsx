// A paste of a copy of sent chips into a composer (`chips.tsx`, `pastedValue`) in a page: a copy's words and
// mentions go in as words and chips; past ten lines the paste is a paste chip, its parts aside. The chips a copy keeps
// (`mention-copy.ts`, `keepChip`) go with their elements. Reading the copy's data at the paste (its origin, its fit):
// `plugins/mentions/test/mention-drag.test.tsx`; the copy itself, which needs a browser's layout: `mention-copy.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { KnownPath } from "../../../test/plugins/answer-paths/contract.ts";
import { pastedValue } from "../chips.tsx";
import { keepChip } from "../mention-copy.ts";

const PLAN: MentionPart = {
	kind: "mention",
	type: KnownPath.name,
	subject: { path: "/home/me/plan.md" },
	label: "plan.md",
};

describe("a paste of copied chips", () => {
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
		const page = await componentPage({ builtIns: [] });
		const refs = (() => {
			const element = document.createElement("button");
			const chip = { copy: "/home/me/plan.md", mention: PLAN };
			keepChip(element, chip);
			return [new WeakRef(element), new WeakRef(chip)];
		})();
		await page.collectGarbage();
		assert.ok(refs.every((ref) => ref.deref() === undefined));
	});
});
