// The Radius machine's Settings part (`machine-settings.tsx`) in a page of its own on the real server, for the owner
// with Edit, the machine as the sync with a stand-in Radius made it: its state at
// Radius is the sync's listing, live (online, then offline when the listing says so, then no longer listed), and a
// listing that failed says why; shown read only (from a place below Pi) it shows the machine and its state at Radius,
// never Remove from Radius; Anna with Use only sees the status line and no part. The part in a browser on the real
// server, the owner's Remove from Radius: `machine-settings.test.ts` (ERNDL-1768).
// roam-test: server plugins/radius/test/radius-fixture.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { gone, present, worldPage } from "../../../test/world-page.tsx";
import { RadiusAccount, RadiusMachine, type RadiusMachineId } from "../contract.ts";
import { MACHINE_READ, RadiusMachineSettings, RadiusMachineStatus } from "../machine-settings.tsx";
import { RadiusMachines } from "../own.ts";
import { ownerElsewhere } from "./account-world.tsx";
import { type AtRadius, machineInPi, radiusAnswers, radiusLists, signedIn, synced } from "./radius-case.node.ts";

/** The machine as Radius lists it. */
const BOX: AtRadius = { serverId: "00000000-0000-0000-0000-000000000001", name: "Build box", status: "online" };

/** The status line and the part, held as their host holds them (`readOnly`: shown from a place below). */
function Settings({
	workspace,
	box,
	readOnly,
}: {
	readonly workspace: WorkspaceId;
	readonly box: RadiusMachineId;
	readonly readOnly: boolean;
}) {
	const hold = useThing(RadiusMachine, workspace, box, MACHINE_READ);
	if (hold.kind !== "ready") return null;
	const props = { held: hold.held, readOnly, kept: null, route: NO_ROUTE, thing: box, workspace };
	const { use, edit } = hold.held.can;
	return (
		<>
			<output data-test-may={[use && "use", edit && "edit"].filter(Boolean).join(" ")} />
			<RadiusMachineStatus {...props} />
			<RadiusMachineSettings {...props} />
		</>
	);
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** Waits until the state at Radius the part shows is `state`. */
const atRadius = (state: string) => present(`[data-radius-at="${state}"]`);

/** The calls the page made of the owner's machines. */
const asked = (page: ComponentPage) => page.calls.log.filter(({ contract }) => contract === RadiusMachines.name);

describe("a Radius machine's state at Radius", () => {
	/**
	 * The part for the owner, the machine made in Pi by the sync, which is off since: a machine gone from Radius keeps its
	 * thing. Read only from a place below (`readOnly`); for a Participant of Pi, from their team, whose Editor they are
	 * (`participant`): they may use the machine there, and not edit it.
	 */
	async function opened({
		readOnly = false,
		participant = false,
	}: {
		readonly readOnly?: boolean;
		readonly participant?: boolean;
	} = {}): Promise<ComponentPage> {
		const { page, box, from } = await worldPage(
			{
				as: participant ? "outsider" : "owner",
				builtIns: ["things", "preferences", "environments", "auth", "radius"],
			},
			async ({ pi, team, role, things }) => {
				if (participant) {
					await role(pi, "participant");
					await role(team, "editor");
				}
				await signedIn();
				await radiusLists([BOX]);
				const account = (await things.placesIn(pi)).find(({ kind }) => kind === RadiusAccount.name)!.thing;
				await ownerElsewhere({ workspace: pi, thing: account as never }, "setSync", { on: false });
				return { box: await machineInPi(BOX.serverId), from: participant ? team : pi };
			},
		);
		page.render(<Settings box={box} readOnly={readOnly} workspace={from} />);
		await present("[data-radius-machine-status]");
		return page;
	}

	it("follows the sync's listing, live", async () => {
		const page = await opened();
		await atRadius("online");
		await radiusLists([{ ...BOX, status: "offline" }]);
		await atRadius("offline");
		await radiusLists([]);
		await atRadius("gone");
		await page.loaded();
		assert.ok(document.querySelector("[data-radius-remove]") === null, "nothing to remove");
		assert.deepEqual(asked(page), [], "nothing asked");
	});

	it("names the machine in Remove and withdraws the question when the machine leaves Radius", async () => {
		const page = await opened();
		await radiusLists([{ ...BOX, status: "offline" }]);
		await page.screen.findByText(/^Last seen .*2026/);
		await page.loaded();
		await page.user.click(await page.screen.findByRole("button", { name: "Remove from Radius" }));
		await page.screen.findByText("Remove “Build box” from Radius?");
		await radiusLists([]);
		await atRadius("gone");
		await gone("[data-radius-remove-confirm]");
		assert.deepEqual(asked(page), []);
	});

	it("says why the listing failed", async () => {
		const page = await opened();
		await atRadius("online");
		await radiusAnswers({ listingDown: true });
		await synced();
		await present('[data-radius-problem="radiusFailed"]');
		await waitFor(() => assert.ok(document.querySelector("[data-radius-at]") === null, "no state claimed"));
		await page.user.click(await present("[data-radius-problem] button"));
		await page.screen.findByText(/500/);
	});

	it("shows the owner the machine read only from a place below Pi, with no Remove from Radius", async () => {
		const page = await opened({ readOnly: true });
		await atRadius("online");
		assert.equal((await present("[data-radius-server]")).textContent, BOX.serverId, "the machine's Radius id");
		await page.screen.findByRole("button", { name: "Copy Radius ID" });
		await page.loaded();
		assert.ok(document.querySelector("[data-radius-remove]") === null, "no Remove from Radius");
	});

	it("shows Anna as a Participant, with Use only, the status line and no part", async () => {
		const page = await opened({ participant: true });
		assert.equal((await present("[data-test-may]")).dataset.testMay, "use");
		assert.equal((await present("[data-radius-machine-status]")).textContent, "Ready", "the status line");
		await page.loaded();
		assert.ok(document.querySelector("[data-radius-settings]") === null, "no part");
	});
});
