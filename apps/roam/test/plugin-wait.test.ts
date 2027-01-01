// When a page says why a place can't show what another plugin gives (`src/api/v1/web/plugin-wait.ts`), over a stand-in
// page host and a mocked clock: only once the server settled, the page's scripts are current, the link stands and the
// grace went by since the last of these; anything under way takes it back; to an owner and to others; a page with no such
// place asks nothing.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { createHost, hostLanguage } from "@earendil-works/chord";
import { ChordError, type Contract, type Host, type MessageData, type Principal } from "@earendil-works/pi-roam/v1";
import type { HeldRef } from "../src/api/v1/web/held-store.ts";
import { pageScriptsOf } from "../src/api/v1/web/page-scripts.ts";
import { PLUGIN_GRACE_MS, PluginWait, pluginWaitOf, waitedFor } from "../src/api/v1/web/plugin-wait.ts";

type State = HeldRef["state"]["value"];

const VOICE = "acme.voice.voice";
const LIVE = { kind: "live" } as State;
const LOADING = { kind: "loading" } as State;
const MISMATCH = new ChordError({ code: "contract_mismatch", message: "m" });
const WITHIN = new ChordError({ code: "unavailable", reason: "version", message: "m" });
const ABSENT = new ChordError({ code: "unavailable", message: "m" });

/** A value as a reference's member gives it: read now, and watched. */
function watchable<T>(initial: T) {
	const values = new Set<() => void>();
	let value = initial;
	return {
		get value() {
			return value;
		},
		set(next: T) {
			value = next;
			for (const changed of values) changed();
		},
		watch: async () => ({
			start: (advance: (call: unknown) => Promise<void>) =>
				void values.add(() => void advance({ kind: "value", value })),
		}),
	};
}

let rollout: {
	state: ReturnType<typeof watchable<State>>;
	settled: ReturnType<typeof watchable<boolean>>;
	current: ReturnType<typeof watchable<boolean>>;
};
let off: ReturnType<typeof watchable<string[]>>;
let me: ReturnType<typeof watchable<object>>;
let infos: Map<string, ReturnType<typeof watchable<object | null>>>;
let scripts: { behind: boolean; move(behind: boolean): void };
let held: string[];
/** German titles, as a translation plugin gives them, and the page's language. */
let german: boolean;

const wait = () => {
	const host = {
		hold: (Type: Contract, { name }: { name: string }) => {
			held.push(Type.name);
			switch (Type.name) {
				case "pi.plugin-rollout":
					return rollout;
				case "pi.things.off-plugins":
					return { state: watchable(LIVE), names: off };
				case "pi.things.me":
					return { state: watchable(LIVE), me };
				default:
					if (!infos.has(name)) infos.set(name, watchable(infoOf(name)));
					return { state: watchable(LIVE), info: infos.get(name) };
			}
		},
		usableRegistry: () =>
			german ? { value: new Map([["de", new Map([["acme.voice", { title: "Stimme" }]])]]) } : undefined,
	} as unknown as Host<Principal>;
	const listeners = new Set<() => void>();
	scripts = {
		behind: false,
		move: (behind) => {
			scripts.behind = behind;
			for (const changed of listeners) changed();
		},
	};
	if (german) hostLanguage(host).set({ locale: "de-AT" } as never);
	return new PluginWait(host, {
		behind: () => scripts.behind,
		subscribe: (changed: () => void) => {
			listeners.add(changed);
			return () => listeners.delete(changed);
		},
	} as never);
};

const infoOf = (name: string) => (name.startsWith("acme.voice") ? { name, title: "Voice", version: "1.6.0" } : null);

const words = (message: MessageData | undefined) =>
	message === undefined ? undefined : [message.key, ...message.params];

/** Lets the stand-in's promises settle. */
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A watch of a page where a place waits for `name`, all settled and the grace over. */
async function told(name = VOICE): Promise<PluginWait> {
	const of = wait();
	of.follow(name, () => {});
	await turn();
	mock.timers.tick(PLUGIN_GRACE_MS);
	return of;
}

const SAID = ["versionNeeded", "Voice", "1.6.0", true];

