// A kind's parts embedded (`thing-part.ts`): `ThingPart` finds the thing's kind where it sits (`useLocate`, over the
// things fixtures) and renders that kind's part as its plugin registered it (notes' Settings and its view, holding the
// thing as the person); nothing for a part the kind doesn't have, a bare row, or a thing not located; `part` typed by
// a given kind's declared views. `KindMake` renders a kind's make step and hands its input on. Browser cases skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type LocateAnswer, NotesKind, type ThingListRow } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage } from "@earendil-works/p4/v1/testing";
import type { ThingPartProps } from "@earendil-works/p4/v1/web";
import { Fixtures } from "../../../test/plugins/things-fixtures/contract.ts";

const ANNA = { kind: "person", id: "anna", name: "Anna" } as const;
const PLUGINS = ["test/plugins/things-fixtures", "test/plugins/lists-probe"];

const row = (letIn: boolean): ThingListRow & { onlyHere: boolean } => ({
	thing: "t",
	kind: NotesKind.name,
	implements: "",
	name: "T",
	sort: "t",
	view: null,
	from: { kind: "here" },
	hidden: false,
	available: true,
	letIn,
	fixed: false,
	onlyHere: false,
});

describe("ThingPart's part, typed", () => {
	it("takes Settings or one of the kind's declared views", () => {
		const parts: ThingPartProps<typeof NotesKind>["part"][] = ["Settings", "notes.notes"];
		// @ts-expect-error a view notes doesn't declare
		const other: ThingPartProps<typeof NotesKind>["part"] = "notes.other";
		const untyped: ThingPartProps["part"] = "any.view";
		assert.deepEqual([parts.length, other, untyped], [2, "notes.other", "any.view"]);
	});
});

describe("a kind's parts on the page", { skip: BROWSER_SKIP }, () => {
	it("ThingPart renders the located kind's part; nothing for an unknown part, a bare row or no answer; KindMake its step", async () => {
		const page = await openPage({ plugins: PLUGINS, leaveOut: ["chrome"], as: ANNA, viewport: DESKTOP }, context);
		const { browser } = page;
		const locate = (answer: LocateAnswer) =>
			page.server.host.root(
				async (ctx) =>
					(await ctx.get(Fixtures, {})).locate(
						{
							list: "things.locate",
							params: { workspace: "w", thing: "t", person: "", group: "", under: "" },
							caller: "person:anna",
							answer,
						},
						ctx,
					),
				context,
			);
		const shown = `document.querySelector("[data-part]").children.length > 0`;
		try {
			await page.open("/w/w?probe=part&part=Settings");
			await browser.wait(`document.querySelector("[data-part]") !== null`);
			assert.equal(await browser.evaluate(shown), false, "not located: nothing");
			await locate({ kind: "ready", placement: "here", path: [], row: row(true) });
			// Notes' Settings part, holding the thing as Anna: there is no such notebook, so it says why.
			await browser.wait(`document.querySelector("[data-part] [role=status]") !== null`);
			await page.open("/w/w?probe=part&part=notes.notes");
			await browser.wait(`document.querySelector("[data-part] [role=status]") !== null`);
			await page.open("/w/w?probe=part&part=notes.other");
			await browser.wait(`document.querySelector("[data-part]") !== null`);
			assert.equal(await browser.evaluate(shown), false, "a part the kind doesn't have");
			await locate({ kind: "ready", placement: "here", path: [], row: row(false) });
			await page.open("/w/w?probe=part&part=Settings");
			await browser.wait(`document.querySelector("[data-part]") !== null`);
			assert.equal(await browser.evaluate(shown), false, "a bare row has no part");
			await page.open("/w/w?probe=make&kind=lists-probe.poster");
			await browser.click("[data-poster-make]");
			await browser.wait(`document.querySelector("[data-ready]").textContent === '{"title":"made"}'`);
			await page.open("/w/w?probe=make&kind=notes.notes");
			await browser.wait(`document.querySelector("[data-make]") !== null`);
			assert.equal(await browser.evaluate(`document.querySelector("[data-make]").children.length`), 1, "no step");
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
