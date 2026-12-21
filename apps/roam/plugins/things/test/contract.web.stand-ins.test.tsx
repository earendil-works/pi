// A view's calls (`useAction`, `src/api/v1/web/action.ts`) on the hooks probe's page (`test/plugins/hooks-probe`,
// `?probe=action`) on page stand-ins, the bell's rings answered by the case, each held out until it settles: `pending`
// while a call runs, nothing failed after one that succeeded; a refused call's `error` is the refusal's message as the
// person reads it ("Too loud to ring", the probe's own words), and the next call clears it; with Refuse and Ring both
// out (`overlap`), it stays pending until the last of them ends, in either order; `run` while a call is out sends
// nothing. The hook's rules on their own: `test/action.test.tsx` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, invalid } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { BellKind, messages } from "../../../test/plugins/hooks-probe/contract.ts";
import hooksWeb from "../../../test/plugins/hooks-probe/web.tsx";

const pi = ids.workspace("pi");
const webshop = ids.workspace("webshop");
const bell = ids.thing("bell", BellKind);

/** Pi > webshop, with a bell the person may pull. */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [
		{
			workspace: webshop,
			kind: ids.kind("pi.coding.project"),
			name: "webshop",
			things: [{ thing: bell, kind: BellKind.name, name: "Bell", ticks: ["pull"] }],
		},
	],
};

/** A ring out: settled by the case, as the bell's server answers it (a count, or its refusal). */
type Ring = { readonly refuse: boolean; answer(): void };

/** The rings the bell got, in order, each out until the case answers it. */
const rings: Ring[] = [];

let page: PageStandIns | undefined;

afterEach(async () => {
	rings.length = 0;
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The page's root, as the page draws it: the hooks probe's. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

/** The action probe on the bell, its state shown; `busy`: a case whose `run` answers busy, its report allowed. */
async function opened(busy?: "busy"): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			tree: TREE,
			...(busy === undefined ? {} : { allowWarnings: "a run answering busy is reported" }),
			facets: [{ name: "hooks-probe", facet: hooksWeb }],
			address: `/w/${webshop}?probe=action&w=${webshop}&t=${bell}`,
			serve: [
				standIn(BellKind, ({ self }) => ({
					rings: () => self.derive([], () => 0),
					rang: () => self.events(),
					ring: ({ refuse = false }) =>
						new Promise<number>((resolve, reject) =>
							rings.push({
								refuse,
								answer: () =>
									refuse
										? reject(
												invalid("args", "hooks-probe: too loud", { message: messages.message("tooLoud") }),
											)
										: resolve(rings.length),
							}),
						),
				})),
			],
		},
		context,
	);
	page.render(<Root />);
	await shows("false", "");
	return page;
}

/** Waits until the probe shows `pending` and `error`. */
function shows(pending: "true" | "false", error: string): Promise<void> {
	return waitFor(() => {
		const action = document.querySelector<HTMLElement>("[data-action]");
		assert.deepEqual([action?.dataset.pending, action?.dataset.error], [pending, error]);
	});
}

/** Presses the probe's button `name` (`ring`, `refuse`, `overlap-ring`, `overlap-refuse`). */
async function press(name: string): Promise<void> {
	await page!.user.click(document.querySelector<HTMLElement>(`[data-${name}]`)!);
}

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

/** Waits until the bell got `count` rings. */
function rang(count: number): Promise<void> {
	return waitFor(() => assert.equal(rings.length, count, `${count} rings out`));
}

describe("useAction on the hooks probe, on stand-ins", () => {
	it("is pending while a call runs; a refusal's error is its message as text, cleared by the next call", async () => {
		await opened();
		await press("ring");
		await rang(1);
		await shows("true", "");
		rings[0]!.answer();
		await shows("false", "");
		await press("refuse");
		await rang(2);
		await shows("true", "");
		rings[1]!.answer();
		await shows("false", "Too loud to ring");
		await press("ring");
		await rang(3);
		await shows("true", "");
		rings[2]!.answer();
		await shows("false", "");
		assert.deepEqual(
			rings.map(({ refuse }) => refuse),
			[false, true, false],
			"each press one call, as asked",
		);
	});

	for (const first of ["refuse", "ring"] as const)
		it(`stays pending while any overlapping call runs: ${first === "refuse" ? "Refuse ended, Ring" : "Ring ended, Refuse"} still out`, async () => {
			await opened();
			await press("overlap-refuse");
			await press("overlap-ring");
			await rang(2);
			await shows("true", "");
			const [refuse, ring] = rings;
			if (first === "refuse") {
				refuse!.answer();
				await shows("true", "Too loud to ring");
				ring!.answer();
				// The refusal stays the last failure: Ring succeeding clears nothing it didn't start.
				await shows("false", "Too loud to ring");
			} else {
				// Every state the probe shows from Ring's end on: never settled while Refuse is out.
				const states = recorded();
				ring!.answer();
				refuse!.answer();
				await shows("false", "Too loud to ring");
				assert.deepEqual(states(), ["false Too loud to ring"], "pending until Refuse ended");
			}
		});

	// ERNDL-1793: `run` takes one call at a time.
	it("runs one call at a time: Refuse pressed while Ring is out sends nothing", async () => {
		const p = await opened("busy");
		await press("ring");
		await rang(1);
		await press("refuse");
		await press("overlap-refuse");
		// The overlapping one goes; the busy one never does.
		await rang(2);
		assert.deepEqual(
			rings.map(({ refuse }) => refuse),
			[false, true],
			"Ring, then the overlapping Refuse",
		);
		rings[0]!.answer();
		rings[1]!.answer();
		await shows("false", "Too loud to ring");
		assert.equal(rings.length, 2, "nothing else was sent");
		assert.equal(
			p.warnings.filter((line) => line.includes("run answered busy")).length,
			1,
			"Refuse's busy run reported",
		);
	});
});
