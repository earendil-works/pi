// The steps of Home's Radius card put off (`setup-later.ts`) on page stand-ins: a stored page slot of the radius
// plugin, a part per step, per person on this device, so a step put off stays so across a remount (as a plugin reload
// remounts the card: from page state, its record gone) and a page load (a new page on the old one's storage), the other
// step not; the raw keys the steps had before are ignored.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { anna, Known, openedAsAnna, remount, storageNow } from "../../../test/slot-pages.tsx";
import { useLater } from "../setup-later.ts";

/** Anna's record of signing in put off, as the base names it. */
const RECORD = `pi.page-slot:${anna}:pi.radius.later:signIn`;

/** Both steps as they show, once the page knows its person; `mount` marks which mount. */
function Steps({ mount }: { readonly mount: number }) {
	return (
		<Known>
			<Shown mount={mount} />
		</Known>
	);
}

/** Both steps as they show; a button puts off signing in. */
function Shown({ mount }: { readonly mount: number }) {
	const [signIn, setSignIn] = useLater("signIn");
	const [remote] = useLater("remote");
	return (
		<button data-later={`${signIn} ${remote}`} data-mount={mount} onClick={() => setSignIn(true)} type="button">
			Not now
		</button>
	);
}

/** Whether each step is put off, as shown: signing in, then remote access. */
const shown = () => document.querySelector<HTMLElement>("[data-later]")?.dataset.later;

describe("the steps put off", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("survive a remount from page state and a page load from storage, each step its own", async () => {
		page = await openedAsAnna();
		page.render(<Steps mount={1} />);
		await waitFor(() => assert.equal(shown(), "false false"));
		await page.user.click(document.querySelector<HTMLElement>("[data-later]")!);
		await waitFor(() => assert.equal(JSON.parse(localStorage.getItem(RECORD) ?? "null")?.value, true));
		const kept = storageNow();
		// The record gone: what the remount shows comes from page state.
		localStorage.removeItem(RECORD);
		await remount(page, <Steps mount={2} />, "[data-mount='2']");
		assert.equal(shown(), "true false", "a remount finds it");
		assert.deepEqual(page.errors, []);
		await page.close(context);
		page = await openedAsAnna(kept);
		page.render(<Steps mount={3} />);
		await waitFor(() => assert.ok(document.querySelector("[data-mount='3']") !== null));
		assert.equal(shown(), "true false", "a page load reads it back");
		assert.deepEqual(page.errors, []);
	});

	it("ignores the raw keys the steps had before", async () => {
		page = await openedAsAnna({ "pi.radius.later-sign-in": "1", "pi.radius.later-remote": "1" });
		page.render(<Steps mount={1} />);
		await waitFor(() => assert.ok(document.querySelector("[data-mount='1']") !== null));
		assert.equal(shown(), "false false");
		assert.deepEqual(page.errors, []);
	});
});
