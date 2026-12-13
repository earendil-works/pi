// The Radius machine's Settings part (`machine-settings.tsx`) on page stand-ins, for the owner with Edit: its state at
// Radius is the sync's listing, live (online, then offline when the listing says so, then no longer listed), and a
// listing that failed says why. The part in a browser on the real server: `machine-settings.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { componentOf, useThing } from "@earendil-works/p4/v1/web";
import { MachineSettingsExtras } from "@earendil-works/p4/v1/web/environments";
import { waitFor } from "@testing-library/dom";
import { type AccountMachine, type MachineListing, RadiusMachine } from "../contract.ts";
import { MACHINE_READ, RadiusMachineSettings } from "../machine-settings.tsx";
import { messages } from "../messages.ts";
import { RadiusMachines } from "../own.ts";
import radiusWeb from "../web.tsx";

const pi = ids.workspace("pi");
const box = ids.thing("box", RadiusMachine);
const server = "00000000-0000-0000-0000-000000000001";

/** The machine as Radius's listing shows it, `status`. */
const listed = (status: AccountMachine["status"]): MachineListing => ({
	kind: "listed",
	machines: [{ server, name: "Build box", status, lastSeenAt: "2026-12-13T10:00:00Z", inPi: "made" }],
});

/** The part, held as its host holds it. */
function Settings() {
	const hold = useThing(RadiusMachine, pi, box, MACHINE_READ);
	return hold.kind === "ready" ? (
		<RadiusMachineSettings held={hold.held} readOnly={false} route={NO_ROUTE} thing={box} workspace={pi} />
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The state at Radius the part shows. */
const atRadius = () => document.querySelector<HTMLElement>("[data-radius-at]")?.dataset.radiusAt;

describe("a Radius machine's state at Radius", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The part for the owner, the sync's listing `listing`. */
	async function opened(listing: ReturnType<typeof standInValue<MachineListing>>): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				as: { person: ids.person("olga"), name: "Olga", owner: true },
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: box, kind: RadiusMachine.name, name: "Build box", ticks: ["read", "use", "edit"] }],
				},
				components: [componentOf(MachineSettingsExtras, () => null)],
				// The plugin's page facet: its texts.
				facets: [{ name: "radius", facet: radiusWeb }],
				serve: [
					standIn(RadiusMachine, () => ({
						status: constant("ready" as const),
						machine: () => constant({ server }),
						problem: () => constant(null),
					})),
					{
						serve: (host, calls) =>
							host.serve(
								RadiusMachines,
								(params, _principal, _admitted, self) => ({
									machines: listing.watch(self),
									list: (ctx) =>
										calls.answer(
											{ contract: RadiusMachines.name, params, method: "list", args: undefined },
											ctx,
										),
									enroll: (args, ctx) =>
										calls.answer({ contract: RadiusMachines.name, params, method: "enroll", args }, ctx),
									remove: (args, ctx) =>
										calls.answer({ contract: RadiusMachines.name, params, method: "remove", args }, ctx),
								}),
								{ admit: () => constant(allow({})) },
							),
					},
				],
			},
			context,
		);
		page.render(<Settings />);
		return page;
	}

	it("follows the sync's listing, live", async () => {
		const listing = standInValue<MachineListing>(listed("online"));
		const on = await opened(listing);
		await waitFor(() => assert.equal(atRadius(), "online"));
		listing.set(listed("offline"));
		await waitFor(() => assert.equal(atRadius(), "offline"));
		listing.set({ kind: "listed", machines: [] });
		await waitFor(() => assert.equal(atRadius(), "gone"));
		assert.ok(document.querySelector("[data-radius-remove]") === null, "nothing to remove");
		assert.deepEqual(on.log.calls, [], "nothing asked");
		assert.deepEqual(on.errors, []);
	});

	it("says why the listing failed", async () => {
		const listing = standInValue<MachineListing>({
			kind: "failed",
			problem: { message: messages.message("radiusFailed"), details: "Radius answered 503" },
		});
		const on = await opened(listing);
		await waitFor(() => assert.ok(document.querySelector('[data-radius-problem="radiusFailed"]') !== null));
		assert.equal(atRadius(), undefined, "no state claimed");
		assert.deepEqual(on.errors, []);
	});
});
