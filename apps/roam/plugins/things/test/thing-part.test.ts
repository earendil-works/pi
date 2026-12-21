// A kind's parts embedded (`thing-part.ts`): `ThingPart` finds the thing's kind where it sits (`useLocate`, the World's
// over the real store) and renders that kind's part as its plugin registered it (coding tools' Settings and a
// document's view, holding the thing as the person; the Settings part without its writes when `readOnly`); nothing for
// a part the kind doesn't have (a view id its kind's page doesn't register), a bare row, or a thing not located; `part`
// is `"Settings"`, `"Status"` or any view id (kinds declare no view ids: the page's registration is the one list).
// `KindMake` renders a kind's make step and hands its input on. Browser cases skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DocumentKind, DocumentView } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, ids, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import type { ThingPart } from "@earendil-works/pi-roam/v1/web";
import type { ComponentProps } from "react";
import { BY } from "../../../test/things/kind-server.ts";

/** The lists probe (`ThingPart` and `KindMake` on its page). */
const PLUGINS = ["test/plugins/lists-probe"];

describe("ThingPart's part, typed", () => {
	it("takes Settings, Status or any view id: a typo renders an empty part, as a wrong id does at runtime", () => {
		const parts: ComponentProps<typeof ThingPart>["part"][] = [
			"Settings",
			"Status",
			DocumentView,
			ids.view("any.view"),
			"pi.markdown-documents.other",
		];
		// @ts-expect-error a part is text
		const wrong: ComponentProps<typeof ThingPart>["part"] = 1;
		assert.deepEqual([parts.length, wrong], [5, 1]);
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
			// Coding tools' Settings part, holding them as Anna (an Editor of Team).
			const tools = await w.store((store, ctx) =>
				store.make(
					{ kind: CodingToolsKind.name, name: "Tools", workspace: w.team, by: BY, input: { disabled: [] } },
					ctx,
				),
			);
			await part(tools, "Settings");
			await browser.wait(shown);
			// Anna edits the tools: their switches flip; shown read-only, none does.
			const writes = `document.querySelector("[data-part] [data-tools-switch]:not([data-disabled])") !== null`;
			await browser.wait(writes);
			await w.probe("part", { t: tools, part: "Settings", readOnly: "" });
			await browser.wait(`${shown} && !(${writes})`);
			// A document's view.
			const plans = await w.thing("Plans", { kind: DocumentKind.name });
			await part(plans, DocumentView);
			await browser.wait(shown);
			await part(plans, "pi.markdown-documents.other");
			assert.equal(await browser.evaluate(shown), false, "a part the kind doesn't have");
			// A document Anna isn't let in on (her own None row on it): Move gives her its bare row, which has no part.
			const ledger = await w.thing("Ledger", { kind: DocumentKind.name });
			await w.role(w.party, "none", { thing: ledger });
			await w.probe("locate", { t: ledger });
			await browser.wait(`document.querySelector("[data-answer]")?.textContent.includes('"letIn":false')`);
			await part(ledger, "Settings");
			assert.equal(await browser.evaluate(shown), false, "a bare row has no part");
			await w.probe("make", { kind: ids.kind("roam-test-lists-probe.poster") });
			// The kind's make form alone (the frame around it is the add sheet's); its state reaches `onState`.
			await browser.wait(`document.querySelector("[data-make] [data-poster-make]") !== null`);
			assert.equal(await browser.evaluate(`document.querySelector("[data-poster-make]").textContent`), "Title");
			await browser.click("[data-poster-make]");
			await browser.wait(`document.querySelector("[data-ready]").textContent === '{"title":"made"}'`);
			await w.probe("make", { kind: ids.kind("pi.markdown-documents.document") });
			await browser.wait(`document.querySelector("[data-make]") !== null`);
			assert.equal(await browser.evaluate(`document.querySelector("[data-make]").children.length`), 1, "no step");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
