// Tests of a client host with its plugins (slice 11 §2, §4, decisions "Slice 11, P4" to "P6", p3 step 0a), over an
// in-memory link to a server serving the scripts object: the initial scripts loaded with the core facets, a new set
// applied in place (only changed scripts fetched; a failed one keeps its old facet and is tried again by the next set
// that has it), the stylesheets loaded before the reload and settled after it, a new base or an outdated server ending
// the client. Hot swap: nothing of the client keeps a replaced plugin's first script (a static client keeps none), and
// the host's reload state moves around each apply.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import * as chordNext from "../../src/index.ts";
import {
	type ClientStyles,
	constant,
	createHost,
	defineFacet,
	type FollowAttach,
	type FollowObserver,
	hostKind,
	local,
	memoryLinkPair,
	type RegisteredScript,
	type ReloadState,
	reloadState,
	type ScriptSet,
	type ScriptsState,
	type SocketEvents,
	startClient,
	str,
	WebScripts,
} from "../../src/index.ts";
import { scriptsFacet } from "../../src/node/surfaces/current.ts";
import { expectCollected } from "../support.ts";

type TestPrincipal = { readonly kind: "server" } | { readonly kind: "user"; readonly id: string };

const Greeting = local("test.greeting", { version: 1, params: {}, members: { text: str() } });

/**
 * A registered script of plugin `plugin` (digest `digest`) serving `Greeting` with `text`; `broken` throws instead,
 * and its first `failing` runs throw too.
 */
function script(plugin: string, digest: string, text: string, failing = 0): RegisteredScript {
	let fails = failing;
	return {
		plugin,
		digest,
		run: (require, module) => {
			if (text === "broken" || fails-- > 0) throw new Error("broken plugin");
			const chord = require("@test/chord") as typeof chordNext;
			const facet = chord.defineFacet((host) => host.serve(Greeting, () => ({ text: chord.constant(text) })));
			Object.assign(module, { exports: { default: facet } });
		},
	};
}

/** The set of `scripts` under base `base`, each with a stylesheet named after its digest. */
function setOf(base: string, scripts: readonly RegisteredScript[]): ScriptSet {
	return {
		base,
		combined: "/combined.js",
		plugins: scripts.map(({ plugin, digest }) => ({
			name: plugin,
			digest,
			url: `/${plugin}.${digest}.js`,
			css: `/${plugin}.${digest}.css`,
		})),
	};
}

/** What the test's server shows first: `scripts` under base B1, or that it still builds (`surface-build.ts`). */
function shownState(scripts: readonly RegisteredScript[] | "building"): ScriptsState {
	return scripts === "building" ? { kind: "building" } : { kind: "built", set: setOf("B1", scripts) };
}

/** What a test server's surface shows, as a surface build does: followed by its scripts object (`attach`). */
class Shown {
	state: ScriptsState;
	readonly #observers = new Set<FollowObserver<unknown>>();

	constructor(state: ScriptsState) {
		this.state = state;
	}

