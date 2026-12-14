// The site tests' shared page helpers (`test/slot-pages.tsx`): `remount` unmounts the mount drawn now and mounts the
// node given anew (two mounts, not the old one updated in place), and refuses to run with no mount drawn.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect } from "react";
import { openedAsAnna, remount } from "./slot-pages.tsx";

/** How many times a `Reader` mounted. */
let mounts = 0;

/** A component counting its mounts, drawing `mount` as its marker. */
function Reader({ mount }: { readonly mount: number }) {
	useLayoutEffect(() => {
		mounts++;
	}, []);
	return <span data-mount={mount} />;
}

describe("remount", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
		mounts = 0;
	});

	it("unmounts the mount drawn and mounts the node anew", async () => {
		page = await openedAsAnna();
		page.render(<Reader mount={1} />);
		await waitFor(() => assert.equal(mounts, 1));
		await remount(page, <Reader mount={2} />);
		assert.equal(mounts, 2, "a second mount");
		assert.equal(document.querySelector<HTMLElement>("[data-mount]")?.dataset.mount, "2");
		assert.deepEqual(page.errors, []);
	});

	it("refuses to run with no mount drawn", async () => {
		page = await openedAsAnna();
		await assert.rejects(remount(page, <Reader mount={1} />), /a mount to remount/);
		assert.deepEqual(page.errors, []);
	});
});
