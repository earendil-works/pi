// The skills lists a session's worker holds (`skills-held.ts`), over a host serving a `SkillsList` the case answers: its
// first look ends when the case says, or it refuses. Pins (#13494: a session's first request went out without its
// skills): `ready` waits for the harness registry, a holder and the first look of the list of each location the
// conversations work at now, holding none for a change heard late; a list refused before its first look keeps nothing
// waiting; a list let go of gives nothing, one asked for early is kept, and a new holder holds them anew.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
	allow,
	type Context,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	deny,
	type Host,
	type PiRoamPrincipal,
	type Reference,
	Server,
	type Writable,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { withChordHost } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness, SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";
import { eventually } from "../../../test/until.ts";
import { ListedFolder } from "../listed-location.ts";
import { LINGER_MS } from "../location-lists.ts";
import { type Looked, lookedOf } from "../looked.ts";
import { promptPlugin } from "../plugin.ts";
import { SkillsHeld } from "../skills-held.ts";
import { FoundSkills, SkillsList } from "../skills-list.ts";
import { Box } from "./box.ts";
import { harnessStandIn, type Locations, stillPending } from "./harness-stand-in.ts";

/** The look of one folder's list, on the server, as the case sets it (`looks`). */
const LookAt = promptPlugin.local("test-look-at", {
	version: 1,
	params: { folder: ListedFolder },
	members: { looked: lookedOf(FoundSkills) },
});

const READING = { kind: "reading" } as const;
const FOUND: FoundSkills = {
	kind: "found",
	skills: [
		{
			name: "review",
			description: "Reviews code.",
			path: "/work/.pi/skills/review/SKILL.md",
			source: "project",
			disableModelInvocation: false,
		},
	],
	skipped: [],
};

const MACHINE = ids.thing("this-device", ThisDevice) as unknown as MachineId;
const at = (folder: string): Location => ({ machine: MACHINE, folder: ids.folder(folder) });
const WORK = at("/work");
const OLD = at("/old");

let host: Host<PiRoamPrincipal>;
/** Whether every list refuses. */
let refusing: boolean;
/** The looks of the lists asked for, by folder. */
let looks: Map<string, Writable<Looked<FoundSkills>>>;
/** Where the conversations work, and the harness that says so. */
let locations: Box<Locations>;
let harnesses: Box<OpenHarness | undefined>;
let skills: SkillsHeld;
/** The skills part's effect context. */
let effect: ReturnType<typeof withCancel>;
/** The lists held, in order: their params. */
let holds: unknown[];
/** Settles once a held list's look is waited for. */
let looking: PromiseWithResolvers<void>;
/** Called as a wait for a held list's look ends, before what waited goes on. */
let waited: (() => void) | undefined;

/** The session's objects as `hold` reads them: its workspace alone. */
const OBJECTS = { here: { info: { value: { workspace: ids.workspace("s1") } } } } as unknown as SessionObjects;

beforeEach(async () => {
	refusing = false;
	looks = new Map();
	host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		onError: (error) => assert.fail(error.kind),
	});
	const facet = defineFacet((facetHost) => {
		facetHost.serve(
			LookAt,
			({ folder }, self) => {
				const look = self.writable<Looked<FoundSkills>>(READING);
				looks.set(folder, look);
				return { looked: self.derive([look], ([looked]) => looked) };
			},
			// Warm for a list held again, as the server's own.
			{ linger: LINGER_MS },
		);
		facetHost.serve(SkillsList, ({ folder }, _p, _a, self) => ({ looked: self.get(LookAt, { folder }).looked }), {
			admit: () =>
				constant(refusing ? deny("no Work here") : allow({ kind: ThisDevice.name, within: "machine" as const })),
		});
	});
	await host.load([{ name: "pi.prompt", facet }], context);
	holds = [];
	looking = Promise.withResolvers();
	waited = undefined;
	const hostHold = host.hold.bind(host);
	mock.method(host, "hold", (...args: Parameters<typeof hostHold>) => {
		holds.push(args[1]);
		const ref = hostHold(...args) as Reference<typeof SkillsList>;
		const { looked } = ref;
		const watchLook = looked.watch.bind(looked);
		mock.method(looked, "watch", async (ctx: Context) => {
			looking.resolve();
			const watch = await watchLook(ctx);
			const stop = watch.stop.bind(watch);
			mock.method(watch, "stop", () => {
				waited?.();
				return stop();
			});
			return watch;
		});
		return ref;
	});
	locations = new Box<Locations>({ [ROOT_CONVERSATION]: WORK });
	harnesses = new Box<OpenHarness | undefined>(harnessStandIn(locations));
	skills = new SkillsHeld();
	effect = withCancel(context);
});

afterEach(async () => {
	effect.cancel();
	await host.close(context);
	mock.restoreAll();
});

