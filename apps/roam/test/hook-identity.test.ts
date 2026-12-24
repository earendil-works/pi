// The page hooks keep their identity while nothing changed (page.md, "Identity"), on the hooks probe's identity probes
// (`test/plugins/hooks-probe/identity.tsx`): every hook `/v1/web` and the built-in page contracts export
// (`test/web-hooks.ts`) has a fixture there or an exemption here naming why; each fixture's answer is the same object
// over five re-renders that change nothing, on a target page, an app page, with a list's rows ready (a Selection's and
// a thing held as an interface too), with holds denied, and for the machine's owner with the pickers, the "all" lists,
// a person's roles, Private's preview, a question and a session's hooks ready; and the pattern that loops on an unstable
// answer (a value memoized on it, reflected into a parent's state by an effect) reflects nothing on a re-render.
// A real change giving the next answer: `hook-fresh.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	Question,
	type SessionId,
	sessionOf,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, ids } from "@earendil-works/pi-roam/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "./hooks-world.ts";
import { BY } from "./things/kind-server.ts";
import { exportedHooks } from "./web-hooks.ts";

/** The exported hooks with no fixture, and why. */
const EXEMPT: Readonly<Record<string, string>> = {
	useChrome: "answers nothing",
	useCommand: "answers nothing",
	useCommandMenuChip: "answers nothing",
	useDefaultCommandScope: "answers nothing",
	useEvents: "answers nothing",
	useMakeState: "answers nothing",
	useMentionSearch: "answers nothing",
	usePageCommands: "answers nothing",
	usePhoneNavigation: "answers nothing",
	useTitleRowRegion: "answers nothing",
	useWarmCodeColors: "answers nothing",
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
		const exported = exportedHooks();
		const missing = exported.filter((name) => !fixtures.has(name) && EXEMPT[name] === undefined);
		assert.deepEqual(missing, [], "every exported hook has a fixture or an exemption");
		const stale = [...fixtures, ...Object.keys(EXEMPT)].filter((name) => !exported.includes(name));
		assert.deepEqual(stale, [], "no fixture or exemption names a hook no longer exported");
	});

	it("keep their identity on a target page", async () => {
		const counts = await identityAt(
			w,
			`/w/${w.pi}/${w.team}/t/${bell}`,
			{ view: "roam-test-hooks-probe.bell", w: w.team, t: bell },
			// `usePublicHref` once `PublicBase` answered: the function, the same while the origin is.
			{
				usePageView: "target",
				useThing: "ready",
				useThings: "ready",
				useWorkspace: "ready",
				useMe: "person",
				usePublicHref: "defined",
			},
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
			{
				useThings: "ready",
				usePeople: "ready",
				useArchived: "ready",
				useManagedThings: "ready",
				useSelection: "ready",
				useMe: "person",
			},
		);
		assertSame(counts);
	});

	it("keep their identity with their holds denied", async () => {
		const counts = await identityAt(
			w,
			`/w/${w.team}`,
			{ w: w.secret, t: bell },
			{ useWorkspace: "unavailable", useThings: "unavailable", useThing: "unavailable", useMe: "person" },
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

describe("the page hooks' identity, the owner's", { skip: BROWSER_SKIP }, () => {
	let w: HooksWorld;
	let bell: ThingId;
	let session: SessionId;

	beforeEach(async () => {
		// The machine's owner: every picker and the "all" lists answer, the agents picker reads its pages.
		w = await hooksWorld({ owner: true });
		bell = ids.thing(await w.bell());
		session = sessionOf(
			await w.store((s, ctx) =>
				s.makeWorkspace({ kind: SessionWorkspace.name, workspace: w.team, name: "Deploy", input: {}, by: BY }, ctx),
			),
		);
	});

	afterEach(() => closeChecked(w));

	it("keep their identity with the pickers, the all lists, a question and a session ready", async () => {
		const { request } = await w.page.server.host.root(async (ctx) => {
			return raiseAsServer(
				await ctx.get(Things, {}),
				Question,
				{
					workspace: w.team,
					by: { kind: "plugin", plugin: ids.plugin("roam-test-hooks-probe") },
					to: [w.page.as.person],
					why: "Review the deployment",
					input: { question: "Deploy now?" },
				},
				ctx,
			);
		}, context);
		const counts = await identityAt(
			w,
			`/w/${w.team}`,
			{ w: w.team, t: bell, s: session, request },
			{
				useRequest: "defined",
				useAgentsPicker: "ready",
				usePicker: "ready",
				useInviteLinks: "ready",
				useAllPeople: "ready",
				useAllGroups: "ready",
				useAllInviteLinks: "ready",
				useRolePlaces: "ready",
				useSelection: "ready",
				useSessionAgent: "ready",
				useMainConversation: "ready",
				usePaneConversations: "ready",
				useConversationLocation: "ready",
				useFailureWords: "defined",
				usePersonRoles: "ready",
				usePrivatePreview: "ready",
				useMe: "person",
			},
		);
		assertSame(counts);
	});
});
