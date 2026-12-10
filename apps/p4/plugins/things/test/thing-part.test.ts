// A kind's parts embedded (`thing-part.ts`): `ThingPart` finds the thing's kind where it sits (`useLocate`, the World's
// over the real store) and renders that kind's part as its plugin registered it (notes' Settings and its view, holding
// the thing as the person; the Settings part without its writes when `readOnly`); nothing for a part the kind doesn't
// have, a bare row, or a thing not located; `part` typed by a given kind's declared views. `KindMake` renders a kind's
// make step and hands its input on. Browser cases skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NotesKind } from "@earendil-works/p4/v1/notes";
import { BROWSER_SKIP, ids } from "@earendil-works/p4/v1/testing";
import type { ThingPartProps } from "@earendil-works/p4/v1/web";
import { notesPlugin } from "../../notes/plugin.ts";
import { pageWorld } from "./page-world.ts";

/** The lists probe (`ThingPart` and `KindMake` on its page). */
const PLUGINS = ["test/plugins/lists-probe"];

describe("ThingPart's part, typed", () => {
	it("takes Settings or one of the kind's declared views", () => {
		const parts: ThingPartProps<typeof NotesKind>["part"][] = ["Settings", notesPlugin.view("notes")];
		// @ts-expect-error a view notes doesn't declare
		const other: ThingPartProps<typeof NotesKind>["part"] = "notes.other";
		const untyped: ThingPartProps["part"] = ids.view("any.view");
		assert.deepEqual([parts.length, other, untyped], [2, "notes.other", "any.view"]);
	});
});

describe("a kind's parts on the page", { skip: BROWSER_SKIP }, () => {
	it("ThingPart renders the located kind's part (read-only when asked); nothing for an unknown part, a bare row or no answer; KindMake its step", async () => {
		const w = await pageWorld({ plugins: PLUGINS });
		const { browser } = w.page;
		const shown = `document.querySelector("[data-part]").children.length > 0`;
		const part = async (t: string, name: string) => {
			await w.probe("part", { t, part: name });
			await browser.wait(`document.querySelector("[data-part]") !== null`);
		};
		try {
			await part("none", "Settings");
			assert.equal(await browser.evaluate(shown), false, "not located: nothing");
			// Notes' Settings part and its view, holding the notebook as Anna.
			const plans = await w.thing("Plans");
			await part(plans, "Settings");
			await browser.wait(shown);
			// Anna writes the notebook: its order is a dropdown; shown read-only, the order as text.
			const writes = `document.querySelector("[data-part] button") !== null`;
			await browser.wait(writes);
			await w.probe("part", { t: plans, part: "Settings", readOnly: "" });
			await browser.wait(`${shown} && !(${writes})`);
			await part(plans, "pi.notes.notes");
			await browser.wait(shown);
			await part(plans, "notes.other");
			assert.equal(await browser.evaluate(shown), false, "a part the kind doesn't have");
			// A notebook Anna isn't let in on (her own None row on it): Move gives her its bare row, which has no part.
			const ledger = await w.thing("Ledger");
			await w.role(w.party, "none", { thing: ledger });
			await w.probe("locate", { t: ledger });
			await browser.wait(`document.querySelector("[data-answer]")?.textContent.includes('"letIn":false')`);
			await part(ledger, "Settings");
			assert.equal(await browser.evaluate(shown), false, "a bare row has no part");
			await w.probe("make", { kind: ids.kind("p4-test-lists-probe.poster") });
			// The kind's make form alone (the frame around it is the add sheet's); its state reaches `onState`.
			await browser.wait(`document.querySelector("[data-make] [data-poster-make]") !== null`);
			assert.equal(await browser.evaluate(`document.querySelector("[data-poster-make]").textContent`), "Title");
			await browser.click("[data-poster-make]");
			await browser.wait(`document.querySelector("[data-ready]").textContent === '{"title":"made"}'`);
			await w.probe("make", { kind: ids.kind("pi.notes.notes") });
			await browser.wait(`document.querySelector("[data-make]") !== null`);
			assert.equal(await browser.evaluate(`document.querySelector("[data-make]").children.length`), 1, "no step");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
