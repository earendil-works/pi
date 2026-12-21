// The Radius machine's Settings part (`machine-settings.tsx`) on page stand-ins, for the owner with Edit: its state at
// Radius is the sync's listing, live (online, then offline when the listing says so, then no longer listed), and a
// listing that failed says why; shown read only (from a place below Pi) it shows the machine and its state at Radius,
// never Remove from Radius; Anna with Use only sees the status line and no part. The part in a browser on the real
// server, the owner's Remove from Radius: `machine-settings.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInList,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, useThing } from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsExtras } from "@earendil-works/pi-roam/v1/web/environments";
import { waitFor } from "@testing-library/dom";
import { type Listing, RadiusMachine, RadiusMachineRow } from "../contract.ts";
import { MACHINE_READ, RadiusMachineSettings, RadiusMachineStatus } from "../machine-settings.tsx";
import { messages } from "../messages.ts";
import { RadiusMachines } from "../own.ts";
import radiusWeb from "../web.tsx";

const pi = ids.workspace("pi");
const box = ids.thing("box", RadiusMachine);
const server = "00000000-0000-0000-0000-000000000001";

/** The machines' order: by name, then id. */
const Rows = ordered(RadiusMachineRow, { key: ["server"], order: ["name", "server"] });

/** The machine as Radius's listing shows it, `status`. */
const row = (status: RadiusMachineRow["status"]): RadiusMachineRow => ({
	server,
	name: "Build box",
	status,
	lastSeenAt: "2026-12-13T10:00:00Z",
	inPi: "made",
});

/** The status line and the part, held as their host holds them (`readOnly`: shown from a place below). */
function Settings({ readOnly }: { readonly readOnly: boolean }) {
	const hold = useThing(RadiusMachine, pi, box, MACHINE_READ);
	if (hold.kind !== "ready") return null;
	const props = { held: hold.held, readOnly, kept: null, route: NO_ROUTE, thing: box, workspace: pi };
	return (
		<>
			<RadiusMachineStatus {...props} />
			<RadiusMachineSettings {...props} />
		</>
	);
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The state at Radius the part shows. */
const atRadius = () => document.querySelector<HTMLElement>("[data-radius-at]")?.dataset.radiusAt;

describe("a Radius machine's state at Radius", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/**
	 * The part for the owner (or Anna, a Participant: `participant`), the sync's listing `listing`, read only from a
	 * place below (`readOnly`).
	 */
	async function opened(
		listing: ReturnType<typeof standInValue<Listing>>,
		machines: StandInList<typeof RadiusMachineRow>,
		{ readOnly = false, participant = false }: { readonly readOnly?: boolean; readonly participant?: boolean } = {},
	): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				as: participant
					? { person: ids.person("anna"), name: "Anna" }
					: { person: ids.person("olga"), name: "Olga", owner: true },
				builtIns: ["things", "preferences", "environments"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [
						{
							thing: box,
							kind: RadiusMachine.name,
							name: "Build box",
							ticks: participant ? ["read", "use"] : ["read", "use", "edit"],
						},
					],
				},
				components: [componentOf(MachineSettingsExtras, () => null)],
				// The plugin's page facet: its texts.
				facets: [{ name: "radius", facet: radiusWeb }],
				serve: [
					machines,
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
									listing: listing.watch(self),
									machines: machines.list(self, "machines").value,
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
		page.render(<Settings readOnly={readOnly} />);
		return page;
	}

	it("follows the sync's listing, live", async () => {
		const machines = standInRows("machines", Rows, [row("online")]);
		const on = await opened(standInValue<Listing>({ kind: "listed" }), machines);
		await waitFor(() => assert.equal(atRadius(), "online"));
		machines.set([row("offline")]);
		await waitFor(() => assert.equal(atRadius(), "offline"));
		machines.set([]);
		await waitFor(() => assert.equal(atRadius(), "gone"));
		assert.ok(document.querySelector("[data-radius-remove]") === null, "nothing to remove");
		assert.deepEqual(on.log.calls, [], "nothing asked");
		assert.deepEqual(on.errors, []);
	});

	it("names the machine in Remove and withdraws the question when the machine leaves Radius", async () => {
		const machines = standInRows("machines", Rows, [row("offline")]);
		const on = await opened(standInValue<Listing>({ kind: "listed" }), machines);
		await on.screen.findByText(/^Last seen .*2026/);
		await on.user.click(await on.screen.findByRole("button", { name: "Remove from Radius" }));
		await on.screen.findByText("Remove “Build box” from Radius?");
		machines.set([]);
		await waitFor(() => assert.equal(atRadius(), "gone"));
		assert.ok(document.querySelector("[data-radius-remove-confirm]") === null);
		assert.deepEqual(on.log.calls, []);
		assert.deepEqual(on.errors, []);
	});

	it("says why the listing failed", async () => {
		const listing = standInValue<Listing>({
			kind: "failed",
			problem: { message: messages.message("radiusFailed"), details: "Radius answered 503" },
		});
		const on = await opened(listing, standInRows("machines", Rows, []));
		await waitFor(() => assert.ok(document.querySelector('[data-radius-problem="radiusFailed"]') !== null));
		assert.equal(atRadius(), undefined, "no state claimed");
		assert.deepEqual(on.errors, []);
	});

	it("shows the owner the machine read only from a place below Pi, with no Remove from Radius", async () => {
		const on = await opened(
			standInValue<Listing>({ kind: "listed" }),
			standInRows("machines", Rows, [row("online")]),
			{
				readOnly: true,
			},
		);
		await waitFor(() => assert.equal(atRadius(), "online"));
		assert.equal(document.querySelector("[data-radius-server]")?.textContent, server, "the machine's Radius id");
		await on.screen.findByRole("button", { name: "Copy Radius ID" });
		assert.ok(document.querySelector("[data-radius-remove]") === null, "no Remove from Radius");
		assert.deepEqual(on.errors, []);
	});

	it("shows Anna as a Participant, with Use only, the status line and no part", async () => {
		const on = await opened(
			standInValue<Listing>({ kind: "listed" }),
			standInRows("machines", Rows, [row("online")]),
			{
				participant: true,
			},
		);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-radius-machine-status]")?.textContent, "Ready", "the status line"),
		);
		assert.ok(document.querySelector("[data-radius-settings]") === null, "no part");
		assert.deepEqual(on.errors, []);
	});
});