/** Hands the holder over, as the skills part's effect does. */
const hold = () => skills.hold(OBJECTS, withChordHost(host, effect.context));

/** The look of `location`'s list, once it was asked for. */
const lookAt = async ({ folder }: Location): Promise<Writable<Looked<FoundSkills>>> =>
	(await eventually(
		() => looks.get(folder),
		(asked) => asked !== undefined,
	))!;

/**
 * What comes first: `ready` resolving, or a wait for a held list's look beginning. A `ready` that waits can't resolve
 * before the case lets it, one that doesn't never begins that wait.
 */
const firstOf = (ready: Promise<void>): Promise<"ready" | "looking"> =>
	Promise.race([ready.then(() => "ready" as const), looking.promise.then(() => "looking" as const)]);

// #13494: the first request of a session went out without its skills.
describe("the held skills' readiness (#13494)", () => {
	it("waits for the first look, whose skills are then there", async () => {
		skills.attach(harnesses);
		hold();
		skills.sync();
		const ready = skills.ready(context);
		const look = await lookAt(WORK);
		assert.equal(await firstOf(ready), "looking", "not ready while the first look runs");
		look.set(FOUND);
		await ready;
		assert.deepEqual(await skills.at(WORK, context), FOUND.skills);
	});

	it("waits for the harness registry", async () => {
		hold();
		const ready = skills.ready(context);
		assert.ok(await stillPending(ready), "not ready before the registry");
		skills.attach(harnesses);
		// As the worker does once it handed the registry over.
		skills.sync();
		(await lookAt(WORK)).set(FOUND);
		await ready;
	});

	it("waits for a holder", async () => {
		skills.attach(harnesses);
		const ready = skills.ready(context);
		assert.ok(await stillPending(ready), "not ready before a holder");
		hold();
		(await lookAt(WORK)).set(FOUND);
		await ready;
	});

	it("waits for the lists of the locations as they are now, before a sync hears of them", async () => {
		locations.set({});
		skills.attach(harnesses);
		hold();
		skills.sync();
		await skills.ready(context);
		locations.set({ [ROOT_CONVERSATION]: WORK });
		const ready = skills.ready(context);
		assert.equal(await firstOf(ready), "looking", "not ready before the current location's look");
		(await lookAt(WORK)).set(FOUND);
		await ready;
	});

	it("holds nothing for a change heard late, once the locations changed again", async () => {
		locations.set({});
		skills.attach(harnesses);
		hold();
		// The worker's follower, told of each change a turn after it.
		const watch = await locations.watch(context);
		const told = Promise.withResolvers<void>();
		let calls = 0;
		watch.start(async () => {
			skills.sync();
			if (++calls === 2) told.resolve();
		});
		locations.set({ [ROOT_CONVERSATION]: OLD });
		locations.set({ [ROOT_CONVERSATION]: WORK });
		const ready = skills.ready(context);
		(await lookAt(WORK)).set(FOUND);
		await ready;
		// A sync holds its lists before it returns.
		await told.promise;
		assert.deepEqual(holds, [{ workspace: ids.workspace("s1"), ...WORK }], "the earlier location's list never held");
	});

	it("resolves for a list refused before its first look, which gives no skills", async () => {
		refusing = true;
		skills.attach(harnesses);
		hold();
		await skills.ready(context);
		assert.equal(await skills.at(WORK, context), undefined);
	});
});

describe("the held skills' lists", () => {
	/** Holds `WORK`'s list, its first look done. */
	const found = async () => {
		skills.attach(harnesses);
		hold();
		(await lookAt(WORK)).set(FOUND);
		await skills.ready(context);
	};

	it("give no skills of a list let go of right after its look was found", async () => {
		await found();
		// The conversation moves away once `at` has the look, before it goes on.
		waited = () => {
			locations.set({});
			skills.sync();
		};
		assert.equal(await skills.at(WORK, context), undefined, "nothing of a list no longer held");
	});

	it("keep a list asked for before the follower heard of its location", async () => {
		await found();
		(await opened(OLD)).set(FOUND);
		locations.set({ [ROOT_CONVERSATION]: OLD });
		skills.sync();
		assert.deepEqual(await skills.at(OLD, context), FOUND.skills);
		assert.deepEqual(
			holds,
			[WORK, OLD].map((location) => ({ workspace: ids.workspace("s1"), ...location })),
			"each held once",
		);
	});

	it("are held anew under a new holder", async () => {
		await found();
		effect.cancel();
		assert.equal(await skills.at(WORK, context), undefined, "none without a holder");
		effect = withCancel(context);
		hold();
		await skills.ready(context);
		assert.deepEqual(await skills.at(WORK, context), FOUND.skills);
		assert.equal(holds.length, 2);
	});

	/** The look of `location`'s list, opened by a request's `at`. */
	const opened = async (location: Location) => {
		void skills.at(location, context);
		return lookAt(location);
	};
});
