// "Edit where it lives ›" on a thing from above's Settings face (`thing-settings.tsx`, target §18 `Settings`) on page
// stand-ins (`things-stand-ins.tsx`: the things probe), at a phone's width: shown where the reader may see the thing at
// its place (present there), it opens the thing's Settings face there in one push, and Back returns to the face it left;
// a reader to whom the thing's place is inert isn't offered it, also after a change of the thing reached the face. In a
// browser (`settings-home.test.ts`): the desktop's runs, on the standing the World gives an Editor (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { useLocate } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const groceries = ids.thing("groceries", DocumentKind);

/** The link. */
const LINK = "[data-things-where-it-lives]";

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Pi (where the reader stands `atPi`) holding Groceries, not let in on; Team below, an Editor's ticks there. */
function tree(atPi: StandInPlace["ticks"]): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		ticks: atPi,
		things: [{ thing: groceries, kind: DocumentKind.name, name: "Groceries", ticks: [] }],
		children: [{ workspace: TEAM, kind: PLACE, name: "Team", ticks: ["move", "hide"] }],
	};
}

/** Marks the page `data-located` once where Groceries lives at Pi is answered. */
function Located() {
	const home = useLocate({ kind: "thing", workspace: PI, thing: groceries });
	return home.kind === "loading" ? null : <span data-located={home.kind} />;
}

describe("Edit where it lives on stand-ins (phone)", () => {
	it("opens a thing from above's Settings face where it lives in one push; Back returns", async () => {
		// An Editor in Pi too: she may see Groceries there.
		page = await thingsProbe(
			"settings-thing",
			{ t: groceries },
			{ tree: tree(["move", "hide"]), kinds: [DocumentKind], viewport: PHONE },
		);
		const face = page.history.url;
		await present("[data-things-thing-settings='above']:not([data-drawing])");
		const link = await present(LINK);
		assert.equal(link.textContent, "Edit where it lives ›", "its words");
		const moves = page.log.moves.length;
		const index = page.history.index;
		await page.user.click(link);
		const there = `/at/w/${PI}/t/${groceries}/settings`;
		await waitFor(() => assert.equal(page!.history.url, there, "its face where it lives"));
		assert.deepEqual(page.log.moves.slice(moves), [{ kind: "push", to: there }], "one step");
		assert.equal(page.history.index, index + 1, "one entry on");
		page.back();
		await waitFor(() => assert.equal(page!.history.url, face, "Back returns"));
		assert.equal(page.history.index, index, "to the entry it left");
		await present(LINK);
	});

	it("isn't offered where the reader may not see the thing's place", async () => {
		// An Editor of Team only: Pi is inert to her.
		page = await thingsProbe(
			"settings-thing",
			{ t: groceries },
			{ tree: tree("inert"), kinds: [DocumentKind], viewport: PHONE, beside: <Located /> },
		);
		await present(`[data-things-hide="${groceries}"]`);
		// Where Groceries lives, as the face asks it (the same reference): the link's absence is its answer's.
		await present("[data-located]");
		page.behavior.rename(groceries, "Groceries 2");
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-things-head] [data-things-name]")?.textContent,
				"Groceries 2",
				"the change reached the face",
			),
		);
		assert.ok(document.querySelector(LINK) === null, "no link");
	});
});
