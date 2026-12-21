// A thing's renamable title and its Settings face's Rename row meeting in the scope the face provides around them
// (`title-scope.ts`; the row in `thing-settings.tsx`'s Manage) on page stand-ins: the row shows only while the face's
// own head names the thing (none for a face its host names, as a session's pane does), and starts the edit of the name
// in that head; Escape ends it.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { Settings } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { BellKind } from "../../../test/plugins/hooks-probe/contract.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const gong = ids.thing("gong", BellKind);

/** Pi > Team, holding a bell the reader may share (so move), the reader with every tick at Team (Rename, Move). */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [
		{
			workspace: team,
			kind: ids.kind("roam-test.place"),
			name: "Team",
			things: [{ thing: gong, kind: BellKind.name, name: "Gong", ticks: ["hear"], shares: true }],
		},
	],
};

const TARGET = { kind: "thing", workspace: team, thing: gong } as const;

/** The gong's Settings face, titled by its host (`"host"`, no head of its own) or with its own head (`"own"`). */
function Face({ titled }: { readonly titled: "host" | "own" }) {
	return <Settings manage={MANAGE} target={TARGET} titled={titled === "host" ? "host" : undefined} />;
}

const MANAGE = ["move", "delete"] as const;

/** The Rename row, once it shows. */
function renameRow(): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>("[data-things-rename-start]");
		assert.ok(found !== null, "the Rename row");
		return found;
	});
}

describe("a thing's Rename row starts its title's edit in place", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("offers none where the host names the face", async () => {
		page = await pageStandIns({ tree: TREE, builtIns: ["things"] }, context);
		page.render(<Face titled="host" />);
		await waitFor(() => assert.ok(document.querySelector("[data-things-move-open]") !== null, "Manage drew"));
		assert.ok(document.querySelector("[data-things-rename-start]") === null, "no Rename row without a title");
		assert.deepEqual(page.errors, []);
	});

	it("starts the edit of the name in the face's own head, and Escape ends it", async () => {
		page = await pageStandIns({ tree: TREE, builtIns: ["things"] }, context);
		page.render(<Face titled="own" />);
		await page.user.click(await renameRow());
		const field = await waitFor(() => {
			const found = document.querySelector<HTMLInputElement>("[data-things-head] [data-things-rename]");
			assert.ok(found !== null, "the head's field");
			return found;
		});
		assert.equal(field.value, "Gong");
		assert.ok(document.activeElement === field, "the field has the focus");
		await page.user.keyboard("{Escape}");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-things-head] [data-things-rename]") === null, "the name again"),
		);
		assert.deepEqual(page.errors, []);
	});
});
