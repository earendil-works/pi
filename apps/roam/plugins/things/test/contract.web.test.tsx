// A view's calls (`useAction`, `src/api/v1/web/action.ts`) on the hooks probe's page (`test/plugins/hooks-probe`,
// `?probe=action`), the bell's rings each held back until the case lets them on: `pending`
// while a call runs, nothing failed after one that succeeded; a refused call's `error` is the refusal's message as the
// person reads it ("Too loud to ring", the probe's own words), and the next call clears it; with Refuse and Ring both
// out (`overlap`), it stays pending until the last of them ends, in either order; `run` while a call is out sends
// nothing. The hook's rules on their own: `test/action.test.tsx` (ERNDL-1768).
// roam-test: plugins test/plugins/hooks-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type IdOf, withTicks } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { BellKind } from "../../../test/plugins/hooks-probe/contract.ts";
import hooksWeb from "../../../test/plugins/hooks-probe/web.tsx";
import { present, worldPage } from "../../../test/world-page.tsx";

/** The page's root, as the page draws it: the hooks probe's. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

/** The action probe on Team's bell, its state shown; `busy`: a case whose `run` answers busy, its report expected. */
async function opened(busy?: "busy"): Promise<{ readonly page: ComponentPage; readonly bell: IdOf<typeof BellKind> }> {
	const { page, bell } = await worldPage(
		{
			...(busy === undefined ? {} : { expectErrors: "a run answering busy is reported" }),
			builtIns: [],
			facets: [{ name: "hooks-probe", facet: hooksWeb }],
		},
		async ({ team, thing }) => {
			const bell = (await thing(BellKind, "Bell")) as IdOf<typeof BellKind>;
			return { address: `/w/${team}?probe=action&w=${team}&t=${bell}`, bell };
		},
	);
	page.render(<Root />);
	await shows("false", "");
	return { page, bell };
}

/** Waits until the probe shows `pending` and `error`. */
function shows(pending: "true" | "false", error: string): Promise<void> {
	return waitFor(() => {
		const action = document.querySelector<HTMLElement>("[data-action]");
		assert.deepEqual([action?.dataset.pending, action?.dataset.error], [pending, error]);
	});
}

/** Presses the probe's button `name` (`ring`, `refuse`, `overlap-ring`, `overlap-refuse`). */
const press = async (page: ComponentPage, name: string) => page.user.click(await present(`[data-${name}]`));

/** The next ring the page asks for, held back. */
const nextRing = (page: ComponentPage) => page.calls.hold(BellKind.contract, "ring");

/** The rings the page asked for, in order: whether each was to be refused. */
const rings = (page: ComponentPage) =>
	page.calls.log
		.filter(({ method }) => method === "ring")
		.map(({ args }) => (args[0] as { readonly refuse?: boolean }).refuse ?? false);

/** Records each state (`pending error`) the probe shows from now on, as it changes; the states so far. */
function recorded(): () => readonly string[] {
	const action = document.querySelector<HTMLElement>("[data-action]")!;
	const states: string[] = [];
	const observer = new MutationObserver(() => {
		const state = `${action.dataset.pending} ${action.dataset.error}`;
		if (states.at(-1) !== state) states.push(state);
	});
	observer.observe(action, { attributes: true, attributeFilter: ["data-pending", "data-error"] });
	return () => {
		observer.disconnect();
		return states;
	};
}

describe("useAction on the hooks probe", () => {
	it("is pending while a call runs; a refusal's error is its message as text, cleared by the next call", async () => {
		const { page } = await opened();
		for (const [name, after] of [
			["ring", ""],
			["refuse", "Too loud to ring"],
			["ring", ""],
		] as const) {
			const ring = nextRing(page);
			await press(page, name);
			await ring.made;
			await shows("true", "");
			ring.release();
			await shows("false", after);
		}
		assert.deepEqual(rings(page), [false, true, false], "each press one call, as asked");
	});

	for (const first of ["refuse", "ring"] as const)
		it(`stays pending while any overlapping call runs: ${first === "refuse" ? "Refuse ended, Ring" : "Ring ended, Refuse"} still out`, async () => {
			const { page, bell } = await opened();
			const [refuse, ring] = [nextRing(page), nextRing(page)];
			await press(page, "overlap-refuse");
			await press(page, "overlap-ring");
			await Promise.all([refuse.made, ring.made]);
			assert.deepEqual(rings(page), [true, false]);
			await shows("true", "");
			if (first === "refuse") {
				refuse.release();
				await shows("true", "Too loud to ring");
				ring.release();
				// The refusal stays the last failure: Ring succeeding clears nothing it didn't start.
				await shows("false", "Too loud to ring");
			} else {
				// Every state the probe shows from Ring's end on: never settled while Refuse is out.
				const states = recorded();
				ring.release();
				// A ring asked for after that one is answered after it: Ring has ended on the page.
				const held = withTicks(
					await page.host.get(BellKind.contract, { workspace: page.team, thing: bell }, context),
					"pull",
				);
				await held!.ring({}, context);
				refuse.release();
				await shows("false", "Too loud to ring");
				assert.deepEqual(states(), ["false Too loud to ring"], "pending until Refuse ended");
			}
		});

	// ERNDL-1793: `run` takes one call at a time.
	it("runs one call at a time: Refuse pressed while Ring is out sends nothing", async () => {
		const { page } = await opened("busy");
		const [ring, refuse] = [nextRing(page), nextRing(page)];
		await press(page, "ring");
		await ring.made;
		await press(page, "refuse");
		await press(page, "overlap-refuse");
		// The overlapping one goes; the busy one never does.
		await refuse.made;
		assert.deepEqual(rings(page), [false, true], "Ring, then the overlapping Refuse");
		ring.release();
		refuse.release();
		await shows("false", "Too loud to ring");
		assert.equal(rings(page).length, 2, "nothing else was sent");
		assert.equal(page.errors.length, 1, page.errors.map(String).join("\n"));
		assert.match(String(page.errors[0]), /run answered busy/, "Refuse's busy run reported");
	});
});
