// The page hooks keep their identity while nothing changed (page.md, "Identity"), on the hooks probe's identity probes
// (`test/plugins/hooks-probe/identity.tsx`): every hook `/v1/web` and the built-in page contracts export
// (`test/web-hooks.ts`) has a fixture there or an exemption here naming why; each fixture's answer is the same object
// over five re-renders that change nothing, on a target page, an app page, with a list's rows ready and with holds
// denied; and the pattern that loops on an unstable answer (a value memoized on it, reflected into a parent's state by
// an effect) reflects nothing on a re-render. A real change giving the next answer: `hook-fresh.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { ThingId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids } from "@earendil-works/p4/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "./hooks-world.ts";
import { exportedHooks } from "./web-hooks.ts";

/** The exported hooks with no fixture, and why. */
const EXEMPT: Readonly<Record<string, string>> = {
	useChrome: "answers nothing",
	useEvents: "answers nothing",
	useMakeState: "answers nothing",
	useMentionSearch: "answers nothing",
	usePageState: "Chord's: a new pair per render, each member stable (page.md, Identity, the exceptions)",
	useSelection: "needs a registered Selection; it answers through usePagedHold, as useArchived does",
	useThingAs: "needs a kind implementing an interface; its ready answer is one per useThingHold answer",
};

/** The identity probe's counts (`identityCounts.identity`). */
type IdentityCounts = {
	readonly renders: number;
	readonly foreign: number;
	readonly changed: Readonly<Record<string, number>>;
	readonly kinds: Readonly<Record<string, string>>;
	readonly names: readonly string[];
};

/** How many re-renders a round bumps. */
const BUMPS = 5;

/** How many rounds a test tries for one no other change interrupts (a registry arriving, a hold settling). */
const ROUNDS = 10;

/**
 * Re-renders the identity probe `BUMPS` times with nothing changed and answers its counts: of the first round no
 * render the bumps didn't cause interrupted (a change elsewhere is a reason for a new answer).
 */
async function quietRound(w: HooksWorld): Promise<IdentityCounts> {
	for (let round = 1; ; round++) {
		await w.value("armIdentity()");
		for (let bump = 1; bump <= BUMPS; bump++) {
			await w.page.browser.click("[data-identity-bump]");
			await w.page.browser.wait(`identityCounts.identity.renders - identityCounts.identity.foreign >= ${bump}`);
		}
		const counts = await w.value<IdentityCounts>("identityCounts.identity");
		if (counts.foreign === 0 || round === ROUNDS) return counts;
	}
}

/** Opens the identity probe at `path` (with the bell `t` in `w`), waits until `settled` holds, and runs a round. */
async function identityAt(
	w: HooksWorld,
	path: string,
	query: Readonly<Record<string, string>>,
	settled: Readonly<Record<string, string>>,
): Promise<IdentityCounts> {
	await w.page.open(`${path}?${new URLSearchParams({ ...query, probe: "identity" }).toString()}`);
	await w.shows("[data-identity-bump]");
	const wanted = Object.entries(settled)
		.map(([name, kind]) => `identityCounts.identity.kinds[${JSON.stringify(name)}] === ${JSON.stringify(kind)}`)
		.join(" && ");
	await w.page.browser.wait(wanted);
	return quietRound(w);
}

/** Asserts a round went undisturbed and no hook's answer changed in it, naming each that did with how often. */
function assertSame(counts: IdentityCounts): void {
	assert.equal(counts.foreign, 0, `no round of ${ROUNDS} went undisturbed`);
	assert.deepEqual(
		counts.changed,
		{},
		`the hooks keep their identity while nothing changed: ${JSON.stringify(counts.changed)}`,
	);
}

describe("the page hooks' identity", { skip: BROWSER_SKIP }, () => {
	let w: HooksWorld;
	let bell: ThingId;

	beforeEach(async () => {
		w = await hooksWorld();
		// Editor on the bell: Hear and Pull, so `useThing` holds it ready.
		bell = ids.thing(await w.bell({ role: "editor" }));
	});

	afterEach(() => closeChecked(w));

	it("every exported hook answering something has a fixture, every other an exemption", async () => {
		await w.probe("identity", { w: w.team, t: bell });
		await w.shows("[data-identity-bump]");
		const fixtures = new Set(await w.value<string[]>("identityCounts.identity.names"));
		const missing = exportedHooks().filter((name) => !fixtures.has(name) && EXEMPT[name] === undefined);
		assert.deepEqual(missing, [], "every exported hook has a fixture or an exemption");
		const stale = [...fixtures, ...Object.keys(EXEMPT)].filter((name) => !exportedHooks().includes(name));
		assert.deepEqual(stale, [], "no fixture or exemption names a hook no longer exported");
	});

	it("keep their identity on a target page", async () => {
		const counts = await identityAt(
			w,
			`/w/${w.pi}/${w.team}/t/${bell}`,
			{ view: "p4-test-hooks-probe.bell", w: w.team, t: bell },
			{ usePageView: "target", useThing: "ready", useThings: "ready", useWorkspace: "ready", useMe: "person" },
		);
		assertSame(counts);
	});

	it("keep their identity on an app page", async () => {
		const counts = await identityAt(
			w,
			`/w/${w.pi}/${w.team}`,
			{ app: "pi.coding.app", w: w.team, t: bell },
			{ usePageView: "app", useThing: "ready", useThings: "ready", useWorkspace: "ready", useMe: "person" },
		);
		assertSame(counts);
	});

	it("keep their identity with a list's rows ready", async () => {
		const counts = await identityAt(
			w,
			`/w/${w.team}`,
			{ w: w.team, t: bell },
			{ useThings: "ready", usePeople: "ready", useArchived: "ready", useManagedThings: "ready", useMe: "person" },
		);
		assertSame(counts);
	});

	it("keep their identity with their holds denied", async () => {
		const counts = await identityAt(
			w,
			`/w/${w.team}`,
			{ w: w.secret, t: bell },
			{ useWorkspace: "denied", useThings: "denied", useThing: "denied", useMe: "person" },
		);
		assertSame(counts);
	});

	it("a value memoized on a hook's answer and reflected into a parent's state doesn't loop", async () => {
		await w.probe("loops", { w: w.team, t: bell });
		await w.shows("[data-loops-bump]");
		type Loops = {
			readonly renders: Readonly<Record<string, number>>;
			readonly reflected: Readonly<Record<string, number>>;
		};
		let looping: string[] = [];
		for (let round = 1; round <= ROUNDS; round++) {
			const before = await w.value<Loops>("identityCounts.loops");
			await w.page.browser.click("[data-loops-bump]");
			// The bump's passive effects ran in every child: a reflection it caused has happened.
			await w.page.browser.wait(
				`Object.keys(identityCounts.loops.renders).every((name) => identityCounts.loops.flushed[name] === ${round})`,
			);
			const after = await w.value<Loops>("identityCounts.loops");
			looping = Object.keys(after.renders).filter(
				(name) =>
					after.reflected[name] !== before.reflected[name] || after.renders[name] !== before.renders[name]! + 1,
			);
			if (looping.length === 0) break;
		}
		assert.deepEqual(looping, [], "a re-render reflects nothing: each parent renders once");
	});
});
