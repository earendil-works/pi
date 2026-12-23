// The steps view at rest, for the component tests that press one step after another in it.

import { waitFor } from "@testing-library/dom";

/** Waits until what a press opened in the steps view stands: while a part grows, what is below it moves under a press. */
export async function stepsStand(): Promise<void> {
	await waitFor(() => {
		const steps = document.querySelector("[data-transcript-steps]");
		const growing = steps?.getAnimations({ subtree: true }).filter(({ effect }) => {
			// A running call's mark turns for good.
			return effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY;
		});
		if (growing?.length !== 0) throw new Error(`the steps view ${steps === null ? "isn't there" : "still moves"}`);
	});
}
