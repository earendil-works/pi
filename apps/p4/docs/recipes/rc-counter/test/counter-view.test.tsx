// The counter's view on page stand-ins (`/v1/testing/page`): the page draws the counter at its address through the real
// page host (the things plugin's `PageView`, the counter's page facet), its count live; +1 counts; with Read alone there
// is no +1, and with no tick left the counter is not available; a refused +1 says why on the kit's error line. Run with
// `node --import @earendil-works/p4/v1/testing/page --test ./test/counter-view.test.tsx` (the `.tsx`: page stand-ins'
// tests).
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, invalid } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { CounterKind, CounterView } from "../contract.ts";
import counterWeb from "../web.tsx";

const pi = ids.workspace("pi");
/** A refusal's words, as a server sends them. */
const FULL = { namespace: "acme.counter", key: "full", params: [] };
const counter = ids.thing("c1", CounterKind);

/** The page: what its address shows, drawn by the page host (as the chrome's frame draws it). */
function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
/** Whether the stand-in refuses +1 (as a server at a limit would). */
let refusing = false;
beforeEach(async () => {
	refusing = false;
	// The count the stand-in shows: the test sets it, as the counter's server would.
	const count = standInValue<number>(0);
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: counter, kind: CounterKind.name, name: "Visits", ticks: ["read", "write"] }],
			},
			// The counter's server, as the test plays it: the count, and +1 adding one.
			serve: [
				standIn(CounterKind, ({ self }) => ({
					count: () => count.watch(self),
					increment: async () => {
						if (refusing) throw invalid("args", "counter: full", { message: FULL });
						count.set(count.value + 1);
						return null;
					},
				})),
			],
			builtIns: ["things"],
			facets: [{ name: "rc-counter", facet: counterWeb }],
			address: `/w/${pi}/t/${counter}?view=${CounterView}`,
		},
		context,
	);
	page.render(<Page />);
});
afterEach(() => page.close(context));

it("counts with Write, shows the count with Read alone, and is gone without a tick", async () => {
	await page.user.click(await page.screen.findByRole("button", { name: "+1" }));
	await page.screen.findByText("1");
	// The grant changes live: Read alone draws the count, no +1.
	page.behavior.setTicks(counter, ["read"]);
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "+1" }) === null));
	page.behavior.setTicks(counter, []);
	await waitFor(() => assert.ok(page.screen.queryByText("1") === null));
	assert.deepEqual(page.errors, []);
});

// Page audit round 2 (recipes P5): a hand-made `<Text role="alert">` instead of the kit's `ErrorLine`.
it("says why +1 was refused, on the kit's error line", async () => {
	refusing = true;
	await page.user.click(await page.screen.findByRole("button", { name: "+1" }));
	await waitFor(() => assert.ok(document.querySelector("[data-error-line]") !== null, "the refusal's line"));
	assert.equal(document.querySelector("[data-counter-count]")?.textContent, "0", "nothing counted");
});
