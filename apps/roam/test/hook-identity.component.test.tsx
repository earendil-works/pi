// The hooks probe's identity fixtures (`test/plugins/hooks-probe/identity.tsx`) in Chromium. Each answer stays the
// same object over five re-renders when nothing changes, with actual rows (the device's lock, a session preset, a
// Selection, a preference and a public base), also for the owner with the people lists and the pickers ready. The
// full page covers denied holds and the effect that would loop on an unstable answer (`hook-identity.test.ts`).

// roam-test: plugins test/plugins/hooks-probe test/plugins/relay-address

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Machine, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import { FIRST_DEFAULTS, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { devicePolicy, homeFolder } from "./component-world.node.ts";
import { BellKind, Flag } from "./plugins/hooks-probe/contract.ts";
import { IdentityProbe } from "./plugins/hooks-probe/identity.tsx";
import { RelayAddress } from "./plugins/relay-address/contract.ts";
import { BY, worldPage } from "./world-page.tsx";

/** The identity probe's counts (`identityCounts.identity`). */
type IdentityCounts = {
	readonly renders: number;
	readonly foreign: number;
	readonly changed: Readonly<Record<string, number>>;
	readonly kinds: Readonly<Record<string, string>>;
};

/** The probe's counts and its round's start (`identity.tsx` keeps them on the global). */
const probe = globalThis as unknown as {
	readonly identityCounts: {
		readonly identity: IdentityCounts;
	};
	armIdentity(): void;
};

/** How many re-renders a round bumps, and how many rounds a case tries for one nothing else interrupts. */
const BUMPS = 5;
const ROUNDS = 10;

/** An Editor of Team with its bell and P1, or the owner with Share there, in Crew. */
async function identityOn(as: "editor" | "owner", settled: Readonly<Record<string, string>>): Promise<ComponentPage> {
	const { page, bell } = await worldPage(
		{ as, builtIns: ["preferences"] },
		async ({ pi, team, person, things, place, thing }) => {
			const bell = await thing(BellKind, "Bell");
			await place("P1");
			const local = (await things.placesIn(pi)).find((row) => row.kind === ThisDevice.name)!;
			const location = { machine: ids.thing(local.thing, Machine), folder: ids.folder(await homeFolder("work")) };
			await thing(SessionDefaultsKind, "Defaults", team, {
				defaults: { ...FIRST_DEFAULTS, location: { kind: "folder", location } },
			});
			if (as === "owner") {
				const group = await things.makeGroup({ name: "Crew", managedBy: { kind: "people" } });
				await things.addToGroup({ group, person, source: BY });
			}
			return { bell, address: `/w/${pi}/${team}` };
		},
	);
	await devicePolicy("pi.json", { kinds: { [RadiusAccount.name]: { value: { models: true }, lock: true } } });
	const relay = await page.host.get(RelayAddress, {}, context);
	await relay.turn({ on: true }, context);
	relay.release();
	const flag = await page.host.get(MyPreferences, { key: Flag.name }, context);
	await flag.set({ version: Flag.version, value: true }, context);
	flag.release();
	page.render(<IdentityProbe w={page.team} t={bell} s={null} />);
	// Neither a loading answer nor the stable absence of a preset would catch a new object on each read.
	const wanted = { useFilePolicy: RadiusAccount.name, useSessionPreset: "defined", ...settled };
	await waitFor(() => {
		const { kinds } = probe.identityCounts.identity;
		const unsettled = Object.entries(wanted).filter(([name, kind]) => kinds[name] !== kind);
		assert.ok(unsettled.length === 0, `not settled: ${unsettled.map(([name]) => name).join(", ")}`);
	});
	await page.loaded();
	return page;
}

/** Re-renders the probe `BUMPS` times with nothing changed; answers the counts of a round nothing else interrupted. */
async function quietRound(page: ComponentPage): Promise<IdentityCounts> {
	const bump = await page.screen.findByText(/^bump/);
	for (let round = 1; ; round++) {
		probe.armIdentity();
		for (let at = 1; at <= BUMPS; at++) {
			await page.user.click(bump);
			await waitFor(() => {
				const { renders, foreign } = probe.identityCounts.identity;
				assert.ok(renders - foreign >= at);
			});
		}
		const counts = probe.identityCounts.identity;
		if (counts.foreign === 0 || round === ROUNDS) return counts;
	}
}

/** Asserts a round went undisturbed, no hook's answer changed in it (naming each that did). */
function assertSame(counts: IdentityCounts): void {
	assert.equal(counts.foreign, 0, `no round of ${ROUNDS} went undisturbed`);
	assert.deepEqual(counts.changed, {}, `the hooks keep their identity: ${JSON.stringify(counts.changed)}`);
}

describe("the page hooks' identity", () => {
	it("keep their identity with the lists ready", async () => {
		const page = await identityOn("editor", {
			useWorkspace: "ready",
			useThing: "ready",
			useRequest: "defined", // The Inbox list, no request selected.
			useThings: "ready",
			useManagedThings: "ready",
			useSelection: "ready",
			useLocate: "ready",
			useMe: "person",
			usePublicHref: "defined",
		});
		assertSame(await quietRound(page));
	});

	it("keep their identity with the people lists and the pickers ready", async () => {
		const page = await identityOn("owner", {
			usePeople: "ready",
			useArchived: "ready",
			useInviteLinks: "ready",
			usePicker: "ready",
			useAgentsPicker: "ready",
			useAllPeople: "ready",
			useAllGroups: "ready",
			useAllInviteLinks: "ready",
			useRolePlaces: "ready",
			usePerson: "ready",
		});
		assertSame(await quietRound(page));
	});
});
