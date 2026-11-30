// What a session's agent gets from what it holds (`agent-parts.ts`, target §6): the harness's own extensions first, then
// the always-installed ones, then each kind's extension under the kind's name, called also with nothing held; a kind
// given again replaced in place, keeping its position; nothing installed again for unchanged inputs; a refused install
// and a throwing part leave the kind out, reported; effects run before a part's new tasks are installed; `again` calls
// only its part again; providers composed into `Models`; environments and readiness from the parts.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, type TableItem } from "@earendil-works/p4/v1";
import {
	createModels,
	createRegistry,
	defineExtension,
	defineTask,
	defineTool,
	type Extension,
	fauxProvider,
	type HarnessPart,
	type HarnessSession,
	type HeldThing,
	type Holding,
	type Registry,
	type ThingHarness,
} from "@earendil-works/p4/v1/worker";
import { Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { obj } from "@earendil-works/pi-schema";
import { AgentParts, type Parts, type Plugins } from "../agent-parts.ts";
import { effectsOf } from "../effects.ts";

const SESSION: HarnessSession = {
	session: "s1",
	workspace: "s1",
	things: () => [],
	hold: () => {
		throw new Error("no session-scoped object here");
	},
	location: async () => undefined,
};

/** A tool named `name` (behind code mode by default: it declares a schema). */
const tool = (name: string) =>
	defineTool({
		name,
		description: name,
		parameters: obj({}),
		structuredOutputSchema: obj({}),
		execute: async () => ({ output: [], structuredOutput: {} }),
	});

/** A task named `name` that never runs here. */
const task = (name: string) =>
	defineTask<null, { phase: "run" }, null>({
		name,
		version: 1,
		initial: () => ({ phase: "run" }),
		phases: { run: async () => {} },
		abort: async () => {},
	});

/** A held thing of `kind` (the parts here read only its id). */
const held = (thing: string): HeldThing => ({ thing }) as unknown as HeldThing;

/** The parts table with `parts` by kind name, each from plugin `test`. */
const partsOf = (parts: Record<string, ThingHarness["part"]>): Parts =>
	new Map(Object.entries(parts).map(([kind, part]) => [kind, { value: { kind, part }, plugin: "test" }]));

/** The plugins table with `extensions` by name. */
const pluginsOf = (...extensions: Extension[]): Plugins =>
	new Map(extensions.map((value): [string, TableItem<Extension>] => [value.name, { value, plugin: "test" }]));

/** A holding of `things` by kind. */
const holdingOf = (things: Record<string, readonly HeldThing[]>): Holding => ({
	workspace: "s1",
	things: new Map(Object.entries(things)),
});

let registry: Registry;
let durable: Harness;
let publications: number;
let errors: unknown[];

beforeEach(async () => {
	registry = createRegistry();
	durable = await Harness.open(new MemoryStorage(), { models: createModels(), registry }, context);
	publications = 0;
	registry.subscribe(() => publications++);
	errors = [];
	mock.method(console, "error", (...args: unknown[]) => errors.push(args.join(" ")));
});

afterEach(async () => {
	mock.restoreAll();
	await durable.close(context);
});

/** Agent parts over the test's registry, with `own` extensions installed first. */
const agentParts = (own: readonly Extension[] = []) =>
	new AgentParts(registry, SESSION, own, effectsOf(durable), context);

/** The names installed, in order. */
const names = () =>
	registry
		.snapshot()
		.installed()
		.map(({ name }) => name);

describe("the kinds' extensions", () => {
	it("installs a part's extension under its kind's name, also with nothing held, with its namespace and tasks", () => {
		const parts = agentParts();
		const run = task("test.board.sweep");
		const seen: (readonly HeldThing[])[] = [];
		parts.apply(
			holdingOf({}),
			partsOf({
				"test.board": (things) => {
					seen.push(things);
					return { namespace: { name: "board", description: "Boards." }, tasks: [run] };
				},
			}),
		);
		assert.deepEqual(seen, [[]]);
		const installed = registry.snapshot().extension("test.board");
		assert.equal(installed?.namespace?.name, "board");
		assert.deepEqual(installed?.tasks, [run]);
		assert.deepEqual(installed?.tools, undefined);
	});

	it("replaces only the kind whose held things changed, in place, keeping its position; the others not called", () => {
		const parts = agentParts();
		const calls: string[] = [];
		const part = (kind: string) => (things: readonly HeldThing[]) => {
			calls.push(kind);
			return { tools: things.map(({ thing }) => tool(`${kind}_${thing}`)) };
		};
		const table = partsOf({ a: part("a"), b: part("b"), c: part("c") });
		// The holding keeps an unchanged kind's array: the same arrays for a and c.
		const [a, c] = [[], []];
		parts.apply(holdingOf({ a, b: [held("one")], c }), table);
		const [beforeA, beforeC] = [registry.snapshot().extension("a"), registry.snapshot().extension("c")];
		calls.length = 0;
		publications = 0;
		parts.apply(holdingOf({ a, b: [held("one"), held("two")], c }), table);
		assert.deepEqual(calls, ["b"]);
		assert.equal(publications, 1);
		assert.deepEqual(names(), ["a", "b", "c"]);
		assert.equal(registry.snapshot().extension("a"), beforeA);
		assert.equal(registry.snapshot().extension("c"), beforeC);
		assert.deepEqual(
			registry
				.snapshot()
				.extension("b")
				?.tools?.map(({ name }) => name),
			["b_one", "b_two"],
		);
	});

	it("changes nothing for the same holding and parts, and installs no new object for an equal result", () => {
		const parts = agentParts();
		const same = tool("same");
		const table = partsOf({ a: () => ({ tools: [same] }) });
		parts.apply(holdingOf({ a: [held("x")] }), table);
		const installed = registry.snapshot().extension("a");
		publications = 0;
		parts.apply(holdingOf({ a: [held("x")] }), table);
		assert.equal(publications, 0);
		assert.equal(registry.snapshot().extension("a"), installed);
	});

	it("appends a kind registered later and uninstalls one whose part is gone", () => {
		const parts = agentParts();
		parts.apply(holdingOf({}), partsOf({ a: () => ({}), b: () => ({}) }));
		parts.apply(holdingOf({}), partsOf({ b: () => ({}), c: () => ({}), a: () => ({}) }));
		assert.deepEqual(names(), ["a", "b", "c"]);
		parts.apply(holdingOf({}), partsOf({ c: () => ({}) }));
		assert.deepEqual(names(), ["c"]);
	});

	it("leaves a kind out when Durable refuses its extension, and reports it once", () => {
		const parts = agentParts();
		const shared = task("test.shared");
		const ok = { a: () => ({ tasks: [shared] }), b: () => ({}) };
		parts.apply(holdingOf({}), partsOf(ok));
		// b's new extension takes a's task name: refused; b was installed before and is left out now.
		const refusing = { ...ok, b: () => ({ tasks: [task("test.shared")] }) };
		parts.apply(holdingOf({ b: [held("x")] }), partsOf(refusing));
		parts.apply(holdingOf({ b: [held("y")] }), partsOf(refusing));
		assert.deepEqual(names(), ["a"]);
		assert.equal(errors.filter((line) => String(line).includes("b:")).length, 1);
	});

	it("gives a kind whose part throws nothing, reported, and keeps the others", () => {
		const parts = agentParts();
		const table = (fail: boolean) =>
			partsOf({
				a: () => ({}),
				b: () => {
					if (fail) throw new Error("broken part");
					return {};
				},
			});
		parts.apply(holdingOf({}), table(false));
		parts.apply(holdingOf({ b: [held("x")] }), table(true));
		assert.deepEqual(names(), ["a"]);
		assert.ok(errors.some((line) => String(line).includes("broken part")));
	});

	it("installs the harness's own extensions first, then the always-installed ones, then the kinds", () => {
		const parts = agentParts([defineExtension({ name: "fit-images" })]);
		parts.plugins(pluginsOf(defineExtension({ name: "dispatcher" })));
		parts.apply(holdingOf({}), partsOf({ a: () => ({}) }));
		assert.deepEqual(names(), ["fit-images", "dispatcher", "a"]);
	});
});

describe("the always-installed extensions", () => {
	it("replaces a new object of a name in place, appends a new name, uninstalls one gone, leaves a refused one out", () => {
		const parts = agentParts();
		const one = defineExtension({ name: "one", tasks: [task("test.one")] });
		parts.plugins(pluginsOf(one, defineExtension({ name: "two" })));
		const again = defineExtension({ name: "one" });
		parts.plugins(pluginsOf(again, defineExtension({ name: "two" }), defineExtension({ name: "three" })));
		assert.deepEqual(names(), ["one", "two", "three"]);
		assert.equal(registry.snapshot().extension("one"), again);
		parts.plugins(pluginsOf(again, defineExtension({ name: "bad", tasks: [task("pi.generation")] })));
		assert.deepEqual(names(), ["one"]);
		assert.ok(errors.some((line) => String(line).includes("plugin bad")));
	});
});

describe("effects", () => {
	it("runs a part's effect once before its new tasks are installed; ready waits for it", async () => {
		const parts = agentParts();
		const old = task("test.old");
		const renamed = task("test.renamed");
		const ran = Promise.withResolvers<void>();
		let effects = 0;
		const effect: NonNullable<HarnessPart["effect"]> = async (h, ctx) => {
			effects++;
			assert.equal(typeof h.commit, "function");
			assert.equal((h as unknown as { submit?: unknown }).submit, undefined);
			await h.inspect(ctx);
			await ran.promise;
		};
		parts.apply(holdingOf({}), partsOf({ a: () => ({ tasks: [old] }) }));
		const table = partsOf({ a: () => ({ tasks: [old, renamed], effect }) });
		parts.apply(holdingOf({ a: [held("x")] }), table);
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, [old]);
		let ready = false;
		const waiting = parts.ready(context).then(() => {
			ready = true;
		});
		await Promise.resolve();
		assert.equal(ready, false);
		ran.resolve();
		await waiting;
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, [old, renamed]);
		parts.apply(holdingOf({ a: [held("y")] }), table);
		assert.equal(effects, 1);
	});

	it("reports a failed effect, keeps the new tasks out, and runs it again at the part's next call", async () => {
		const parts = agentParts();
		let fail = true;
		const effect: NonNullable<HarnessPart["effect"]> = async () => {
			if (fail) throw new Error("effect failed");
		};
		const table = partsOf({ a: () => ({ tasks: [task("test.new")], effect }) });
		parts.apply(holdingOf({ a: [held("x")] }), table);
		await parts.ready(context);
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, []);
		assert.ok(errors.some((line) => String(line).includes("effect failed")));
		fail = false;
		parts.apply(holdingOf({ a: [held("y")] }), table);
		await parts.ready(context);
		assert.deepEqual(
			registry
				.snapshot()
				.extension("a")
				?.tasks?.map(({ definition }) => definition.name),
			["test.new"],
		);
	});
});

