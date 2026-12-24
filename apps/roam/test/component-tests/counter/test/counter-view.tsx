// The counter's view in a real page on a real Pi: +1 counts for those with Write; with Read alone there is no +1; a
// refused +1 says why. Run with `npm run test:page`.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { CounterKind, CounterView } from "../contract.ts";

it("counts with Write, and shows the count alone with Read", async () => {
	const page = await componentPage({ as: "participant" });
	const counter = await page.make(CounterKind, { name: "Visits" });
	page.show(counter, CounterView);
	await page.user.click(await page.screen.findByRole("button", { name: "+1" }));
	await page.screen.findByText("1");
	await page.setRole("viewer");
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "+1" }) === null));
	await page.screen.findByText("1");
});

it("says why a +1 was refused", async () => {
	const page = await componentPage({ as: "participant" });
	const counter = await page.make(CounterKind);
	page.show(counter, CounterView);
	const call = page.calls.hold(CounterKind, "increment");
	await page.user.click(await page.screen.findByRole("button", { name: "+1" }));
	await call.made;
	await page.screen.findByRole("button", { name: "+1", busy: true });
	call.refuse(new Error("The counter is full."));
	await waitFor(() => assert.ok(document.querySelector("[data-error-line]") !== null, "the refusal's line"));
	assert.equal(document.querySelector("[data-counter-count]")?.textContent, "0", "nothing counted");
});
