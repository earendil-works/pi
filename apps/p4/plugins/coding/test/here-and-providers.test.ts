// Here and Model providers on the coding app's settings screens (ERNDL-1279; target §20, "Flat settings screens"): the
// things here with their Settings parts; each section's Add opens the add dialog (Here's over everything, Model
// providers' over the interface), offered only with Make or Link; a provider hidden at the level is not listed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, NotesKind } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, testModelProvider } from "@earendil-works/p4/v1/testing";
import { anna, drawn, held, settingsAt, shown } from "./settings-world.ts";
import { BY, codingWorld } from "./world.ts";

describe("Here and Model providers", { skip: BROWSER_SKIP }, () => {
	it("a provider hidden at the level is not listed as reaching it (desktop; Opus S1)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const provider = await testModelProvider(w.page.server, { workspace: w.coding, by: anna(w) }, context);
			await w.page.open(settingsAt([w.pi, w.coding, w.p3]));
			await browser.wait(`${drawn(w.p3)} && ${shown(`[data-coding-provider="${provider}"]`)}`);
			await browser.click(`[data-coding-hide="${provider}"]`);
			await browser.wait(`!document.querySelector('[data-coding-provider="${provider}"]')`);
			assert.equal(await browser.evaluate(shown(`[data-coding-hide="${provider}"][data-unchecked]`)), true);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("Here lists the things here with their Settings parts; Here's and Model providers' Add open the add dialog (desktop; Opus S2)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const provider = await testModelProvider(w.page.server, { workspace: w.coding, by: anna(w) }, context);
			const note = await w.store((store, ctx) =>
				store.make({ kind: NotesKind.name, workspace: w.p3, name: "Plan", input: {}, by: BY }, ctx),
			);
			await w.page.open(settingsAt([w.pi, w.coding, w.p3]));
			await browser.wait(drawn(w.p3));
			await browser.wait(`document.querySelector('[data-coding-here="${note}"]')?.children.length > 1`);
			await browser.wait(
				`document.querySelector('[data-coding-provider="${provider}"] [data-things-from]')?.textContent === "from Coding"`,
			);
			await browser.click(`[data-coding-add="here"]`);
			await browser.wait(shown(`[data-things-add-thing][data-things-held] [data-things-make="${NotesKind.name}"]`));
			await browser.back();
			await browser.wait(`!document.querySelector("[data-things-add-thing]")`);
			await browser.click(`[data-coding-add="provider"]`);
			await browser.wait(
				shown(`[data-things-add-thing][data-things-held] [data-things-interface="p4.providers.model-provider"]`),
			);
			assert.equal(
				await browser.evaluate(shown(`[data-things-add-thing] [data-things-make="${NotesKind.name}"]`)),
				false,
			);
			await browser.back();
			await browser.wait(`!document.querySelector("[data-things-add-thing]")`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a Participant, who may make nothing, gets no Add in Here or Model providers (desktop; Opus S2)", async () => {
		const w = await codingWorld(DESKTOP, "light", "member");
		try {
			const { browser } = w.page;
			const leo = { kind: "person", person: w.page.as.person } as const;
			const role = (given: "participant" | "editor") =>
				w.store((store, ctx) =>
					store.setRole({ workspace: w.p3, party: leo, role: given, source: BY, by: BY }, ctx),
				);
			await role("participant");
			await w.page.open(settingsAt([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(drawn(w.deployFix));
			assert.equal(await browser.evaluate(shown("[data-coding-add]")), false);
			// An Editor of p3 makes notes and model providers there: both Adds.
			await role("editor");
			await w.page.open(settingsAt([w.pi, w.coding, w.p3]));
			await browser.wait(shown(`${held(w.p3)} [data-coding-add="here"]`));
			await browser.wait(shown(`[data-coding-add="provider"]`));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
