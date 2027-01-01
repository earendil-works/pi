// How long ago (`time-ago.tsx`) in a page: under a minute it reads "now", never "0m"; a time shown after every
// shown time went (no clock running) reads the time now from its first frame, never the minute the clock last ran.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { epochOf } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect, useRef } from "react";
import { TimeAgo } from "../contract.web.ts";
import { TimeAgoView } from "../time-ago.tsx";

/** The first frame's words, kept as it is painted (a layout effect runs before the clock subscribes). */
const painted: string[] = [];

/** `TimeAgo` half an hour back, its first painted words kept. */
function FirstFrame() {
	const span = useRef<HTMLSpanElement>(null);
	useLayoutEffect(() => {
		painted.push(span.current?.textContent ?? "");
	}, []);
	return (
		<span ref={span}>
			<TimeAgo at={epochOf(Date.now() - 30 * 60_000)} />
		</span>
	);
}

describe("how long ago", () => {
	it("reads now under a minute, a count from a minute on", async () => {
		const page = await componentPage({ builtIns: [], components: [componentOf(TimeAgo, TimeAgoView)] });
		const { screen } = page;
		page.render(
			<>
				<TimeAgo at={epochOf(Date.now())} data-testid="just" />
				<TimeAgo at={epochOf(Date.now() - 5 * 60_000)} data-testid="minutes" />
			</>,
		);
		await waitFor(() => assert.equal(screen.getByTestId("just").textContent, "now"));
		// Five minutes, to the minute the clock reads (4 or 5).
		const minutes = screen.getByTestId("minutes").textContent ?? "";
		assert.ok(/^[45]\s?m$/.test(minutes), minutes);
	});

	// Page audit round 2 (sessions-subagents-2 S1): with no clock running, the first frame read the time it last ran.
	it("reads the time now in its first frame after a quiet spell", async (t) => {
		const page = await componentPage({ builtIns: [], components: [componentOf(TimeAgo, TimeAgoView)] });
		// Run the clock and let the last subscriber go before moving the time ahead two hours.
		page.render(<TimeAgo at={epochOf(Date.now())} data-testid="just" />);
		await page.screen.findByTestId("just");
		await page.loaded();
		page.render(null);
		await page.loaded();
		assert.ok(page.screen.queryByTestId("just") === null);
		const later = Date.now() + 2 * 60 * 60_000;
		t.mock.method(Date, "now", () => later);
		page.render(<FirstFrame />);
		// StrictMode replays the mount. It is the first paint, not the replay's, that counts.
		await waitFor(() => assert.equal(painted.length, 2));
		// Half an hour, to the minute the clock reads (29 or 30), never the two hours back it last ran.
		assert.ok(/^(29|30)/.test(painted[0]!), painted[0]);
	});
});
