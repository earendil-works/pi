// `usePublicHref` (`src/things/public-href.ts`) in a page: `undefined` until `PublicBase` answered, then a
// function making a link's `href` absolute: a path after the Pi's public base (a relay's page of the Pi keeps its own
// path), at the page's own origin where the answer is `null`; an absolute `href` (a framing host's link base) as it is,
// either way.
// roam-test: plugins test/plugins/relay-address

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PublicBase } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { usePublicHref } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { RelayAddress } from "./plugins/relay-address/contract.ts";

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
	it("answers nothing until the public base answered, then a path after that base", async () => {
		// A relay's page of the Pi, under a path: the path goes after it, never in its place.
		const origin = "https://relay.test/pi/example/server";
		const page = await componentPage({ builtIns: [] });
		const relay = await page.host.get(RelayAddress, {}, context);
		await relay.turn({ on: true, base: origin }, context);
		relay.release();
		page.frames.gate(PublicBase.name);
		page.render(<Probe />);
		await waitFor(() =>
			assert.ok(
				page.frames.held().some((frame) => frame.kind === "hold" && frame.contract === PublicBase.name),
				"the public base's hold held back",
			),
		);
		assert.equal(shown(), "none", "nothing before the public base answered");
		page.frames.release();
		await waitFor(() => assert.equal(shown(), `${origin}${PATH} ${FRAMED}`));
	});

	it("makes a path the page's own address where the Pi names no public base", async () => {
		const page = await componentPage({ builtIns: [] });
		page.render(<Probe />);
		await waitFor(() => assert.equal(shown(), `${location.origin}${PATH} ${FRAMED}`));
	});
});
