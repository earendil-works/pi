// The parts plugins add to a machine's Settings on the real server, for this device's Radius agent's component tests: on
// This device's Settings or another machine's, for the Pi's owner or an Admin of Pi who is none, marked once the agent's
// object answered (or refused) the page.

import { type ThingId, ThingsList, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsExtras } from "@earendil-works/pi-roam/v1/web/environments";
import { present, worldPage } from "../../../test/world-page.tsx";
import { RadiusAccount } from "../contract.ts";
import { RadiusThisDevice } from "../own.ts";

/** What the part's hold reads, read whole: the same object, so once this one answered, the part's has too. */
const READ = ["machine", "device"] as const;

/** Marks the page once the object answered the part's hold (ready or refused). */
function Answered() {
	const hold = useHeld(RadiusThisDevice, {}, READ);
	if (hold.kind === "loading") return null;
	// Used, so the read check sees the members read.
	const shown = hold.kind === "ready" ? `${hold.held.data.machine} ${hold.held.data.device.kind}` : hold.kind;
	return <span data-answered={shown} />;
}

/** How a case's page stands. */
export type DeviceOptions = {
	/** The Pi's owner by default; else an Editor of Pi with Manage on the Radius thing. */
	readonly owner?: boolean;
	readonly readOnly?: boolean;
	/** The machine whose Settings show: This device unless said. */
	readonly machine?: MachineId;
	/** What the case has to be so before the page opens: signed in, the agent's state. */
	readonly before?: () => Promise<void>;
	/** Pi's list of its things stays out until the case releases it (`page.frames.release()`); listed by default. */
	readonly listed?: boolean;
};

/** The parts of a machine's Settings, drawn, the agent's object heard. */
export async function deviceParts({
	owner = true,
	readOnly = false,
	machine,
	before,
	listed = true,
}: DeviceOptions = {}): Promise<{
	readonly page: ComponentPage;
	readonly pi: WorkspaceId;
	readonly account: ThingId;
}> {
	const { page, account, device } = await worldPage(
		{
			as: owner ? "owner" : "outsider",
			builtIns: ["things", "preferences", "environments", "auth", "radius"],
		},
		async ({ pi, role, things }) => {
			const rows = await things.placesIn(pi);
			const of = (kind: { readonly name: string }) => rows.find((row) => row.kind === kind.name)!.thing;
			const account = of(RadiusAccount);
			if (!owner) {
				await role(pi, "editor");
				await role(pi, "admin", { thing: account });
			}
			await before?.();
			// This device's one thing is a machine.
			return { account, device: of(ThisDevice) as unknown as MachineId };
		},
	);
	if (!listed) page.frames.gate(ThingsList.name);
	page.render(
		<>
			<MachineSettingsExtras machine={machine ?? device} readOnly={readOnly} workspace={page.pi} />
			<Answered />
		</>,
	);
	await present("[data-answered]");
	if (listed) await page.loaded();
	return { page, pi: page.pi, account };
}
