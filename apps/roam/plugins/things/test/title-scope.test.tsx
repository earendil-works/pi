// A thing's renamable title and its Settings face's Rename row meeting in the scope the face provides around them
// (`title-scope.ts`; the row in `thing-settings.tsx`'s Manage) in a page: the row shows only while the face's own head
// names the thing (none for a face its host names, as a session's pane does), and starts the edit of the name in that
// head; Escape ends it.
// roam-test: plugins test/plugins/hooks-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Settings } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { BellKind } from "../../../test/plugins/hooks-probe/contract.ts";

const MANAGE = ["move", "delete"] as const;

/** A bell's Settings face, titled by its host (`"host"`, no head of its own) or with its own head (`"own"`). */
function Face({ workspace, thing, titled }: { workspace: WorkspaceId; thing: ThingId; titled: "host" | "own" }) {
	return (
		<Settings
			manage={MANAGE}
			target={{ kind: "thing", workspace, thing }}
			titled={titled === "host" ? "host" : undefined}
		/>
	);
}

/** The face of Team's bell Gong for an Admin of Team, who may rename and move it, loaded. */
async function drawn(titled: "host" | "own") {
	const page = await componentPage({ as: "admin", builtIns: ["things"] });
	page.render(<Face thing={await page.make(BellKind, { name: "Gong" })} titled={titled} workspace={page.team} />);
	await page.loaded();
	return page;
}

/** The Rename row, once it shows. */
function renameRow(): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>("[data-things-rename-start]");
		assert.ok(found !== null, "the Rename row");
		return found;
	});
}

describe("a thing's Rename row starts its title's edit in place", () => {
	it("offers none where the host names the face", async () => {
		const page = await drawn("host");
		await waitFor(() => assert.ok(document.querySelector("[data-things-move-open]") !== null, "Manage drew"));
		assert.ok(document.querySelector("[data-things-rename-start]") === null, "no Rename row without a title");
		assert.deepEqual(page.errors, []);
	});

	it("starts the edit of the name in the face's own head, and Escape ends it", async () => {
		const page = await drawn("own");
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
