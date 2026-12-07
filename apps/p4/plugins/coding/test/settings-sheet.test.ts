// The coding app's settings sheet (`settings-sheet.tsx`, `settings-section-view.tsx`, `settings-parts.tsx`,
// `settings-data.tsx`): every settings fixture drawn at both widths; the built-in plugins' sections (sessions, tools,
// providers, environments, prompt) at the levels each names; in the app, opened by the gear as a step: on a
// desktop a modal whose section picks replace the address (Back closes the sheet whichever section shows; ✕ replaces it
// with the main piece), on a phone a list whose section pushes (Back returns to the list, Back again closes; ‹ replaces
// the address with the list); an unknown section id replaced by the list in place; a phone's section address at
// desktop width shows that section in the modal; a sheet opened inside (the add sheet) closes first on Back. The case
// traced: Change here on the coding tools from above at a project makes the project's own, bash off, read back
// editable with Use the one above again, whose confirm brings Pi's back.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CodingToolsKind, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../things/contract.server.ts";
import { pathTo } from "../../things/test/test-app-page.ts";
import { settingsFixtures } from "../fixtures/settings.ts";
import { codingWorld } from "./world.ts";

/** Whether the page shows `selector`. */
const shows = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** Whether the page shows none of `selector`. */
const none = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;

/** The page's address now: its path and query. */
const HERE = "location.pathname + location.search";

/** The coding app's settings sheet address of the workspace at the end of `path`, on `section` (none: the list). */
const settingsAt = (path: readonly string[], section?: string) =>
	pathTo(path, `/-/~settings${section === undefined ? "" : `/${section}`}?app=p4.coding.app`);

