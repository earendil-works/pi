// How long ago (`time-ago.ts`) on page stand-ins: under a minute it reads "now", never "0m"; a time shown after every
// shown time went (no clock running) reads the time now from its first frame, never the minute the clock last ran.

import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, epochOf } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect, useRef } from "react";
import { TimeAgo } from "../time-ago.ts";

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
	let page: PageStandIns | undefined;
	afterEach(async () => {
		mock.timers.reset();
		await page?.close(context);
	});

	it("reads now under a minute, a count from a minute on", async () => {
		page = await pageStandIns(
			{ tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" } },
			context,
		);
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
	it("reads the time now in its first frame after a quiet spell", async () => {
		page = await pageStandIns(
			{ tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" } },
			context,
		);
		// Two hours later, nothing shown meanwhile.
		mock.timers.enable({ apis: ["Date"], now: Date.now() + 2 * 60 * 60_000 });
		page.render(<FirstFrame />);
		await waitFor(() => assert.equal(painted.length, 1));
		// Half an hour, to the minute the clock reads (29 or 30), never the two hours back it last ran.
		assert.ok(/^(29|30)/.test(painted[0]!), painted[0]);
	});
});
