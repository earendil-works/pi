// The counter's view in a page of a real browser on a real Pi (`componentPage`): the page draws the counter at its
// address with its count live; +1 counts; with Read alone there is no +1, and with no role left the counter is not
// available; a refused +1 says why. Needs Chrome or Chromium (`CHROMIUM_BIN` names one it doesn't find by itself). Run with
// `node --import @earendil-works/pi-roam/v1/testing/register --test --test-force-exit "test/*.test.tsx"`.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { CounterKind, CounterView } from "../contract.ts";

it("counts with Write, shows the count with Read alone, and is gone without a role", async () => {
	const page = await componentPage({ as: "participant" });
	const counter = await page.make(CounterKind, { name: "Visits" });
	page.show(counter, CounterView);
	await page.user.click(await page.screen.findByRole("button", { name: "+1" }));
	await page.screen.findByText("1");
	// What the person may do changes live: a Viewer sees the count, no +1.
	await page.setRole("viewer");
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "+1" }) === null));
	await page.screen.findByText("1");
	await page.setRole("none");
	await waitFor(() => assert.ok(page.screen.queryByText("1") === null));
});

it("says why +1 was refused, on the kit's error line", async () => {
	const page = await componentPage({ as: "participant" });
	page.show(await page.make(CounterKind), CounterView);
	const button = await page.screen.findByRole("button", { name: "+1" });
	page.calls.refuse(CounterKind, "increment", new Error("The counter is full."));
	await page.user.click(button);
	await waitFor(() =>
		assert.match(
			document.querySelector("[data-error-line]")?.textContent ?? "",
			/The counter is full\./,
			"its words",
		),
	);
	assert.equal(document.querySelector("[data-counter-count]")?.textContent, "0", "nothing counted");
});
