// The prompt plugin's page side (`web.tsx`, `instructions-settings.tsx`) in a browser on the real store: instructions
// in their Settings part, where Anna with Edit writes a text in the editor that opens by itself on an empty one, saved
// as she types ("Saved") and stored (one run, the phone's; the part's rules, a draft kept to its own thing and a
// reader's view are `instructions-settings.test.tsx`'s, ERNDL-1768). AGENTS.md files made in Team through the add
// sheet: the make form starts from Pi's switches (the one in effect above), and the thing made has the switches it
// showed with Anna's turn. Override here on Pi's instructions seen from Team: the make form starts from their text, the
// copy made in Team holds the text as Anna left it, and Pi's are disabled in Team. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type PageWorld,
	pageWorld,
	SHOTS,
	within,
} from "@earendil-works/pi-roam/v1/testing";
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
	// One run, the phone's, with the text stored on the real server: the part's rules are its component tests'
	// (`instructions-settings.test.tsx`, ERNDL-1768).
	for (const { viewport, colorScheme } of LOOKS.filter(
		(look) => look.viewport.phone && look.colorScheme === "light",
	)) {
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

	it("copies instructions from above with Override here, and disables them here", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: DESKTOP, colorScheme: "dark" });
		try {
			const prompt = await w.page.server.host.get(PromptStore, {}, context);
			const above = ids.thing(
				await w.thing("Instructions", { kind: InstructionsKind.name, workspace: w.pi }),
				InstructionsKind,
			);
			await prompt.set({ thing: above, text: "Be brief." }, context);
			// Anna, an Editor of Team, on Pi's instructions as seen from Team: Override here under Edit where it lives.
			await w.probe("settings-thing", { t: above });
			await w.shows('[data-things-thing-settings]:not([data-drawing]) [data-things-override="copy"]');
			await w.page.browser.screenshot(join(SHOTS, "prompt-instructions-override-face.png"));
			await w.page.browser.click('[data-things-override="copy"]');
			await w.page.browser.wait(
				`document.querySelector("textarea[data-instructions-make]")?.value === ${JSON.stringify("Be brief.")}`,
			);
			await w.page.browser.type("textarea[data-instructions-make]", " Use pnpm.");
			await w.page.browser.screenshot(join(SHOTS, "prompt-instructions-override-make.png"));
			await w.page.browser.click("[data-things-make-go]");
			const copy = await eventually(
				() =>
					w.store(async (store, ctx) =>
						(await store.placesIn(w.team, ctx)).find(({ kind }) => kind === InstructionsKind.name),
					),
				(row) => row !== undefined,
			);
			assert.deepEqual(await stored(w, copy!.thing), { text: "Be brief. Use pnpm." }, "the copy, as Anna left it");
			await eventually(
				() => w.store(async (store, ctx) => await store.switchesIn(w.team, ctx)),
				(rows) => rows.some((row) => row.item.thing === above && !row.shown),
			);
			// The copy's own Settings face opens (its address: the probe draws no face for it).
			await w.page.browser.wait(`location.pathname.endsWith(${JSON.stringify(`/t/${copy!.thing}/settings`)})`);
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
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
			await w.shows('[data-agents-files-switch="machineGlobal"][role="checkbox"]');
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
