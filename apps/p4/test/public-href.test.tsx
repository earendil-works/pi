// `usePublicHref` (`src/things/public-href.ts`) on page stand-ins: `undefined` until `PublicOrigin` answered, then a
// function making a link's `href` absolute: a path after the Pi's public base (a relay's page of the Pi keeps its own
// path), at the page's own origin where the answer is `null`; an absolute `href` (a framing host's link base) as it is,
// either way.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PublicOrigin } from "@earendil-works/p4/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { usePublicHref } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";

/** A link of the page's own, and one a framing host's link base made absolute. */
const PATH = "/at/w/child";
const FRAMED = "https://shell.example/pi/at/w/child";

/** Draws what `usePublicHref` answers: `none` while `undefined`, else both links made absolute, a space between. */
function Probe() {
	const publicHref = usePublicHref();
	return <output data-public-href={publicHref === undefined ? "none" : `${publicHref(PATH)} ${publicHref(FRAMED)}`} />;
}

/** What the probe draws now. */
function shown(): string | null {
	return document.querySelector("[data-public-href]")?.getAttribute("data-public-href") ?? null;
}

describe("usePublicHref", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		const done = page;
		page = undefined;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	it("answers nothing until the public base answered, then a path after that base", async () => {
		// A relay's page of the Pi, under a path: the path goes after it, never in its place.
		const origin = "https://relay.test/pi/example/server";
		page = await pageStandIns({ publicOrigin: origin }, context);
		page.frames.gate(PublicOrigin.name);
		page.render(<Probe />);
		await waitFor(() =>
			assert.ok(
				page!.frames.held().some((frame) => frame.kind === "hold" && frame.contract === PublicOrigin.name),
				"the public origin's hold held back",
			),
		);
		assert.equal(shown(), "none", "nothing before the public origin answered");
		page.frames.release();
		await waitFor(() => assert.equal(shown(), `${origin}${PATH} ${FRAMED}`));
	});

	it("makes a path the page's own address where the Pi names no public origin", async () => {
		page = await pageStandIns({}, context);
		page.render(<Probe />);
		await waitFor(() => assert.equal(shown(), `${location.origin}${PATH} ${FRAMED}`));
	});
});
