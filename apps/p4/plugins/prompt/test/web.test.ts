// The prompt plugin's page side (`web.tsx`, `instructions-settings.tsx`) in a browser on the real store, at the phone's
// and the desktop's widths, light and dark: instructions in their Settings part, where Anna with Edit writes a text
// across the part and saves it; and where Anna with Read only sees the text, with no field and no Save. AGENTS.md files
// made in Team through + New's sheet: the make form starts from Pi's switches (the one in effect above), and the thing
// made has the switches it showed with Anna's turn. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, ids, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { LOOKS, type PageWorld, pageWorld } from "../../things/test/page-world.ts";
import { AgentsFilesStore } from "../agents-files-store.ts";
import { AgentsFilesKind, InstructionsKind } from "../contract.ts";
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
				// Anna is an Editor of Team: Edit is hers there.
				const rules = ids.thing(await w.thing("Project rules", { kind: InstructionsKind.name }), InstructionsKind);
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
			// One per place: Pi's and Team's; Anna an Editor at Pi too, so she edits both, each at its place.
			const base = ids.thing(
				await w.thing("Base instructions", { kind: InstructionsKind.name, workspace: w.pi }),
				InstructionsKind,
			);
			const rules = ids.thing(await w.thing("Project rules", { kind: InstructionsKind.name }), InstructionsKind);
			await w.role(w.party, "editor", { workspace: w.pi });
			await store.set({ thing: base, text: "Use npm." }, context);
			await store.set({ thing: rules, text: "Use pnpm." }, context);
			const field = `document.querySelector("textarea[data-instructions-text]")`;
			// The thing's name: an Editor renames it, so its name is the Rename field's value.
			const name = `document.querySelector("[data-things-rename-input]")?.value`;
			// The same Settings, now of another thing: what opening it from a link does, without a reload.
			// Each opened at its own place: Settings shows a thing from above read only.
			const open = (thing: string, at: string) =>
				w.page.browser.evaluate(
					`history.pushState({ p4entry: crypto.randomUUID() }, "", ${JSON.stringify(`/w/${at}?${new URLSearchParams({ probe: "settings-thing", w: at, t: thing })}`)})`,
				);
			// Project rules first, so they are held when Anna comes back to them (no loading step in between).
			await w.probe("settings-thing", { t: rules });
			await w.page.browser.wait(`${field}?.value === "Use pnpm."`);
			await open(base, w.pi);
			await w.page.browser.wait(`${name} === "Base instructions" && ${field}?.value === "Use npm."`);
			await w.page.browser.type("textarea[data-instructions-text]", " Draft.");
			await w.page.browser.wait(`${field}?.value.endsWith("Draft.") === true`);
			await open(rules, w.team);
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
		const w = await pageWorld({ ...LOOKS[0]!, as: "viewer" });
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

	it("starts a new AGENTS.md files thing from the switches above: + New under Pi's keeps Pi's values", async () => {
		const w = await pageWorld({ ...LOOKS[0]! });
		try {
			const files = await w.page.server.host.get(AgentsFilesStore, {}, context);
			const one = await w.page.server.host.get(OneThing, { kind: AgentsFilesKind.name }, context);
			const pi = await until(one.thing, (id) => id !== "", within("Pi's AGENTS.md files", context));
			await files.set({ thing: ids.thing(pi, AgentsFilesKind), switches: { workingFolder: false } }, context);
			// Anna, an Editor of Team, opens + New's sheet there: the kind's offer carries Pi's, the one in effect above.
			await w.probe("add");
			await w.page.browser.click(`[data-things-make="${AgentsFilesKind.name}"]`);
			const on = (name: string) =>
				`document.querySelector('[data-agents-files-switch="${name}"]')?.getAttribute("aria-checked")`;
			// The form draws its switches once it read the values above.
			await w.page.browser.wait(`document.querySelector("[data-agents-files-make]") !== null`);
			assert.deepEqual(
				[
					await w.page.browser.evaluate(on("serverGlobal")),
					await w.page.browser.evaluate(on("machineGlobal")),
					await w.page.browser.evaluate(on("workingFolder")),
				],
				["true", "true", "false"],
				"an Override here starts from the switches above",
			);
			await w.page.browser.click(`[data-agents-files-switch="machineGlobal"]`);
			await w.page.browser.wait(`${on("machineGlobal")} === "false"`);
			await w.page.browser.click("[data-agents-files-make]");
			await w.page.browser.wait(`document.querySelector("[data-added]")?.textContent !== ""`);
			const made = ids.thing(await w.page.browser.text("[data-added]"), AgentsFilesKind);
			assert.deepEqual(
				await files.switches.get(made, context),
				{ serverGlobal: true, machineGlobal: false, workingFolder: false },
				"the new thing starts from the values above, with the person's turn",
			);
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
