// Page stand-in cases whose view crashes (React reports an error): each Testing Library wait fails at once, naming the
// error, instead of waiting out its case's timeout, unless the page expects errors (`test/timed-out.test.ts` runs this file under a
// `node --import @earendil-works/pi-roam/v1/testing/page --test` of its own). Each case's timeout is far above what it takes:
// one that waits it out shows the wait didn't fail.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useEffect, useState } from "react";

/** Long enough that a wait that waits it out is no wait that failed at once. */
const LONG = { timeout: 60_000 };

it("fails its wait at once after its page's first render threw", LONG, async (t) => {
	const page = await pageStandIns({}, BACKGROUND_CONTEXT);
	t.after(() => page.close(BACKGROUND_CONTEXT));
	page.render(<Thrower />);
	await waitFor(() => assert.ok(document.querySelector("[data-never]") !== null, "never drawn"));
});

it("fails its wait at once when its page reports an error while it waits", LONG, async (t) => {
	const page = await pageStandIns({}, BACKGROUND_CONTEXT);
	t.after(() => page.close(BACKGROUND_CONTEXT));
	page.render(<ThrowsLater />);
	await waitFor(() => assert.ok(document.querySelector("[data-never]") !== null, "never drawn"));
});

it("waits on past a crash on a page that expects errors", LONG, async (t) => {
	const page = await pageStandIns({ expectErrors: "the case crashes the view on purpose" }, BACKGROUND_CONTEXT);
	t.after(() => page.close(BACKGROUND_CONTEXT));
	page.render(<ThrowsLater />);
	await waitFor(() => assert.ok(page.errors.length > 0, "the crash reported"));
	await waitFor(() => assert.ok(document.querySelector("[data-whole]") === null, "the view gone"));
});

it("runs after a case whose wait failed at once", () => {
	assert.ok(true);
});

describe("a page opened before each case", () => {
	let page: PageStandIns;
	beforeEach(async () => {
		page = await pageStandIns({}, BACKGROUND_CONTEXT);
	});
	afterEach(() => page.close(BACKGROUND_CONTEXT));

	it("fails its wait at once after the render it asked threw", LONG, async () => {
		page.render(<Thrower />);
		await page.screen.findByText("never drawn");
	});
});

/** A component whose render throws. */
function Thrower(): never {
	throw new Error("the render threw");
}

/** A component whose render throws once a timer after its mount fired: while the case waits. */
function ThrowsLater(): React.ReactNode {
	const [broken, setBroken] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setBroken(true), 0);
		return () => clearTimeout(timer);
	}, []);
	if (broken) throw new Error("the later render threw");
	return <p data-whole="">whole</p>;
}