	readonly attach: FollowAttach<ScriptsState> = async (observer) => {
		this.#observers.add(observer);
		return { value: this.state, detach: () => void this.#observers.delete(observer) };
	};

	show(state: ScriptsState): void {
		this.state = state;
		for (const observer of this.#observers) {
			observer.advance({ kind: "value", value: state, ops: [["r", state]], retired: false }, context);
		}
	}
}

/** What each test server's surface shows. */
const shownBy = new WeakMap<object, Shown>();

/** Shows `set` (or that it builds again) on `server`'s surface, and lets the frame reach its holders. */
async function show(server: object, set: ScriptSet | "building"): Promise<void> {
	shownBy.get(server)!.show(set === "building" ? { kind: "building" } : { kind: "built", set });
	await new Promise((resolve) => setTimeout(resolve, 0));
}

/** A timer of the client's environment the test fires itself: its pause and its callback. */
type ManualTimer = { readonly ms: number; readonly fire: () => void };

/**
 * A server serving `WebScripts` with `initial`, and a client started against it with `scripts` available to fetch;
 * `failing` fetches fail first (a network error), `manual` collects the environment's timers instead of running them.
 */
async function setup(
	initial: readonly RegisteredScript[],
	available: readonly RegisteredScript[] = [],
	more: {
		readonly failing?: number;
		readonly manual?: ManualTimer[];
		readonly styles?: ClientStyles;
		readonly follow?: false;
		/** The server never answers: the client's sockets never open. */
		readonly offline?: true;
		/** The set the server shows from the start (default: `initial`'s); `building`: none yet. */
		readonly shown?: readonly RegisteredScript[] | "building";
		/** Holds the server's base answers until it settles (a slow network). */
		readonly baseAnswers?: Promise<void>;
		readonly limits?: chordNext.PartLimits;
	} = {},
) {
	let failing = more.failing ?? 0;
	const server = createHost<TestPrincipal>({
		address: hostKind("server")(),
		principal: { kind: "server" },
		onError: () => {},
	});
	const shown = new Shown(shownState(more.shown ?? initial));
	shownBy.set(server, shown);
	await server.load([{ name: "chord.web", facet: scriptsFacet<TestPrincipal>("web", shown) }], context);
	const fetched: string[] = [];
	const errors: chordNext.ClientError[] = [];
	const outdated: string[] = [];
	const sockets: { events: SocketEvents; link: chordNext.Link }[] = [];
	let serverBase = "B1";
	const asked: string[] = [];
	const states: chordNext.ConnectionState[] = [];
	const client = await startClient<TestPrincipal>({
		scripts: WebScripts,
		base: "B1",
		initial,
		modules: { "@test/chord": chordNext },
		core: [
			{ name: "@test/core", facet: defineFacet((host) => host.serve(Echo, () => ({ text: constant("core") }))) },
		],
		open: (events) => {
			const [mine, theirs] = memoryLinkPair();
			sockets.push({ events, link: mine });
			if (more.offline === true) return mine;
			server.accept(theirs, { principal: { kind: "user", id: "u" } }, context);
			queueMicrotask(() => events.opened());
			return mine;
		},
		fetchScript: async (entry) => {
			fetched.push(entry.url);
			if (failing > 0) {
				failing--;
				throw new Error(`${entry.url}: network error`);
			}
			const found = available.find(({ plugin, digest }) => plugin === entry.name && digest === entry.digest);
			if (found === undefined) throw new Error(`no ${entry.url}`);
			return found;
		},
		serverBase: async () => {
			asked.push(serverBase);
			await more.baseAnswers;
			return serverBase;
		},
		// With the connection state then: the loop has stopped (`waiting`) before the app starts over.
		outdated: () => outdated.push(`outdated (${states.at(-1)})`),
		onConnection: (state) => states.push(state),
		...(more.styles === undefined ? {} : { styles: more.styles }),
		...(more.follow === undefined ? {} : { follow: more.follow }),
		...(more.limits === undefined ? {} : { limits: more.limits }),
		environment: {
			now: () => Date.now(),
			after: (ms, callback) => {
				if (more.manual !== undefined) {
					const timer = { ms, fire: callback };
					more.manual.push(timer);
					return () => {
						const at = more.manual?.indexOf(timer) ?? -1;
						if (at >= 0) more.manual?.splice(at, 1);
					};
				}
				const timer = setTimeout(callback, ms);
				return () => clearTimeout(timer);
			},
			online: () => true,
			onWake: () => () => {},
		},
		onError: (error) => errors.push(error),
	});
	return {
		server,
		client,
		fetched,
		errors,
		outdated,
		sockets,
		asked,
		setServerBase: (base: string) => {
			serverBase = base;
		},
	};
}

const Echo = local("test.echo", { version: 1, params: {}, members: { text: str() } });

/** Waits until `check` holds. */
async function until(check: () => boolean): Promise<void> {
	for (let index = 0; index < 200 && !check(); index++) await new Promise((resolve) => setTimeout(resolve, 5));
	expect(check()).toBe(true);
}

describe("loading", () => {
	it("loads the initial scripts with the core facets", async () => {
		const { client, fetched, server } = await setup([script("@test/a", "d1", "hello")]);
		expect((await client.host.get(Greeting, {}, context)).text.value).toBe("hello");
		expect((await client.host.get(Echo, {}, context)).text.value).toBe("core");
		expect(fetched).toEqual([]);
		await client.stop(context);
		await server.close(context);
	});
});

describe("starting offline", () => {
	it("starts with its initial scripts while the server does not answer", async () => {
		const { client, server, sockets } = await setup([script("notes", "d1", "one")], [], { offline: true });
		expect(sockets.length).toBeGreaterThan(0);
		const greeting = await client.host.get(Greeting, {}, context);
		expect(greeting.text.value).toBe("one");
		greeting.release();
		await client.stop(context);
		await server.close(context);
	});
});

describe("applying a new set in place", () => {
	it("applies the set the server shows when it starts following, though no frame brought it", async () => {
		const a1 = script("@test/a", "d1", "hello");
		const a2 = script("@test/a", "d2", "hello again");
		const { client, fetched, server } = await setup([a1], [a2], { shown: [a2] });
		const greeting = await client.host.get(Greeting, {}, context);
		await until(() => greeting.text.value === "hello again");
		expect(fetched).toEqual(["/@test/a.d2.js"]);
		await client.stop(context);
		await server.close(context);
	});

	// ERNDL-1548 round 1 (Astra 2): a registered script binds no directory, so an unchanged one is never evaluated again.
	it("fetches only changed scripts, reloads the host, keeps an unchanged plugin's facet", async () => {
		let evaluations = 0;
		const stable: RegisteredScript = {
			plugin: "@test/stable",
			digest: "same",
			run: (require, module) => {
				evaluations++;
				const chord = require("@test/chord") as typeof chordNext;
				Object.assign(module, { exports: { default: chord.defineFacet(() => {}) } });
			},
		};
		const a1 = script("@test/a", "d1", "hello");
		const a2 = script("@test/a", "d2", "hello again");
		const { client, fetched, server } = await setup([stable, a1], [a2]);
		const greeting = await client.host.get(Greeting, {}, context);
		expect(evaluations).toBe(1);
		await show(server, setOf("B1", [stable, a2]));
		await until(() => greeting.text.value === "hello again");
		expect(fetched).toEqual(["/@test/a.d2.js"]);
		expect(evaluations).toBe(1);
		await client.stop(context);
		await server.close(context);
	});

	it("keeps a plugin's old facet when its new script fails, and reports it", async () => {
		const a1 = script("@test/a", "d1", "hello");
		const broken = script("@test/a", "d2", "broken");
		const { client, server, errors } = await setup([a1], [broken]);
		const greeting = await client.host.get(Greeting, {}, context);
		await show(server, setOf("B1", [broken]));
		await until(() => errors.length > 0);
		expect(errors[0]).toMatchObject({ kind: "plugins", failed: [{ plugin: "@test/a" }] });
		expect(greeting.text.value).toBe("hello");
		await client.stop(context);
		await server.close(context);
	});
});

describe("the script each plugin runs (p3 step 0a)", () => {
	it("tries a failed plugin's script again when a reconnect's snapshot has it, not taken as applied", async () => {
		const a1 = script("@test/a", "d1", "hello");
		const flaky = script("@test/a", "d2", "hello again", 1);
		const { client, server, errors, fetched, sockets } = await setup([a1], [flaky]);
		const greeting = await client.host.get(Greeting, {}, context);
		await show(server, setOf("B1", [flaky]));
		await until(() => errors.some(({ kind }) => kind === "plugins"));
		expect(greeting.text.value).toBe("hello");
		sockets[0]!.link.close();
		await until(() => greeting.text.value === "hello again");
		expect(fetched).toEqual(["/@test/a.d2.js", "/@test/a.d2.js"]);
		await client.stop(context);
		await server.close(context);
	});
});

describe("stylesheets around an update (p3 step 0a)", () => {
	/** A `ClientStyles` writing what it is asked into `calls`, its loads finishing when the test says. */
	function recording() {
		const calls: string[] = [];
		let loaded = (): void => {};
		const styles: ClientStyles = {
			prepare: async (set) => {
				calls.push(`prepare ${set.plugins.map(({ css }) => css).join(" ")}`);
				await new Promise<void>((resolve) => {
					loaded = resolve;
				});
			},
			settle: (set, kept) => calls.push(`settle ${set.plugins.length} kept [${[...kept].join(" ")}]`),
		};
		return { calls, styles, load: () => loaded() };
	}

	it("loads the new stylesheets before the reload, then settles them with the plugins that kept their old code", async () => {
		const a1 = script("@test/a", "d1", "hello");
		const a2 = script("@test/a", "d2", "hello again");
		const broken = script("@test/b", "e2", "broken");
		const { calls, styles, load } = recording();
		const { client, server } = await setup([a1, script("@test/b", "e1", "b")], [a2, broken], { styles });
		const greeting = await client.host.get(Greeting, {}, context);
		await show(server, setOf("B1", [a2, broken]));
		await until(() => calls.length === 1);
		// The new code waits for its stylesheets.
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(greeting.text.value).toBe("hello");
		load();
		await until(() => calls.length === 2);
		expect(calls).toEqual(["prepare /@test/a.d2.css /@test/b.e2.css", "settle 2 kept [@test/b]"]);
		await client.stop(context);
		await server.close(context);
	});

	it("ends the wait for stylesheets at the client's stop: the update stops there", async () => {
		const a1 = script("@test/a", "d1", "hello");
		const a2 = script("@test/a", "d2", "hello again");
		const calls: string[] = [];
		const styles: ClientStyles = {
			prepare: (set, signal) =>
				new Promise<void>((resolve) => {
					calls.push(`prepare ${set.plugins.length}`);
					signal.addEventListener("abort", () => resolve());
				}),
			settle: () => calls.push("settle"),
		};
		const { client, server } = await setup([a1], [a2], { styles });
		const greeting = await client.host.get(Greeting, {}, context);
		await show(server, setOf("B1", [a2]));
		await until(() => calls.length === 1);
		expect(greeting.text.value).toBe("hello");
		await client.stop(context);
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(calls).toEqual(["prepare 1"]);
		await server.close(context);
	});
});

describe("a failed update (audit F7)", () => {
	it("tries a set whose script did not load again after 1 s, then 2 s, until it applies", async () => {
		const a1 = script("@test/a", "d1", "hello");
		const a2 = script("@test/a", "d2", "hello again");
		const timers: ManualTimer[] = [];
		const { client, server, errors, fetched } = await setup([a1], [a2], { failing: 2, manual: timers });
		const greeting = await client.host.get(Greeting, {}, context);
		const retries = () => timers.filter(({ ms }) => ms === 1000 || ms === 2000);
		await show(server, setOf("B1", [a2]));
		await until(() => retries().length === 1);
		expect(errors.map(({ kind }) => kind)).toEqual(["update_failed"]);
		expect(retries()[0]!.ms).toBe(1000);
		retries()[0]!.fire();
		await until(() => retries().some(({ ms }) => ms === 2000));
		expect(errors.map(({ kind }) => kind)).toEqual(["update_failed", "update_failed"]);
		retries()
			.find(({ ms }) => ms === 2000)!
			.fire();
		await until(() => greeting.text.value === "hello again");
		expect(fetched).toEqual(["/@test/a.d2.js", "/@test/a.d2.js", "/@test/a.d2.js"]);
		await client.stop(context);
		await server.close(context);
	});

	it("drops the retry of a set a newer one replaced, and applies the newer one", async () => {
		const a1 = script("@test/a", "d1", "hello");
		const a2 = script("@test/a", "d2", "hello again");
		const a3 = script("@test/a", "d3", "hello at last");
		const timers: ManualTimer[] = [];
		const { client, server, fetched } = await setup([a1], [a2, a3], { failing: 1, manual: timers });
		const greeting = await client.host.get(Greeting, {}, context);
		await show(server, setOf("B1", [a2]));
		await until(() => timers.some(({ ms }) => ms === 1000));
		await show(server, setOf("B1", [a3]));
		await until(() => greeting.text.value === "hello at last");
		// The retry was cancelled with the newer set: nothing is left to fire.
		expect(timers.some(({ ms }) => ms === 1000)).toBe(false);
		expect(fetched).toEqual(["/@test/a.d2.js", "/@test/a.d3.js"]);
		await client.stop(context);
		await server.close(context);
	});
});

describe("outdated clients", () => {
	it("calls outdated for a set with another base", async () => {
		const { client, server, outdated } = await setup([]);
		await show(server, setOf("B2", []));
		await until(() => outdated.length === 1);
		await client.stop(context);
		await server.close(context);
	});

	it("asks the server's base at a reconnect: another one stops the loop, then calls outdated", async () => {
		const { client, server, outdated, sockets, setServerBase } = await setup([]);
		setServerBase("B2");
		sockets[0]!.link.close();
		await until(() => outdated.length === 1);
		await new Promise((resolve) => setTimeout(resolve, 400));
		expect([sockets.length <= 2, outdated]).toEqual([true, ["outdated (waiting)"]]);
		await client.stop(context);
		await server.close(context);
	});

	it("a slow base answer after the next link opened: that link ends before outdated is called", async () => {
		const gate = Promise.withResolvers<void>();
		const { client, server, outdated, sockets, setServerBase } = await setup([], [], { baseAnswers: gate.promise });
		setServerBase("B2");
		sockets[0]!.link.close();
		await until(() => sockets.length === 2);
		await new Promise((resolve) => setTimeout(resolve, 50));
		gate.resolve();
		await until(() => outdated.length === 1);
		expect(outdated).toEqual(["outdated (waiting)"]);
		await client.stop(context);
		await server.close(context);
	});
});

describe("a server still building its surface", () => {
	// styles.test.ts' reconnect case failed when the page reconnected before the restarted server's build: the page took
	// the building state for another base and reloaded, losing the state it had.
	it("applies nothing while the server shows it builds, then the first set that follows", async () => {
		const a1 = script("@test/a", "d1", "hello");
		const a2 = script("@test/a", "d2", "hello again");
		const { client, server, outdated } = await setup([a1], [a2], { shown: "building" });
		const greeting = await client.host.get(Greeting, {}, context);
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect([greeting.text.value, outdated]).toEqual(["hello", []]);
		await show(server, setOf("B1", [a2]));
		await until(() => greeting.text.value === "hello again");
		expect(outdated).toEqual([]);
		await client.stop(context);
		await server.close(context);
	});

	it("a reconnect finding the server building calls no outdated; a plugin that kept its old code loads with the first set", async () => {
		const a1 = script("@test/a", "d1", "hello");
		const a2 = script("@test/a", "d2", "hello again", 1);
		const { client, server, outdated, errors, sockets } = await setup([a1], [a2]);
		const greeting = await client.host.get(Greeting, {}, context);
		await show(server, setOf("B1", [a2]));
		await until(() => errors.some(({ kind }) => kind === "plugins"));
		expect(greeting.text.value).toBe("hello");
		// The server restarts: its scripts object shows that it builds until its build publishes the first set.
		await show(server, "building");
		sockets[0]!.link.close();
		await until(() => sockets.length === 2);
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(outdated).toEqual([]);
		await show(server, setOf("B1", [a2]));
		await until(() => greeting.text.value === "hello again");
		expect(outdated).toEqual([]);
		await client.stop(context);
		await server.close(context);
	});
});

describe("part limits", () => {
	it("takes parts from the server within the limits it was given, and none past them", async () => {
		const a1 = script("@test/a", "d1", "hello");
		const a2 = script("@test/a", "d2", "hello again");
		const within = await setup([a1], [a2], { shown: [a2], limits: { part: 1024 * 1024 } });
		const greeting = await within.client.host.get(Greeting, {}, context);
		await until(() => greeting.text.value === "hello again");
		await within.client.stop(context);
		await within.server.close(context);
		// The scripts object's set is past 32 bytes: the client never gets it, so it keeps the code it started with.
		const past = await setup([a1], [a2], { shown: [a2], limits: { part: 32 } });
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(past.fetched).toEqual([]);
		expect((await past.client.host.get(Greeting, {}, context)).text.value).toBe("hello");
		await past.client.stop(context);
		await past.server.close(context);
	});
});

describe("a static client (follow: false)", () => {
	it("applies no new set and is never outdated by one", async () => {
		const one = script("notes", "d1", "one");
		const { client, server, fetched, outdated } = await setup([one], [script("notes", "d2", "two")], {
			follow: false,
		});
		await show(server, setOf("B1", [script("notes", "d2", "two")]));
		await show(server, setOf("B2", []));
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect([fetched, outdated]).toEqual([[], []]);
		const greeting = await client.host.get(Greeting, {}, context);
		expect(greeting.text.value).toBe("one");
		greeting.release();
		await client.stop(context);
		await server.close(context);
	});

	it("reconnects without asking the server's base", async () => {
		const { client, server, outdated, sockets, asked, setServerBase } = await setup([], [], { follow: false });
		setServerBase("B2");
		sockets[0]!.link.close();
		await until(() => sockets.length === 2);
		expect([asked, outdated]).toEqual([[], []]);
		await client.stop(context);
		await server.close(context);
	});
});

describe("the initial scripts and the reloads (hot swap)", () => {
	/** A client started with plugin `@test/a`'s first script, of which only a weak reference to its function is kept. */
	async function startedWithFirst(available: readonly RegisteredScript[], more: { readonly follow?: false } = {}) {
		const first = script("@test/a", "d1", "hello");
		const run = new WeakRef(first.run);
		return { run, ...(await setup([first], available, more)) };
	}

	it("keeps no replaced plugin's first script: its function is collected once the new one runs", async () => {
		const { run, client, server } = await startedWithFirst([script("@test/a", "d2", "hello again")]);
		const greeting = await client.host.get(Greeting, {}, context);
		await show(server, setOf("B1", [script("@test/a", "d2", "hello again")]));
		await until(() => greeting.text.value === "hello again");
		greeting.release();
		await expectCollected(run);
		await client.stop(context);
		await server.close(context);
	});

	it("a static client keeps none of its scripts' functions while their plugins run", async () => {
		const { run, client, server } = await startedWithFirst([], { follow: false });
		const greeting = await client.host.get(Greeting, {}, context);
		await expectCollected(run);
		expect(greeting.text.value).toBe("hello");
		greeting.release();
		await client.stop(context);
		await server.close(context);
	});

	it("moves the host's reload state before an apply's reload and once it settled", async () => {
		const a2 = script("@test/a", "d2", "hello again");
		const { client, server } = await setup([script("@test/a", "d1", "hello")], [a2]);
		const greeting = await client.host.get(Greeting, {}, context);
		const state = reloadState(client.host);
		const seen: ReloadState[] = [];
		state.subscribe(() => seen.push(state.read()));
		await show(server, setOf("B1", [a2]));
		await until(() => seen.length === 2);
		expect(seen).toEqual([
			{ revision: 1, applying: true },
			{ revision: 2, applying: false },
		]);
		await until(() => greeting.text.value === "hello again");
		await client.stop(context);
		await server.close(context);
	});
});
