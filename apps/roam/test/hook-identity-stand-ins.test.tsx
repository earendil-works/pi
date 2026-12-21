// The page hooks keep their identity on page stand-ins too (page.md, "Identity"): the hooks probe's identity fixtures
// (`test/plugins/hooks-probe/identity.tsx`, every hook `/v1/web` and the built-in page contracts export) render on a
// page stand-in whose stand-in server answers the things layer's objects, a bell's and a Selection's; each fixture's
// answer is the same object over five re-renders that change nothing, with the lists ready, with the people lists and
// the pickers ready (the person an owner with Share in Team, the Pi's people and a group seeded), with the holds
// denied, and the pattern that loops on an unstable answer reflects nothing on a re-render. So the stand-ins keep the
// contract the real server keeps (`test/hook-identity.test.ts`, in a browser): a page test on them sees no answer a
// real page wouldn't.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import { FIRST_DEFAULTS, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	type StandInPlace,
	standIn,
} from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { BellKind, Flag, Places } from "./plugins/hooks-probe/contract.ts";
import { IdentityProbe, LoopsProbe } from "./plugins/hooks-probe/identity.tsx";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const secret = ids.workspace("secret");
const bell = ids.thing("bell", BellKind);
const defaults = ids.thing("defaults", SessionDefaultsKind);

/**
 * Pi > Team (the person's own role Editor; a bell, Hear and Pull: `useThing` holds it ready; a place below) and Secret,
 * where the person is none.
 */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [
		{
			workspace: team,
			kind: ids.kind("pi.test-places.place"),
			name: "Team",
			// The person's own role here: `RolePlaces` lists Team and P1.
			role: "editor",
			things: [
				{ thing: bell, kind: BellKind.name, name: "Bell", ticks: ["hear", "pull"] },
				{ thing: defaults, kind: SessionDefaultsKind.name, name: "Defaults", ticks: ["read"] },
			],
			children: [{ workspace: ids.workspace("p1"), kind: ids.kind("pi.test-places.place"), name: "P1" }],
		},
		{ workspace: secret, kind: ids.kind("pi.test-places.place"), name: "Secret", ticks: "none" },
	],
};

/** The bell's stand-in: Hear's count and event, Pull's ring. */
const BELL = standIn(BellKind, ({ self }) => ({
	rings: () => self.derive([], () => 0),
	rang: () => self.events(),
	ring: async () => 1,
}));

/** A folder to offer: `useSessionPreset` answers the preset itself, not just `undefined`. */
const DEFAULTS = standIn(SessionDefaultsKind, ({ answer }) => ({
	defaults: () =>
		constant({
			...FIRST_DEFAULTS,
			location: {
				kind: "folder",
				location: { machine: ids.thing("local", MachineV1), folder: ids.folder("/work") },
			},
		}),
	setFields: (args, ctx) => answer("setFields", args, ctx),
}));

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
		readonly loops: {
			readonly renders: Readonly<Record<string, number>>;
			readonly reflected: Readonly<Record<string, number>>;
			readonly flushed: Readonly<Record<string, number>>;
		};
	};
	armIdentity(): void;
};

/** How many re-renders a round bumps, and how many rounds a case tries for one nothing else interrupts. */
const BUMPS = 5;
const ROUNDS = 10;

/** The page a case opened: its teardown closes it, also when the probe never settled. */
let page: PageStandIns | undefined;

/**
 * A page stand-in on the tree with the bell and the Selection's rows (the agents' picker answered with no agents),
 * drawing the identity probe of `w`, once the hooks `settled` names answer as it says.
 */
