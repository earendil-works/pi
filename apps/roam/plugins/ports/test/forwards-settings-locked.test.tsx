// The port forwards' Settings part (`forwards-settings.tsx`) over a machine its owner may not use: the device policy's
// lock withholds Use from everyone (`test/plugins/locked-machine`), an owner included, so the part, which gives an owner
// Manage everywhere else, offers no Forward a port there. A file of its own: the machine is seeded, so it would stand in
// every page of `forwards-settings.test.tsx`.
// roam-test: plugins test/plugins/locked-machine

import assert from "node:assert/strict";
import { it } from "node:test";
import { idOf } from "@earendil-works/pi-roam/v1";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { devicePolicy } from "../../../test/component-world.node.ts";
import { Vault } from "../../../test/plugins/locked-machine/contract.ts";
import { absent, gone, present, worldPage } from "../../../test/world-page.tsx";
import { type PortsId, PortsKind } from "../contract.ts";
import { ForwardsSettings } from "../forwards-settings.tsx";

/** The part at the page's Team, held as its host holds it. */
function Settings({
	workspace,
	ports,
}: {
	readonly workspace: Parameters<typeof useThing>[1];
	readonly ports: PortsId;
}) {
	const hold = useThing(PortsKind, workspace, ports, NO_READ);
	return hold.kind === "ready" ? (
		<ForwardsSettings
			held={hold.held}
			readOnly={false}
			kept={null}
			route={NO_ROUTE}
			thing={ports}
			workspace={workspace!}
		/>
	) : null;
}

const NO_READ = [] as const;

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

it("offers an owner no Forward a port on a machine whose Use the device policy withholds", async () => {
	const { page, vault, ports } = await worldPage(
		{ as: "owner", builtIns: ["things", "environments", "transcript", "preferences", "mentions", "ports", "radius"] },
		async ({ pi, things }) => {
			const seeded = await things.placesIn(pi);
			const idIn = <T,>(of: (place: (typeof seeded)[number]) => T | undefined) =>
				seeded.map(of).find((id) => id !== undefined)!;
			return { vault: idIn((place) => idOf(Vault, place)), ports: idIn((place) => idOf(PortsKind, place)) };
		},
	);
	page.render(<Settings ports={ports} workspace={page.team} />);
	await present(`[data-ports-forward-port="${vault}"]`);
	await devicePolicy("pi.json", { kinds: { [Vault.name]: { value: { closed: true }, lock: true } } });
	await gone(`[data-ports-forward-port="${vault}"]`);
	// The part holds the machine's forwards anew as its access changes: what stands then, not the moment between.
	await present(`[data-ports-machine="${vault}"]`);
	await page.loaded();
	assert.ok(absent(`[data-ports-forward-port="${vault}"]`), "the machine shown, nothing to forward there");
});
