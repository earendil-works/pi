// The steps of Home's Radius card put off (`setup-later.ts`) on page stand-ins: a stored page slot of the radius
// plugin, a part per step, per person on this device, so a step put off stays so across a remount (as a plugin reload
// remounts the card) and a page load (a new page on the old one's storage), the other step not; the raw keys the steps
// had before are ignored.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { useMe } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { useLater } from "../setup-later.ts";

const anna = ids.person("anna");

/** A page as Anna, its storage seeded with `storage`. */
function opened(storage: Readonly<Record<string, string>> = {}): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
			as: { person: anna, name: "Anna" },
			storage,
		},
		context,
	);
}

/** Everything in the page's storage. */
function storageNow(): Record<string, string> {
	const all: Record<string, string> = {};
	for (let index = 0; index < localStorage.length; index++) {
		const key = localStorage.key(index)!;
		all[key] = localStorage.getItem(key)!;
	}
	return all;
}

/** `children` once the page knows its person: their first render reads the stored value. */
function Known({ children }: { readonly children: ReactNode }) {
	return useMe() === undefined ? null : children;
}

/** Both steps as they show; a button puts off signing in. */
function Steps() {
	const [signIn, setSignIn] = useLater("signIn");
	const [remote] = useLater("remote");
	return (
		<button data-later={`${signIn} ${remote}`} onClick={() => setSignIn(true)} type="button">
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

	it("survive a remount and a page load, per person on this device, each step its own", async () => {
		page = await opened();
		page.render(
			<Known>
				<Steps />
			</Known>,
		);
		await waitFor(() => assert.equal(shown(), "false false"));
		await page.user.click(document.querySelector<HTMLElement>("[data-later]")!);
		await waitFor(() => assert.equal(shown(), "true false"));
		page.render(null);
		page.render(
			<Known>
				<Steps />
			</Known>,
		);
		assert.equal(shown(), "true false", "a remount finds it");
		const kept = storageNow();
		assert.deepEqual(page.errors, []);
		await page.close(context);
		page = await opened(kept);
		page.render(
			<Known>
				<Steps />
			</Known>,
		);
		await waitFor(() => assert.ok(shown() !== undefined));
		assert.equal(shown(), "true false", "a page load reads it back");
		assert.deepEqual(page.errors, []);
	});

	it("ignores the raw keys the steps had before", async () => {
		page = await opened({ "pi.radius.later-sign-in": "1", "pi.radius.later-remote": "1" });
		page.render(
			<Known>
				<Steps />
			</Known>,
		);
		await waitFor(() => assert.ok(shown() !== undefined));
		assert.equal(shown(), "false false");
		assert.deepEqual(page.errors, []);
	});
});