async function identityOn(
	w: WorkspaceId,
	settled: Readonly<Record<string, string>>,
	more: Partial<PageStandInsOptions> = {},
): Promise<void> {
	page = await pageStandIns(
		{
			...more,
			tree: TREE,
			serve: [BELL, DEFAULTS],
			// A real row rather than the loading or null answer, so a copy made on every render would fail.
			filePolicy: [
				{
					kind: RadiusAccount.name,
					seed: ids.thing("account", RadiusAccount),
					lock: { by: "admin", fields: ["sync"], state: "inForce" },
					defaults: [{ field: "models", by: "pi" }],
				},
			],
			publicBase: "https://pi.example",
			selections: [{ selection: Places, workspace: team, rows: [ids.workspace("p1")] }],
			preferences: [[Flag, true]],
			address: `/w/${pi}/${team}`,
		},
		context,
	);
	page.render(<IdentityProbe w={w} t={bell as ThingId} s={null} />);
	await waitFor(() => {
		const { kinds } = probe.identityCounts.identity;
		const unsettled = Object.entries(settled).filter(([name, kind]) => kinds[name] !== kind);
		assert.ok(unsettled.length === 0, `not settled: ${unsettled.map(([name]) => name).join(", ")}`);
	});
}

/** Re-renders the probe `BUMPS` times with nothing changed; answers the counts of a round nothing else interrupted. */
async function quietRound(page: PageStandIns): Promise<IdentityCounts> {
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

/** Asserts a round went undisturbed, no hook's answer changed in it (naming each that did), and the page erred nowhere. */
function assertSame(counts: IdentityCounts): void {
	assert.equal(counts.foreign, 0, `no round of ${ROUNDS} went undisturbed`);
	assert.deepEqual(counts.changed, {}, `the hooks keep their identity: ${JSON.stringify(counts.changed)}`);
	assert.deepEqual(page!.errors, []);
}

describe("the page hooks' identity on page stand-ins", () => {
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("keep their identity with the lists ready", async () => {
		await identityOn(team, {
			useWorkspace: "ready",
			useThing: "ready",
			useFilePolicy: RadiusAccount.name,
			useSessionPreset: "defined",
			useRequest: "defined", // The Inbox list, no request selected.
			useThings: "ready",
			useManagedThings: "ready",
			useSelection: "ready",
			useLocate: "ready",
			useMe: "person",
			usePublicHref: "defined",
		});
		assertSame(await quietRound(page!));
	});

	it("keep their identity with the people lists and the pickers ready", async () => {
		const anna = ids.person("anna");
		await identityOn(
			team,
			{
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
			},
			{
				as: { person: anna, name: "Anna", owner: true },
				people: [{ person: anna, name: "Anna", owner: true, machineOwner: true, firstRole: null, roleCount: 0 }],
				groups: [
					{
						info: { group: ids.group("crew"), name: "Crew", managedBy: { kind: "people" } },
						members: [{ person: anna, name: "Anna", source: { kind: "manual" }, removable: true }],
					},
				],
			},
		);
		assertSame(await quietRound(page!));
	});

	it("keep their identity with their holds denied", async () => {
		await identityOn(secret, {
			useWorkspace: "unavailable",
			useThings: "unavailable",
			useThing: "unavailable",
		});
		assertSame(await quietRound(page!));
	});

	it("a value memoized on a hook's answer and reflected into a parent's state doesn't loop", async () => {
		page = await pageStandIns({ tree: TREE, serve: [BELL] }, context);
		page.render(<LoopsProbe w={team} t={bell} />);
		const bump = await page.screen.findByText(/^bump/);
		let looping: string[] = [];
		for (let round = 1; round <= ROUNDS; round++) {
			const before = structuredClone(probe.identityCounts.loops);
			await page.user.click(bump);
			// The bump's passive effects ran in every child: a reflection it caused has happened.
			await waitFor(() => {
				const { renders, flushed } = probe.identityCounts.loops;
				assert.ok(Object.keys(renders).every((name) => flushed[name] === round));
			});
			const after = probe.identityCounts.loops;
			looping = Object.keys(after.renders).filter(
				(name) =>
					after.reflected[name] !== before.reflected[name] || after.renders[name] !== before.renders[name]! + 1,
			);
			if (looping.length === 0) break;
		}
		assert.deepEqual(looping, [], "a re-render reflects nothing: each parent renders once");
	});
});