describe("again", () => {
	it("calls only that part again when it asks, and stops following once replaced or closed", () => {
		const parts = agentParts();
		const calls: string[] = [];
		let refresh: (() => void) | undefined;
		let stops = 0;
		const table = partsOf({
			a: () => {
				calls.push("a");
				return {
					again: (r) => {
						refresh = r;
						return () => void stops++;
					},
				};
			},
			b: () => {
				calls.push("b");
				return {};
			},
		});
		parts.apply(holdingOf({}), table);
		calls.length = 0;
		refresh?.();
		assert.deepEqual(calls, ["a"]);
		assert.equal(stops, 1);
		parts.close();
		assert.equal(stops, 2);
		refresh?.();
		assert.deepEqual(calls, ["a"]);
	});
});

describe("providers, environments, readiness", () => {
	it("composes the providers into a new Models when they change; a duplicate id is reported, the first kept", () => {
		const parts = agentParts();
		const one = fauxProvider({ provider: "one" });
		const two = fauxProvider({ provider: "one" });
		const first = parts.models;
		parts.apply(
			holdingOf({}),
			partsOf({
				a: () => ({ providers: [{ thing: "login-a", provider: one.provider }] }),
				b: () => ({ providers: [{ thing: "login-b", provider: two.provider }] }),
			}),
		);
		assert.notEqual(parts.models, first);
		assert.equal(parts.providerOf("login-a"), "one");
		assert.ok(errors.some((line) => String(line).includes("provider one")));
		const composed = parts.models;
		parts.apply(holdingOf({ c: [] }), partsOf({ a: () => ({ providers: [] }) }));
		assert.notEqual(parts.models, composed);
		assert.equal(parts.providerOf("login-a"), undefined);
	});

	it("answers the first kind's environment at a location, and waits for every kind's readiness", async () => {
		const parts = agentParts();
		const ready = Promise.withResolvers<void>();
		parts.apply(
			holdingOf({}),
			partsOf({
				a: () => ({ env: async () => undefined, ready: () => ready.promise }),
				b: () => ({ env: async (location) => ({ cwd: location.folder }) as never }),
			}),
		);
		assert.deepEqual(await parts.env({ machine: "m", folder: "/w" }, context), { cwd: "/w" });
		let done = false;
		const waiting = parts.ready(context).then(() => {
			done = true;
		});
		await Promise.resolve();
		assert.equal(done, false);
		ready.resolve();
		await waiting;
	});
});