/** A page of the coding fixtures' views, signed in as the machine's owner. */
function fixturePage(viewport: Viewport) {
	return openPage(
		{
			plugins: ["test/plugins/coding-fixtures"],
			leaveOut: ["chrome", "home"],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					return { kind: "person", person: (await store.machineOwner({}, ctx)).person, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
}

describe("the settings sheet over its fixtures", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`draws every state (${form})`, async () => {
			const page = await fixturePage(viewport);
			try {
				const { browser } = page;
				for (const name of Object.keys(settingsFixtures)) {
					await page.open(`/?view=settings&fixture=${name}`);
					await browser.wait(shows(`[data-fixture-page="settings:${name}"]`));
					await browser.wait(shows(`[data-coding-settings-form="${viewport.phone ? "phone" : "desktop"}"]`));
				}
				// A place: its entries, then a pick asks the model to show it (in place on a desktop, a step on a phone).
				await page.open("/?view=settings&fixture=place");
				await browser.wait(shows("[data-coding-settings-entry='p4.tools.tools']"));
				await browser.click("[data-coding-settings-entry='p4.tools.tools']");
				assert.deepEqual(await browser.evaluate("window.calls.map((call) => [call.act, ...call.args])"), [
					["open", "p4.tools.tools", viewport.phone ? "push" : "replace"],
				]);
				if (!viewport.phone) {
					// The desktop shows the first section with none named: Model and folder, pi's own Defaults editable.
					await browser.wait(
						shows("[data-coding-settings-section='p4.sessions.defaults'] [data-coding-override-from='here']"),
					);
				}
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});

describe("the settings sheet in the app", { skip: BROWSER_SKIP }, () => {
	it("lists the built-in plugins' sections at the levels each names: the root, a place, a session (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const entries = (level: string) =>
				`[...document.querySelectorAll("[data-coding-settings='${level}'] [data-coding-settings-entry]")].map((e) => e.dataset.codingSettingsEntry).join()`;
			const prompt = "p4.prompt.instructions,p4.prompt.agents-files";
			const all = `p4.sessions.defaults,p4.tools.tools,p4.providers.providers,p4.environments.machines,${prompt}`;
			const own = "p4.coding.other,p4.coding.from-above,p4.coding.people,p4.coding.you";
			await w.page.open(settingsAt([w.pi]));
			await browser.wait(`${entries(w.pi)} === "${all},${own}"`);
			await w.page.open(settingsAt([w.pi, w.p3]));
			await browser.wait(`${entries(w.p3)} === "${all},${own}"`);
			await w.page.open(settingsAt([w.pi, w.p3, w.deployFix]));
			await browser.wait(`${entries(w.deployFix)} === "p4.sessions.defaults,p4.tools.tools,${prompt},${own}"`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a desktop's section picks replace the address, Back closes it, ✕ replaces it with the main piece (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const start = w.at([w.pi, w.p3]);
			await w.page.open(start);
			await browser.wait(shows("[data-coding-settings-gear]"));
			await browser.click("[data-coding-settings-gear]");
			await browser.wait(shows(`[data-coding-settings='${w.p3}'][data-coding-settings-form='desktop']`));
			assert.equal(await browser.evaluate(HERE), settingsAt([w.pi, w.p3]));
			// The focus stays drawn behind the modal.
			assert.equal(await browser.evaluate(shows(`[data-coding-project='${w.p3}']`)), true);
			const index = (await browser.history()).index;
			await browser.click("[data-coding-settings-entry='p4.tools.tools']");
			await browser.wait(`${HERE} === ${JSON.stringify(settingsAt([w.pi, w.p3], "p4.tools.tools"))}`);
			await browser.click("[data-coding-settings-entry='p4.coding.you']");
			await browser.wait(`${HERE} === ${JSON.stringify(settingsAt([w.pi, w.p3], "p4.coding.you"))}`);
			assert.equal((await browser.history()).index, index);
			await browser.back();
			await browser.wait(none("[data-coding-settings]"));
			assert.equal(await browser.evaluate(HERE), start);
			// ✕ replaces the address with the main piece: no step.
			await browser.click("[data-coding-settings-gear]");
			await browser.wait(shows("[data-coding-settings-close]"));
			const opened = (await browser.history()).index;
			await browser.click("[data-coding-settings-close]");
			await browser.wait(none("[data-coding-settings]"));
			assert.equal(await browser.evaluate(HERE), start);
			assert.equal((await browser.history()).index, opened);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a phone's list pushes a section: Back to the list, Back again closes; ‹ replaces with the list (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			const start = w.at([w.pi, w.p3]);
			await w.page.open(start);
			await browser.wait(shows("[data-coding-settings-gear]"));
			await browser.click("[data-coding-settings-gear]");
			await browser.wait(shows(`[data-coding-settings='${w.p3}'][data-coding-settings-form='phone']`));
			await browser.wait(shows("[data-coding-settings-entry='p4.tools.tools'] [data-coding-settings-summary]"));
			await browser.click("[data-coding-settings-entry='p4.tools.tools']");
			await browser.wait(`${HERE} === ${JSON.stringify(settingsAt([w.pi, w.p3], "p4.tools.tools"))}`);
			await browser.wait(shows("[data-coding-settings-section='p4.tools.tools']"));
			await browser.back();
			await browser.wait(`${HERE} === ${JSON.stringify(settingsAt([w.pi, w.p3]))}`);
			await browser.wait(shows("[data-coding-settings-entry='p4.tools.tools']"));
			await browser.back();
			await browser.wait(none("[data-coding-settings]"));
			assert.equal(await browser.evaluate(HERE), start);
			// ‹ replaces the section's address with the list.
			await w.page.open(settingsAt([w.pi, w.p3], "p4.coding.people"));
			await browser.wait(shows("[data-coding-settings-back]"));
			const index = (await browser.history()).index;
			await browser.click("[data-coding-settings-back]");
			await browser.wait(`${HERE} === ${JSON.stringify(settingsAt([w.pi, w.p3]))}`);
			assert.equal((await browser.history()).index, index);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("replaces an unknown section with the list in place; a phone's section address shows it in the modal (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(settingsAt([w.pi, w.p3], "acme.gone.section"));
			await browser.wait(`${HERE} === ${JSON.stringify(settingsAt([w.pi, w.p3]))}`);
			await w.page.open(settingsAt([w.pi, w.p3], "p4.tools.tools"));
			await browser.wait(
				shows("[data-coding-settings-form='desktop'] [data-coding-settings-section='p4.tools.tools']"),
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`changes the coding tools here, bash off, and uses the ones above again; the add sheet closes first on Back (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const tools = settingsAt([w.pi, w.p3], "p4.tools.tools");
				await w.page.open(tools);
				const section = "[data-coding-settings-section='p4.tools.tools']";
				await browser.wait(shows(`${section} [data-coding-override-from='above']`));
				await browser.wait(shows(`${section} [data-coding-section-action='change-here']`));
				// The add sheet opened inside closes first on Back, the section staying.
				await browser.click(`${section} [data-coding-section-action='change-here']`);
				await browser.wait(shows("[data-things-add-thing]"));
				await browser.back();
				await browser.wait(none("[data-things-add-thing]"));
				assert.equal(await browser.evaluate(HERE), tools);
				// Change here: the form starts from Pi's switches; bash off, made.
				await browser.click(`${section} [data-coding-section-action='change-here']`);
				await browser.wait(shows(`[data-things-add-thing] [data-tools-switch='bash']`));
				await browser.click(`[data-things-add-thing] [data-tools-switch='bash']`);
				await browser.wait(shows("[data-things-add-thing] [data-tools-make-next]:not([disabled])"));
				await browser.click("[data-things-add-thing] [data-tools-make-next]");
				await browser.wait(shows(`${section} [data-coding-override-from='here']`));
				const made = await w.store(async (store, ctx) => {
					const { items } = await store.places.here.page({ workspace: w.p3 }, 20, ctx);
					return items.filter((row) => row.kind === CodingToolsKind.name).map((row) => row.thing);
				});
				assert.equal(made.length, 1);
				// Use the one above again: a confirm, then Pi's applies again. Clicked once the section has settled: the one
				// here's part, drawn once it loads, moves the button down.
				await browser.wait(shows(`${section} [data-coding-override-from='here'] [data-tools-switch='bash']`));
				await browser.settled(section);
				await browser.click(`${section} [data-coding-section-action='use-above']`);
				await browser.wait(shows("[data-coding-confirm-yes]"));
				await browser.click("[data-coding-confirm-yes]");
				await browser.wait(shows(`${section} [data-coding-override-from='above']`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
