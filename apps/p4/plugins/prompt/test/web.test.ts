// The prompt plugin's page side (`web.tsx`, `instructions-settings.tsx`) in a browser on the real store, at the phone's
// and the desktop's widths, light and dark: instructions in their Settings part, where Anna with Edit writes a text
// across the part and saves it; and where Anna with Read only sees the text, with no field and no Save. Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { LOOKS, type PageWorld, pageWorld } from "../../things/test/page-world.ts";
import { InstructionsKind } from "../contract.ts";
import { PromptStore } from "../store.ts";

/** Instructions `thing`'s stored value in `w`'s store now. */
async function stored(w: PageWorld, thing: string) {
	const store = await w.page.server.host.get(PromptStore, {}, context);
	return store.instructions.get(thing, context);
}

/** Whether `selector`'s element is drawn and visible on `w`'s page. */
function visible(w: PageWorld, selector: string): Promise<boolean> {
	return w.page.browser.evaluate(
		`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
	);
}

describe("the prompt plugin's page side", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		it(`saves the text Anna writes with Edit (${look})`, async () => {
			const w = await pageWorld({ viewport, colorScheme });
			try {
				const rules = ids.thing(await w.thing("Project rules", { kind: InstructionsKind.name }), InstructionsKind);
				await w.tick(rules, "edit");
				await w.probe("settings-thing", { t: rules });
				await w.shows("textarea[data-instructions-text]");
				assert.ok(await visible(w, "textarea[data-instructions-text]"));
				await w.page.browser.type("textarea[data-instructions-text]", "Use pnpm.");
				await w.page.browser.screenshot(join(SHOTS, `prompt-instructions-${look.replace(", ", "-")}.png`));
				await w.page.browser.click("[data-instructions-save]");
				const saved = await eventually(
					() => stored(w, rules),
					(value) => value?.text === "Use pnpm.",
				);
				assert.deepEqual(saved, { text: "Use pnpm." });
				await w.page.browser.wait(`document.querySelector("[data-instructions-save]")?.disabled === true`);
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("keeps Anna's draft to its own thing: another thing's Settings opened in place shows that thing's text", async () => {
		const w = await pageWorld({ ...LOOKS[0]! });
		try {
			const store = await w.page.server.host.get(PromptStore, {}, context);
			const base = ids.thing(await w.thing("Base instructions", { kind: InstructionsKind.name }), InstructionsKind);
			const rules = ids.thing(await w.thing("Project rules", { kind: InstructionsKind.name }), InstructionsKind);
			for (const thing of [base, rules]) await w.tick(thing, "edit");
			await store.set({ thing: base, text: "Use npm." }, context);
			await store.set({ thing: rules, text: "Use pnpm." }, context);
			const field = `document.querySelector("textarea[data-instructions-text]")`;
			const name = `document.querySelector("[data-things-name]")?.textContent`;
			// The same Settings, now of another thing: what opening it from a link does, without a reload.
			const open = (thing: string) =>
				w.page.browser.evaluate(
					`history.pushState({ p4entry: crypto.randomUUID() }, "", ${JSON.stringify(`/w/${w.team}?${new URLSearchParams({ probe: "settings-thing", w: w.team, t: thing })}`)})`,
				);
			// Project rules first, so they are held when Anna comes back to them (no loading step in between).
			await w.probe("settings-thing", { t: rules });
			await w.page.browser.wait(`${field}?.value === "Use pnpm."`);
			await open(base);
			await w.page.browser.wait(`${name} === "Base instructions" && ${field}?.value === "Use npm."`);
			await w.page.browser.type("textarea[data-instructions-text]", " Draft.");
			await w.page.browser.wait(`${field}?.value.endsWith("Draft.") === true`);
			await open(rules);
			await w.page.browser.wait(`${name} === "Project rules" && ${field} !== null`);
			const shown = await w.page.browser.evaluate(`${field}?.value`);
			assert.equal(shown, "Use pnpm.", "Project rules show their own text, not the draft");
			assert.equal(
				await w.page.browser.evaluate(`document.querySelector("[data-instructions-save]")?.disabled`),
				true,
			);
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("shows a reader the text, with no field and no Save", async () => {
		const w = await pageWorld({ ...LOOKS[0]! });
		try {
			const rules = ids.thing(await w.thing("Project rules", { kind: InstructionsKind.name }), InstructionsKind);
			const store = await w.page.server.host.get(PromptStore, {}, context);
			await store.set({ thing: rules, text: "Use pnpm." }, context);
			await w.probe("settings-thing", { t: rules });
			await w.page.browser.wait(`document.querySelector("[data-instructions-text]")?.textContent === "Use pnpm."`);
			assert.ok(await visible(w, "[data-instructions-text]"));
			assert.ok(await w.gone("textarea[data-instructions-text]"));
			assert.ok(await w.gone("[data-instructions-save]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
