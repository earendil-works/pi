// The first file of a grouped run of page stand-ins (`test/timed-out.test.ts` runs it and `grouped-next.tsx` under one
// `node --import @earendil-works/pi-roam/v1/testing/page --test --test-isolation=none`, as the runner groups them): A times
// out in a wait for what the next file draws, B times out before a wait it begins once the next file lets it go on, C
// passes leaving a wait it didn't await. None of them may go on into the next file's cases (`grouped-next.tsx`).

import assert from "node:assert/strict";
import { it } from "node:test";
import { waitFor } from "@testing-library/dom";
import { grouped } from "./grouped.ts";

it("A times out in a wait for what the next file draws", { timeout: 1_000 }, async () => {
	await waitFor(() => assert.ok(document.querySelector("[data-next]") !== null, "the next file's element"));
	grouped.went.push("A");
});

it("B times out before a wait it begins after its timeout", { timeout: 1_000 }, async () => {
	await new Promise<void>((resolve) => {
		grouped.letB = resolve;
	});
	await waitFor(() => assert.ok(document.querySelector("[data-next]") !== null, "the next file's element"));
	grouped.went.push("B");
});

it("C passes leaving a wait it didn't await", () => {
	grouped.left = waitFor(() =>
		assert.ok(document.querySelector("[data-next]") !== null, "the next file's element"),
	).then(
		() => "answered",
		(error: unknown) => (error instanceof Error ? error.message : String(error)),
	);
});