beforeEach(() => {
	mock.timers.enable({ apis: ["setTimeout"] });
	rollout = { state: watchable(LIVE), settled: watchable(true), current: watchable(true) };
	off = watchable<string[]>([]);
	me = watchable<object>({ kind: "person", owner: true });
	infos = new Map();
	held = [];
	german = false;
});
afterEach(() => mock.timers.reset());

describe("what another plugin doesn't give", () => {
	it("is said once the grace went by with all settled, to those who follow; never before", async () => {
		const of = wait();
		let heard = 0;
		of.follow(VOICE, () => heard++);
		await turn();
		mock.timers.tick(PLUGIN_GRACE_MS - 1);
		assert.equal(of.said(VOICE, MISMATCH), undefined);
		off.set(["acme.voice"]);
		assert.equal(of.said(VOICE, ABSENT), undefined);
		off.set([]);
		assert.equal(heard, 0);
		mock.timers.tick(1);
		assert.deepEqual(words(of.said(VOICE, MISMATCH)), SAID);
		assert.equal(heard, 1);
		assert.deepEqual(words(of.said(VOICE, WITHIN)), ["versionNeededWithin", "Voice", true]);
	});

	it("waits as long as a rollout takes, however long, then its grace", async () => {
		rollout.settled.set(false);
		const of = await told();
		mock.timers.tick(20 * PLUGIN_GRACE_MS);
		assert.equal(of.said(VOICE, MISMATCH), undefined, "an apply under way");
		rollout.settled.set(true);
		mock.timers.tick(PLUGIN_GRACE_MS - 1);
		assert.equal(of.said(VOICE, MISMATCH), undefined);
		mock.timers.tick(1);
		assert.deepEqual(words(of.said(VOICE, MISMATCH)), SAID);
	});

	it("is taken back by a new rollout, the page's scripts on their way and the link's loss, each starting the grace anew", async () => {
		const of = wait();
		let heard: unknown;
		of.follow(VOICE, () => {
			heard = words(of.said(VOICE, MISMATCH));
		});
		await turn();
		const cases: [string, () => void, () => void][] = [
			["a rollout", () => rollout.settled.set(false), () => rollout.settled.set(true)],
			["its scripts", () => scripts.move(true), () => scripts.move(false)],
			["the link", () => rollout.state.set(LOADING), () => rollout.state.set(LIVE)],
		];
		for (const [what, starts, ends] of cases) {
			mock.timers.tick(PLUGIN_GRACE_MS);
			assert.deepEqual(heard, SAID, what);
			starts();
			assert.equal(heard, undefined, `${what}: told that it is taken back`);
			mock.timers.tick(PLUGIN_GRACE_MS);
			ends();
			mock.timers.tick(PLUGIN_GRACE_MS - 1);
			assert.equal(heard, undefined, `${what}: the grace starts at its end`);
			mock.timers.tick(1);
		}
	});

	it("names a plugin that is off, or not installed", async () => {
		const of = await told();
		assert.equal(of.said(VOICE, ABSENT), undefined, "there and on: it may yet come");
		off.set(["acme.voice"]);
		assert.deepEqual(words(of.said(VOICE, ABSENT)), ["pluginOff", "Voice", true]);
		const gone = await told("acme.gone.thing");
		assert.deepEqual(words(gone.said("acme.gone.thing", ABSENT)), ["pluginMissing", "acme.gone", true]);
	});

	it("waits the whole grace for a version once every plugin's code runs, also where the wait had begun", async () => {
		rollout.current.set(false);
		const of = wait();
		of.follow(VOICE, () => {});
		await turn();
		mock.timers.tick(PLUGIN_GRACE_MS - 1);
		rollout.current.set(true);
		mock.timers.tick(PLUGIN_GRACE_MS - 1);
		assert.equal(of.said(VOICE, MISMATCH), undefined);
		mock.timers.tick(1);
		assert.deepEqual(words(of.said(VOICE, MISMATCH)), SAID);
	});

	it("says nothing of a name of Pi Roam's own that is no plugin's", async () => {
		const of = await told("pi.session-access");
		assert.equal(of.said("pi.session-access", ABSENT), undefined);
	});

	it("tells who isn't an owner to ask one, and anyone as soon as that changes", async () => {
		me.set({ kind: "person", owner: false });
		const of = await told();
		assert.deepEqual(words(of.said(VOICE, MISMATCH)), ["versionNeeded", "Voice", "1.6.0", false]);
		me.set({ kind: "person", owner: true });
		assert.deepEqual(words(of.said(VOICE, MISMATCH)), SAID);
	});

	it("calls the plugin by its title in the page's language", async () => {
		german = true;
		assert.deepEqual(words((await told()).said(VOICE, MISMATCH)), ["versionNeeded", "Stimme", "1.6.0", true]);
	});

	// Astra: a hold that met another version went on saying "Update Voice".
	it("says that the plugin is off, or gone, to a place that met another version before", async () => {
		const of = await told();
		assert.deepEqual(words(of.said(VOICE, MISMATCH)), SAID);
		off.set(["acme.voice"]);
		for (const error of [MISMATCH, WITHIN]) {
			assert.deepEqual(words(of.said(VOICE, error)), ["pluginOff", "Voice", true]);
		}
		off.set([]);
		infos.get("acme.voice")!.set(null);
		assert.deepEqual(words(of.said(VOICE, MISMATCH)), ["pluginMissing", "acme.voice", true]);
	});

	// Opus: with an edit nobody applied in any plugin, no words came at all.
	it("says that a plugin is off while another's edit waits for an apply; a version only 10 s after none does", async () => {
		rollout.current.set(false);
		off.set(["acme.voice2"]);
		const of = await told();
		of.follow("acme.voice2.voice", () => {});
		await turn();
		assert.deepEqual(words(of.said("acme.voice2.voice", ABSENT)), ["pluginOff", "Voice", true]);
		assert.equal(of.said(VOICE, MISMATCH), undefined);
		rollout.current.set(true);
		mock.timers.tick(PLUGIN_GRACE_MS - 1);
		assert.equal(of.said(VOICE, MISMATCH), undefined);
		mock.timers.tick(1);
		assert.deepEqual(words(of.said(VOICE, MISMATCH)), SAID);
		rollout.current.set(false);
		assert.equal(of.said(VOICE, MISMATCH), undefined, "another edit");
		assert.ok(of.said("acme.voice2.voice", ABSENT) !== undefined, "the other stays");
	});

	// Astra: 400 places over 20 plugins were called 16,000 times.
	it("calls each place only when its words come or go", async () => {
		const of = wait();
		let calls = 0;
		for (let place = 0; place < 400; place++) of.follow(`acme.voice${place % 20}.voice`, () => calls++);
		await turn();
		assert.equal(calls, 0);
		mock.timers.tick(PLUGIN_GRACE_MS);
		assert.equal(calls, 400);
		infos.get("acme.voice3")!.set({ name: "acme.voice3", title: "Voice", version: "1.7.0" });
		assert.equal(calls, 420, "one plugin's answer: its own places");
	});

	it("asks the server nothing before a place waits so, then once for all of them", async () => {
		const of = wait();
		assert.deepEqual(held, []);
		for (let reader = 0; reader < 3; reader++) of.follow(VOICE, () => {});
		assert.deepEqual(held, ["pi.plugin-rollout", "pi.things.off-plugins", "pi.things.me", "pi.things.plugin-info"]);
	});
});

describe("waitedFor", () => {
	it("is a waiting hold's error; none for a transient failure, a broken object, a first load", () => {
		const failed = (kind: string) =>
			({ kind: "failed", cause: { kind, error: MISMATCH }, retryAt: undefined }) as unknown as State;
		assert.equal(waitedFor(failed("waiting")), MISMATCH);
		for (const state of [failed("transient"), failed("broken"), LOADING, LIVE])
			assert.equal(waitedFor(state), undefined);
	});
});

describe("a page's watch", () => {
	it("is one per page host, its scripts too", () => {
		const host = createHost({ onError: () => {} });
		assert.equal(pluginWaitOf(host), pluginWaitOf(host));
		assert.equal(pageScriptsOf(host), pageScriptsOf(host));
	});
});
