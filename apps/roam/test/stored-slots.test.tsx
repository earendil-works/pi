// The site tests' shared page helpers (`test/stored-slots.tsx`): `remount` unmounts the mount drawn now and mounts the
// node given anew (two mounts, not the old one updated in place), and refuses to run with no mount drawn.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect, useState } from "react";
import { remount, storedPage } from "./stored-slots.tsx";

/** Each `Reader` mounted: one entry per mount, which StrictMode's replayed mount doesn't add to. */
const mounted = new Set<object>();

/** A component noting its mount, drawing `mount` as its marker. */
function Reader({ mount }: { readonly mount: number }) {
	const [self] = useState(() => ({}));
	useLayoutEffect(() => {
		mounted.add(self);
	}, [self]);
	return <span data-mount={mount} />;
}

describe("remount", () => {
	it("unmounts the mount drawn and mounts the node anew", async () => {
		const page = await storedPage();
		page.render(<Reader mount={1} />);
		await waitFor(() => assert.equal(mounted.size, 1));
		await remount(page, <Reader mount={2} />);
		assert.equal(mounted.size, 2, "a second mount");
		assert.equal(document.querySelector<HTMLElement>("[data-mount]")?.dataset.mount, "2");
	});

	it("refuses to run with no mount drawn", async () => {
		const page = await storedPage();
		await assert.rejects(remount(page, <Reader mount={1} />), /a mount to remount/);
	});
});
