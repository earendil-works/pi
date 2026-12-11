// The prompt plugin's page side (`web.tsx`, `instructions-settings.tsx`) in a browser on the real store, at the phone's
// and the desktop's widths, light and dark: instructions in their Settings part, where Anna with Edit writes a text in
// the editor that opens by itself on an empty one, saved as she types ("Saved"); a draft kept to its own thing when
// another thing's Settings opens in place; Anna with Read only sees the text, and no editor. AGENTS.md files made in
// Team through the add sheet: the make form starts from Pi's switches (the one in effect above), and the thing made has
// the switches it showed with Anna's turn. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, ids, type PageWorld, pageWorld, SHOTS, within } from "@earendil-works/p4/v1/testing";
import { LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";
import { eventually } from "../../../test/until.ts";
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
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport, colorScheme });
			try {
				// Anna is an Editor of Team: Edit is hers there.
				const rules = ids.thing(await w.thing("Project rules", { kind: InstructionsKind.name }), InstructionsKind);
				await w.probe("settings-thing", { t: rules });
				// Empty and editable: the editor opens by itself, its field focused.
				await w.shows("textarea[data-instructions-editor]");
				assert.ok(await visible(w, "textarea[data-instructions-editor]"));
				await w.page.browser.type("textarea[data-instructions-editor]", "Use pnpm.");
				await w.page.browser.screenshot(join(SHOTS, `prompt-instructions-${look.replace(", ", "-")}.png`));
				// Saved as she types, no Save: "Saved" once it is in.
				const saved = await eventually(
					() => stored(w, rules),
					(value) => value?.text === "Use pnpm.",
				);
				assert.deepEqual(saved, { text: "Use pnpm." });
				await w.shows('[data-instructions-saving="saved"]');
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("keeps Anna's draft to its own thing: another thing's Settings opened in place shows that thing's text", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], ...LOOKS[0]! });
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
			const row = `document.querySelector("[data-instructions-text]")?.textContent`;
			const field = `document.querySelector("textarea[data-instructions-editor]")`;
			// The thing's name: the face's title.
			const name = `document.querySelector("[data-things-name]")?.textContent`;
			// The same Settings, now of another thing: what opening it from a link does, without a reload.
			// Each opened at its own place: Settings shows a thing from above read only.
			const open = (thing: string, at: string) =>
				w.page.browser.evaluate(
					`history.pushState({ p4entry: crypto.randomUUID() }, "", ${JSON.stringify(`/w/${at}?${new URLSearchParams({ probe: "settings-thing", w: at, t: thing })}`)})`,
				);
			// Project rules first, so they are held when Anna comes back to them (no loading step in between).
			await w.probe("settings-thing", { t: rules });
			await w.page.browser.wait(`${row} === "Use pnpm."`);
			await open(base, w.pi);
			await w.page.browser.wait(`${name} === "Base instructions" && ${row} === "Use npm."`);
			// Its editor, a draft typed in it.
			await w.page.browser.click("[data-instructions-text]");
			await w.page.browser.wait(`${field}?.value === "Use npm."`);
			await w.page.browser.type("textarea[data-instructions-editor]", " Draft.");
			await w.page.browser.wait(`${field}?.value.endsWith("Draft.") === true`);
			await open(rules, w.team);
			await w.page.browser.wait(`${name} === "Project rules" && ${row} !== undefined`);
			assert.equal(
				await w.page.browser.evaluate(row),
				"Use pnpm.",
				"Project rules show their own text, not the draft",
			);
			const editor = await w.page.browser.evaluate<string | null>(`${field}?.value ?? null`);
			assert.ok(editor === null || editor === "Use pnpm.", `no draft of another thing: ${editor}`);
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("shows a reader the text, and no editor", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], ...LOOKS[0]!, as: "viewer" });
		try {
			const rules = ids.thing(await w.thing("Project rules", { kind: InstructionsKind.name }), InstructionsKind);
			const store = await w.page.server.host.get(PromptStore, {}, context);
			await store.set({ thing: rules, text: "Use pnpm." }, context);
			await w.probe("settings-thing", { t: rules });
			await w.page.browser.wait(`document.querySelector("[data-instructions-text]")?.textContent === "Use pnpm."`);
			assert.ok(await visible(w, "[data-instructions-text]"));
			assert.ok(await w.gone("textarea[data-instructions-editor]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("starts a new AGENTS.md files thing from the switches above: the add sheet under Pi's keeps Pi's values", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], ...LOOKS[0]! });
		try {
			const files = await w.page.server.host.get(AgentsFilesStore, {}, context);
			const one = await w.page.server.host.get(OneThing, { kind: AgentsFilesKind.name }, context);
			const pi = await until(one.thing, (id) => id !== "", within("Pi's AGENTS.md files", context));
			await files.set({ thing: ids.thing(pi, AgentsFilesKind), switches: { workingFolder: false } }, context);
			// Anna, an Editor of Team, opens the add sheet there: the kind's offer carries Pi's, the one in effect above.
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
			await w.page.browser.click("[data-things-make-go]");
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
