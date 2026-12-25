// What a session's agent gets from what it holds (`agent-parts.ts`, `installs.ts`; target §6): the harness's own
// extensions and the always-installed ones first (their tools installed as a part's, one object per contribution, let
// go with it), then each kind's extension under the kind's name, called also with nothing held, and image fitting moved
// back to the end after each append; a kind's hooks only while one of its things is held; a kind given again
// replaced in place, keeping its position; nothing installed again for unchanged inputs; one owner per name; departures
// before arrivals; a refused install and a throwing part leave the kind out, reported, and a blocked one gets in once
// its blocker leaves; every call into a part guarded per kind; effects run once per kind and part, after the install
// that holds the new tasks back; `again` calls only its part again; providers of the installed kinds composed into
// `Models`; environments and readiness from the parts; a withdrawn holding clears the kinds.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { Harness, MemoryStorage } from "@earendil-works/pi-durable";
import {
	agentTool,
	BACKGROUND_CONTEXT as context,
	plugin,
	type TableItem,
	untilAborted,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	createModels,
	createRegistry,
	defineExtension,
	defineTask,
	type Extension,
	fauxProvider,
	hook,
	type Registry,
	ToolTask,
} from "@earendil-works/pi-roam/v1/worker";
import { obj } from "@earendil-works/pi-schema";
import { collected } from "../../../test/until.ts";
import {
	AgentParts,
	type InterfaceParts,
	type KindToolsTable,
	type Owners,
	type Parts,
	type Plugins,
	type Tables,
} from "../agent-parts.ts";
import type { Holding } from "../contract.worker.ts";
import { effectsOf } from "../effects.ts";
import type { HarnessPart, HeldThing, SessionObjects } from "../harness-part.ts";
import { defineTool } from "../harness-part.ts";
import type { Own } from "../installs.ts";
import { type InterfaceHarness, interfaceSlot, type KindPart } from "../thing-harness.ts";
import type { KindToolsEntry } from "../thing-tools.ts";

const testNames = plugin("test");

/** A live reference's state, as the agent parts read it. */
const LIVE = { value: { kind: "live" } };

/**
 * The session's objects the holdings here carry: the agent parts read only their states (the harness gives parts real
 * ones, only while both are live: `runtime.test.ts`), and compare them by identity.
 */
const PAIR = { here: { state: LIVE }, agent: { state: LIVE } } as Pick<Holding, "here" | "agent">;

/** A tool named `name` (behind code mode by default: it declares a schema). */
const tool = (name: string) =>
	defineTool({
		name,
		description: name,
		parameters: obj({}),
		structuredOutputSchema: obj({}),
		execute: async () => ({ output: [], structuredOutput: {} }),
	});

/** A direct tool named `name` (a kind's name with no agent form keeps no tool behind code mode: `tool-names.ts`). */
const directTool = (name: string) =>
	defineTool({
		name,
		description: name,
		parameters: obj({}),
		direct: true,
		execute: async () => ({ output: [] }),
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

/** The session's settings the readiness is asked with (one value throughout, unless a case changes it). */
const CHOSEN = Symbol("the settings");

/** No interface-wide parts. */
const NO_INTERFACES: InterfaceParts = new Map();

/**
 * The parts table with `parts` by kind name (`test.a`, or a bare `a`: the harness reads no kind's info), each from
 * plugin `test`.
 */
const partsOf = (parts: Record<string, KindPart>): Parts =>
	new Map(
		Object.entries(parts).map(([kind, part]) => [
			kind,
			{
				value: {
					kind: ids.kind(kind),
					info: testNames.thing(kind.replace(/^test\./, ""), { version: 1, ticks: {} }).info,
					part,
				},
				plugin: "test",
			},
		]),
	);

/** The plugins table with `extensions` by name. */
const pluginsOf = (...extensions: Extension[]): Plugins =>
	new Map(extensions.map((value): [string, TableItem<Extension>] => [value.name, { value, plugin: "test" }]));

/** A holding of `things` by kind. */
const holdingOf = (things: Record<string, readonly HeldThing[]>): Holding => ({
	...PAIR,
	things: new Map(Object.entries(things)),
});

/** The tables for `parts` and `interfaces`, one object per pair (no kind tools, no owners unless given). */
const tablesFor = new WeakMap<Parts, WeakMap<InterfaceParts, Tables>>();
const tablesOf = (parts: Parts, interfaces: InterfaceParts): Tables => {
	const byInterfaces = tablesFor.get(parts) ?? new WeakMap<InterfaceParts, Tables>();
	tablesFor.set(parts, byInterfaces);
	let tables = byInterfaces.get(interfaces);
	if (tables === undefined) {
		tables = { parts, interfaces, tools: new Map(), owners: {} };
		byInterfaces.set(interfaces, tables);
	}
	return tables;
};

let registry: Registry;
let durable: Harness;
let publications: number;
let errors: unknown[];

beforeEach(async () => {
	registry = createRegistry();
	durable = await Harness.open(new MemoryStorage(), { models: createModels(), registry }, context);
	publications = 0;
	composed = 0;
	registry.subscribe(() => publications++);
	errors = [];
	mock.method(console, "error", (...args: unknown[]) => errors.push(args.join(" ")));
});

afterEach(async () => {
	mock.restoreAll();
	await durable.close(context);
});

/** How many `Models` the parts composed. */
let composed = 0;

/** Agent parts over the test's registry: the harness's own `before` and `after` the always-installed `plugins`. */
const agentParts = (own: Partial<Own> = {}, plugins: Plugins = new Map(), readyMs = 10_000) =>
	new AgentParts(
		{
			registry,
			session: ids.session("s1"),
			own: { before: own.before ?? [], after: own.after ?? [] },
			plugins,
			effects: effectsOf(durable),
			composed: () => composed++,
			readyMs,
		},
		context,
	);

/** The names installed, in order. */
const names = () =>
	registry
		.snapshot()
		.installed()
		.map(({ name }) => name);

/** The interface-wide parts by interface name, then by plugin. */
const interfacesOf = (parts: Record<string, Record<string, KindPart>>): InterfaceParts =>
	new Map(
		Object.entries(parts).map(([name, byPlugin]) => [
			name,
			Object.entries(byPlugin).map(([plugin, part]) => ({
				value: {
					interface: { name: ids.kind(name), version: 1, fingerprint: "f" },
					part: part as unknown as InterfaceHarness["part"],
				},
				plugin,
			})),
		]),
	);

describe("the kinds' extensions", () => {
	it("installs a part's extension under its kind's name, also with nothing held, with its namespace and tasks", () => {
		const parts = agentParts();
		const run = task("test.board.sweep");
		const seen: (readonly HeldThing[])[] = [];
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					"test.board": (things) => {
						seen.push(things);
						return { description: "Boards.", tasks: [run] };
					},
				}),
				NO_INTERFACES,
			),
		);
		assert.deepEqual(seen, [[]]);
		const installed = registry.snapshot().extension("test.board");
		assert.deepEqual(installed?.namespace, { name: "test__board", description: "Boards." });
		assert.deepEqual(installed?.tasks, [run]);
		assert.deepEqual(installed?.tools, undefined);
	});

	it("replaces only the kind whose held things changed, in place, keeping its position; the others not called", () => {
		const parts = agentParts();
		const calls: string[] = [];
		const part = (kind: string) => (things: readonly HeldThing[]) => {
			calls.push(kind);
			return { tools: things.map(({ thing }) => directTool(`${kind}_${thing}`)) };
		};
		const table = partsOf({ a: part("a"), b: part("b"), c: part("c") });
		// The holding keeps an unchanged kind's array: the same arrays for a and c.
		const [a, c] = [[], []];
		parts.apply(holdingOf({ a, b: [held("one")], c }), tablesOf(table, NO_INTERFACES));
		const [beforeA, beforeC] = [registry.snapshot().extension("a"), registry.snapshot().extension("c")];
		calls.length = 0;
		publications = 0;
		parts.apply(holdingOf({ a, b: [held("one"), held("two")], c }), tablesOf(table, NO_INTERFACES));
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
		const same = directTool("same");
		const table = partsOf({ a: () => ({ tools: [same] }) });
		parts.apply(holdingOf({ a: [held("x")] }), tablesOf(table, NO_INTERFACES));
		const installed = registry.snapshot().extension("a");
		publications = 0;
		parts.apply(holdingOf({ a: [held("x")] }), tablesOf(table, NO_INTERFACES));
		assert.equal(publications, 0);
		assert.equal(registry.snapshot().extension("a"), installed);
	});

	it("keeps the extension for an equivalent prompt: the same sections in a new list, no prompt and an empty list", () => {
		const parts = agentParts();
		const section = { key: "hello", render: () => "" };
		const prompts: HarnessPart["prompt"][] = [[section], [section], undefined, [], undefined];
		let i = 0;
		const table = partsOf({ a: () => ({ prompt: prompts[i] }) });
		parts.apply(holdingOf({ a: [held("0")] }), tablesOf(table, NO_INTERFACES));
		const first = registry.snapshot().extension("a");
		parts.apply(holdingOf({ a: [held(String(++i))] }), tablesOf(table, NO_INTERFACES));
		assert.equal(registry.snapshot().extension("a"), first);
		parts.apply(holdingOf({ a: [held(String(++i))] }), tablesOf(table, NO_INTERFACES));
		const none = registry.snapshot().extension("a");
		assert.notEqual(none, first);
		for (i = 3; i < 5; i++) parts.apply(holdingOf({ a: [held(String(i))] }), tablesOf(table, NO_INTERFACES));
		assert.equal(registry.snapshot().extension("a"), none);
	});

	it("appends a kind registered later and uninstalls one whose part is gone", () => {
		const parts = agentParts();
		parts.apply(holdingOf({}), tablesOf(partsOf({ a: () => ({}), b: () => ({}) }), NO_INTERFACES));
		parts.apply(holdingOf({}), tablesOf(partsOf({ b: () => ({}), c: () => ({}), a: () => ({}) }), NO_INTERFACES));
		assert.deepEqual(names(), ["a", "b", "c"]);
		parts.apply(holdingOf({}), tablesOf(partsOf({ c: () => ({}) }), NO_INTERFACES));
		assert.deepEqual(names(), ["c"]);
	});

	it("leaves a kind out when Durable refuses its extension, and reports it once", () => {
		const parts = agentParts();
		const shared = task("test.shared");
		const ok = { a: () => ({ tasks: [shared] }), b: () => ({}) };
		parts.apply(holdingOf({}), tablesOf(partsOf(ok), NO_INTERFACES));
		// b's new extension takes a's task name: refused; b was installed before and is left out now.
		const refusing = { ...ok, b: () => ({ tasks: [task("test.shared")] }) };
		parts.apply(holdingOf({ b: [held("x")] }), tablesOf(partsOf(refusing), NO_INTERFACES));
		parts.apply(holdingOf({ b: [held("y")] }), tablesOf(partsOf(refusing), NO_INTERFACES));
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
		parts.apply(holdingOf({}), tablesOf(table(false), NO_INTERFACES));
		parts.apply(holdingOf({ b: [held("x")] }), tablesOf(table(true), NO_INTERFACES));
		assert.deepEqual(names(), ["a"]);
		assert.ok(errors.some((line) => String(line).includes("broken part")));
	});

	it("reports a part that stays broken once, and again when it breaks after working in between", () => {
		const parts = agentParts();
		const table = (fail: boolean) =>
			partsOf({
				b: () => {
					if (fail) throw new Error("broken part");
					return {};
				},
			});
		const reports = () => errors.filter((line) => String(line).includes("broken part")).length;
		parts.apply(holdingOf({ b: [held("1")] }), tablesOf(table(true), NO_INTERFACES));
		parts.apply(holdingOf({ b: [held("2")] }), tablesOf(table(true), NO_INTERFACES));
		assert.equal(reports(), 1, "broken twice in a row: once");
		parts.apply(holdingOf({ b: [held("3")] }), tablesOf(table(false), NO_INTERFACES));
		parts.apply(holdingOf({ b: [held("4")] }), tablesOf(table(true), NO_INTERFACES));
		assert.equal(reports(), 2, "broken again after working: reported again");
	});

	it("installs code mode's slot, the always-installed ones, the kinds, and image fitting last", () => {
		const fit = defineExtension({ name: "fit-images" });
		const parts = agentParts(
			{ before: [defineExtension({ name: "codemode" })], after: [fit] },
			pluginsOf(defineExtension({ name: "dispatcher" })),
		);
		assert.deepEqual(names(), ["codemode", "dispatcher", "fit-images"]);
		assert.equal(publications, 3, "one publication per extension at open");
		parts.apply(holdingOf({}), tablesOf(partsOf({ a: () => ({}) }), NO_INTERFACES));
		assert.deepEqual(names(), ["codemode", "dispatcher", "a", "fit-images"], "fit-images moved behind the kind");
		// An always-installed extension contributed later appends, and image fitting moves back behind it.
		parts.plugins(pluginsOf(defineExtension({ name: "dispatcher" }), defineExtension({ name: "late" })));
		assert.deepEqual(names(), ["codemode", "dispatcher", "a", "late", "fit-images"]);
		assert.equal(registry.snapshot().extension("fit-images"), fit);
	});

	it("moves image fitting only when a name is appended: a kind replaced in place moves nothing", () => {
		const parts = agentParts({ after: [defineExtension({ name: "fit-images" })] });
		const table = partsOf({ a: (things) => ({ tools: things.map(({ thing }) => directTool(`a_${thing}`)) }) });
		parts.apply(holdingOf({}), tablesOf(table, NO_INTERFACES));
		publications = 0;
		parts.apply(holdingOf({ a: [held("x")] }), tablesOf(table, NO_INTERFACES));
		assert.equal(publications, 1, "one publication for a replacement");
		assert.deepEqual(names(), ["a", "fit-images"]);
	});
});

describe("a kind's hooks", () => {
	const guard = hook(ToolTask, { beforeTool: () => ({ block: "guarded" }) });
	const GUARD = [guard];

	it("installs a kind's hooks only while one of its things is held; letting the last go removes them", () => {
		const parts = agentParts();
		const table = partsOf({ a: () => ({ hooks: GUARD }) });
		parts.apply(holdingOf({}), tablesOf(table, NO_INTERFACES));
		assert.deepEqual(registry.snapshot().extension("a")?.hooks, undefined, "no hooks with nothing held");
		parts.apply(holdingOf({ a: [held("x")] }), tablesOf(table, NO_INTERFACES));
		assert.deepEqual(registry.snapshot().extension("a")?.hooks, GUARD, "the hooks while held");
		parts.apply(holdingOf({ a: [] }), tablesOf(table, NO_INTERFACES));
		assert.deepEqual(registry.snapshot().extension("a")?.hooks, undefined, "no hooks once let go");
	});

	it("installs nothing again for the same hook objects; new hooks replace in place, keeping the place", () => {
		const parts = agentParts();
		const table = partsOf({ a: () => ({ hooks: GUARD }), b: () => ({}) });
		parts.apply(holdingOf({ a: [held("x")] }), tablesOf(table, NO_INTERFACES));
		const installed = registry.snapshot().extension("a");
		publications = 0;
		parts.apply(holdingOf({ a: [held("x"), held("y")] }), tablesOf(table, NO_INTERFACES));
		assert.equal(publications, 0, "the same hooks reinstall nothing");
		assert.equal(registry.snapshot().extension("a"), installed);
		// A reload: a new part function with new hook objects.
		const other = [hook(ToolTask, { beforeTool: () => undefined })];
		parts.apply(
			holdingOf({ a: [held("x")] }),
			tablesOf(partsOf({ a: () => ({ hooks: other }), b: () => ({}) }), NO_INTERFACES),
		);
		assert.equal(publications, 1);
		assert.deepEqual(registry.snapshot().extension("a")?.hooks, other, "the new hooks replace the old");
		assert.deepEqual(names(), ["a", "b"]);
	});

	it("gives an interface-wide part's hooks only while one of its things is held", () => {
		const parts = agentParts();
		const interfaces: InterfaceParts = new Map([
			[
				"test.machine",
				[
					{
						value: {
							interface: { name: ids.kind("test.machine"), version: 1, fingerprint: "f" },
							part: () => ({ hooks: GUARD }),
						},
						plugin: "p",
					},
				],
			],
		]);
		const box = { thing: "x", kind: "test.box", implements: "test.machine", depth: 0 } as unknown as HeldThing;
		parts.apply(holdingOf({}), tablesOf(new Map(), interfaces));
		assert.deepEqual(registry.snapshot().extension("test.machine@p")?.hooks, undefined, "none with nothing held");
		// The holding lists the part's things at its slot.
		parts.apply(holdingOf({ [interfaceSlot("test.machine", "p")]: [box] }), tablesOf(new Map(), interfaces));
		assert.deepEqual(registry.snapshot().extension("test.machine@p")?.hooks, GUARD, "the hooks while held");
	});

	it("keeps the hooks while an effect holds the new tasks back, and once every task is installed", async () => {
		const parts = agentParts();
		const ran = Promise.withResolvers<void>();
		const table = partsOf({ a: () => ({ hooks: GUARD, tasks: [task("test.new")], effect: () => ran.promise }) });
		parts.apply(holdingOf({ a: [held("x")] }), tablesOf(table, NO_INTERFACES));
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, []);
		assert.deepEqual(registry.snapshot().extension("a")?.hooks, GUARD, "the hooks while the effect runs");
		ran.resolve();
		await parts.ready(context, () => CHOSEN);
		assert.equal(registry.snapshot().extension("a")?.tasks?.length, 1);
		assert.deepEqual(registry.snapshot().extension("a")?.hooks, GUARD, "the hooks once every task is installed");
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
		parts.apply(holdingOf({}), tablesOf(partsOf({ a: () => ({ tasks: [old] }) }), NO_INTERFACES));
		const table = partsOf({ a: () => ({ tasks: [old, renamed], effect }) });
		parts.apply(holdingOf({ a: [held("x")] }), tablesOf(table, NO_INTERFACES));
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, [old]);
		let ready = false;
		const waiting = parts
			.ready(context, () => CHOSEN)
			.then(() => {
				ready = true;
			});
		await Promise.resolve();
		assert.equal(ready, false);
		ran.resolve();
		await waiting;
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, [old, renamed]);
		parts.apply(holdingOf({ a: [held("y")] }), tablesOf(table, NO_INTERFACES));
		assert.equal(effects, 1);
	});

	it("reports a failed effect, keeps the new tasks out, and runs it again at the part's next call", async () => {
		const parts = agentParts();
		let fail = true;
		const effect: NonNullable<HarnessPart["effect"]> = async () => {
			if (fail) throw new Error("effect failed");
		};
		const table = partsOf({ a: () => ({ tasks: [task("test.new")], effect }) });
		parts.apply(holdingOf({ a: [held("x")] }), tablesOf(table, NO_INTERFACES));
		await parts.ready(context, () => CHOSEN);
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, []);
		assert.ok(errors.some((line) => String(line).includes("effect failed")));
		fail = false;
		parts.apply(holdingOf({ a: [held("y")] }), tablesOf(table, NO_INTERFACES));
		await parts.ready(context, () => CHOSEN);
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
		parts.apply(holdingOf({}), tablesOf(table, NO_INTERFACES));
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
			tablesOf(
				partsOf({ a: () => ({ providers: [one.provider] }), b: () => ({ providers: [two.provider] }) }),
				NO_INTERFACES,
			),
		);
		assert.notEqual(parts.models, first);
		assert.equal(parts.models.getProvider("one"), one.provider);
		assert.ok(errors.some((line) => String(line).includes("provider one")));
		const before = parts.models;
		parts.apply(holdingOf({ c: [] }), tablesOf(partsOf({ a: () => ({ providers: [] }) }), NO_INTERFACES));
		assert.notEqual(parts.models, before);
		assert.equal(before.getProvider("one"), one.provider, "a running stream keeps the Models it took");
		assert.deepEqual(parts.models.getProviders(), []);
	});

	it("composes a new Models only when the installed kinds' providers change", () => {
		const parts = agentParts();
		const one = fauxProvider({ provider: "one" });
		const providers = [one.provider];
		const table = partsOf({
			a: () => ({ providers }),
			b: (things) => ({ tools: things.map(({ thing }) => directTool(thing)) }),
		});
		parts.apply(holdingOf({}), tablesOf(table, NO_INTERFACES));
		const models = parts.models;
		parts.apply(holdingOf({ b: [held("x")] }), tablesOf(table, NO_INTERFACES));
		assert.equal(parts.models, models);
		// Each new Models is told (the settings follower writes a model once the models have it).
		assert.equal(composed, 1);
	});

	it("takes no provider from a kind left out: a refused install, a losing name", () => {
		const parts = agentParts({}, pluginsOf(defineExtension({ name: "taken" })));
		const provider = (id: string) => [fauxProvider({ provider: id }).provider];
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					refused: () => ({
						prompt: [{ key: "Bad Key", render: () => "" }] as never,
						providers: provider("l1"),
					}),
					taken: () => ({ providers: provider("l2") }),
				}),
				NO_INTERFACES,
			),
		);
		assert.deepEqual(parts.models.getProviders(), []);
	});

	it("asks the next kind for an environment when one throws, reported", async () => {
		const parts = agentParts();
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					a: () => ({
						env: () => {
							throw new Error("env broke");
						},
					}),
					b: () => ({ env: async () => ({ cwd: "/b" }) as never }),
				}),
				NO_INTERFACES,
			),
		);
		assert.deepEqual(await parts.env({ machine: ids.thing("m"), folder: ids.folder("/w") }, context), { cwd: "/b" });
		assert.ok(errors.some((line) => String(line).includes("env broke")));
	});

	it("gives no environment from a kind left out, as it gives no providers: a losing name, a refused install", async () => {
		const env = (cwd: string) => async () => ({ cwd }) as never;
		// Opus's repro E: the kind's name is an always-installed extension's.
		const losing = agentParts({}, pluginsOf(defineExtension({ name: "test.machine" })));
		losing.apply(
			holdingOf({}),
			tablesOf(partsOf({ "test.machine": () => ({ env: env("/losing") }) }), NO_INTERFACES),
		);
		assert.equal(await losing.env({ machine: ids.thing("m"), folder: ids.folder("/w") }, context), undefined);
		// Opus's repro F: Durable refuses the kind's extension (its task is an always-installed one's).
		registry = createRegistry();
		const refused = agentParts({}, pluginsOf(defineExtension({ name: "p", tasks: [task("test.t")] })));
		refused.apply(
			holdingOf({}),
			tablesOf(partsOf({ k: () => ({ tasks: [task("test.t")], env: env("/refused") }) }), NO_INTERFACES),
		);
		assert.equal(registry.snapshot().extension("k"), undefined);
		assert.equal(await refused.env({ machine: ids.thing("m"), folder: ids.folder("/w") }, context), undefined);
		// Astra's: a losing kind ahead of an installed one leaves the environment to the installed one.
		registry = createRegistry();
		const both = agentParts({}, pluginsOf(defineExtension({ name: "k" })));
		both.apply(
			holdingOf({}),
			tablesOf(partsOf({ k: () => ({ env: env("/losing") }), ok: () => ({ env: env("/present") }) }), NO_INTERFACES),
		);
		assert.deepEqual(await both.env({ machine: ids.thing("m"), folder: ids.folder("/w") }, context), {
			cwd: "/present",
		});
	});

	it("reports a part whose ready fails and still waits for the others; a cancelled context rejects", async () => {
		const parts = agentParts();
		const slow = Promise.withResolvers<void>();
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					a: () => ({ ready: () => Promise.reject(new Error("ready broke")) }),
					b: () => ({
						ready: () => {
							throw new Error("ready threw");
						},
					}),
					c: () => ({ ready: () => slow.promise }),
				}),
				NO_INTERFACES,
			),
		);
		let done = false;
		const waiting = parts
			.ready(context, () => CHOSEN)
			.then(() => {
				done = true;
			});
		await settled();
		assert.equal(done, false);
		slow.resolve();
		await waiting;
		assert.ok(errors.some((line) => String(line).includes("ready broke")));
		assert.ok(errors.some((line) => String(line).includes("ready threw")));
		const stuck = agentParts();
		stuck.apply(
			holdingOf({}),
			tablesOf(
				partsOf({ a: () => ({ ready: (ctx) => untilAborted(ctx).then(() => ctx.abortSignal?.throwIfAborted()) }) }),
				NO_INTERFACES,
			),
		);
		const { context: cancelled, cancel } = withCancel(context);
		const rejected = assert.rejects(stuck.ready(cancelled, () => CHOSEN));
		cancel(new Error("caller gone"));
		await rejected;
	});

	it("lets the caller leave a part's ready that ignores its context", { timeout: 5000 }, async () => {
		const parts = agentParts();
		parts.apply(
			holdingOf({}),
			tablesOf(partsOf({ a: () => ({ ready: () => new Promise<void>(() => {}) }) }), NO_INTERFACES),
		);
		const { context: own, cancel } = withCancel(context);
		const rejected = assert.rejects(
			parts.ready(own, () => CHOSEN),
			/the caller went/,
		);
		cancel(new Error("the caller went"));
		await rejected;
	});

	it("waits for what the parts were given last: a give during the wait is waited for too", async () => {
		const parts = agentParts();
		const first = Promise.withResolvers<void>();
		const second = Promise.withResolvers<void>();
		const table = partsOf({ a: (things) => ({ ready: () => (things.length === 0 ? first : second).promise }) });
		parts.apply(holdingOf({}), tablesOf(table, NO_INTERFACES));
		let done = false;
		const waiting = parts
			.ready(context, () => CHOSEN)
			.then(() => {
				done = true;
			});
		parts.apply(holdingOf({ a: [held("x")] }), tablesOf(table, NO_INTERFACES));
		first.resolve();
		await settled();
		assert.equal(done, false);
		second.resolve();
		await waiting;
	});

	it("waits for an effect started during the wait without a new give (a name an always-installed one released)", async () => {
		const parts = agentParts({}, pluginsOf(defineExtension({ name: "k" })));
		const effect = Promise.withResolvers<void>();
		const ready = Promise.withResolvers<void>();
		let ran = false;
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					k: () => ({
						ready: () => ready.promise,
						effect: () => {
							ran = true;
							return effect.promise;
						},
					}),
				}),
				NO_INTERFACES,
			),
		);
		let done = false;
		const waiting = parts
			.ready(context, () => CHOSEN)
			.then(() => {
				done = true;
			});
		parts.plugins(new Map());
		assert.equal(ran, true);
		ready.resolve();
		await settled();
		assert.equal(done, false);
		effect.resolve();
		await waiting;
	});

	it("stops waiting for an effect that ended: its kind left while it hangs", async () => {
		const parts = agentParts();
		parts.apply(
			holdingOf({}),
			tablesOf(partsOf({ a: () => ({ effect: () => new Promise<void>(() => {}) }) }), NO_INTERFACES),
		);
		const waiting = parts.ready(context, () => CHOSEN);
		parts.apply(holdingOf({}), tablesOf(partsOf({}), NO_INTERFACES));
		await waiting;
	});

	for (const hang of ["effect", "ready"] as const)
		it(`keeps nothing of the callers that left a wait on ${hang === "effect" ? "an effect" : "a part's shared ready"} that hangs`, async () => {
			// Astra's repros (review rounds 2 and 3): `ready: () => loading`, one promise every caller waited on.
			const loading = new Promise<void>(() => {});
			const parts = agentParts();
			parts.apply(
				holdingOf({}),
				tablesOf(
					partsOf({ a: () => (hang === "effect" ? { effect: () => loading } : { ready: () => loading }) }),
					NO_INTERFACES,
				),
			);
			const left = async () => {
				const { context: own, cancel } = withCancel(context);
				const waiting = parts.ready(own, () => CHOSEN);
				cancel(new Error("left"));
				await assert.rejects(waiting, /left/);
				// A caller's context's signal: what a waiter still registered on the effect would keep.
				return new WeakRef(own.abortSignal!);
			};
			const refs: WeakRef<object>[] = [];
			for (let i = 0; i < 12; i++) refs.push(await left());
			assert.ok(
				await collected(refs),
				`${refs.filter((ref) => ref.deref() !== undefined).length} of 12 callers kept`,
			);
		});

	it("stops waiting for a part whose ready is parked once its give ends: the holding withdrawn", async () => {
		// Astra's repro (review round 3): a new caller was ready at once while the old one waited for the gone part.
		const parts = agentParts();
		const loading = Promise.withResolvers<void>();
		parts.apply(
			holdingOf({}),
			tablesOf(partsOf({ provider: () => ({ ready: () => loading.promise }) }), NO_INTERFACES),
		);
		const old = parts.ready(context, () => CHOSEN);
		parts.withdraw();
		await parts.ready(context, () => CHOSEN);
		await old;
		loading.resolve();
	});

	it("asks no part replaced before its turn for an environment: the second kind replaced while the first answers", async () => {
		// Astra's repro (review round 3): the walk read the old gives and called the removed part after its replacement.
		const parts = agentParts();
		const gate = Promise.withResolvers<void>();
		let old = 0;
		const first = () => ({
			env: async () => {
				await gate.promise;
				return undefined;
			},
		});
		const third = () => ({ env: () => ({ cwd: "third" }) as never });
		parts.apply(
			holdingOf({}),
			tablesOf(partsOf({ first, second: () => ({ env: () => void old++ as never }), third }), NO_INTERFACES),
		);
		const resolving = parts.env({ machine: ids.thing("m"), folder: ids.folder("/") }, context);
		parts.apply(
			holdingOf({}),
			tablesOf(partsOf({ first, second: () => ({ env: () => ({ cwd: "new" }) as never }), third }), NO_INTERFACES),
		);
		gate.resolve();
		// The gives of the call's start: the replaced one is skipped, the next kind answers.
		assert.deepEqual(await resolving, { cwd: "third" });
		assert.equal(old, 0);
	});

	for (const answer of ["resolves", "rejects"] as const)
		it(`takes no answer of a part replaced while it answered (it ${answer}): the next kind is asked`, async () => {
			// Astra's backlog probe (review round 4): a rejected old lookup moved on to nothing.
			const parts = agentParts();
			const gate = Promise.withResolvers<void>();
			const slow = () => ({
				env: async () => {
					await gate.promise;
					if (answer === "rejects") throw new Error("the old environment went");
					return { cwd: "old" } as never;
				},
			});
			const next = () => ({ env: () => ({ cwd: "next" }) as never });
			parts.apply(holdingOf({}), tablesOf(partsOf({ a: slow, b: next }), NO_INTERFACES));
			const resolving = parts.env({ machine: ids.thing("m"), folder: ids.folder("/") }, context);
			parts.apply(
				holdingOf({}),
				tablesOf(partsOf({ a: () => ({ env: () => ({ cwd: "new" }) as never }), b: next }), NO_INTERFACES),
			);
			gate.resolve();
			assert.deepEqual(await resolving, { cwd: "next" });
			assert.ok(!errors.some((line) => String(line).includes("the old environment went")));
		});

	it("calls a give's ready once, shared by every caller", async () => {
		const parts = agentParts();
		let calls = 0;
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					a: () => ({
						ready: async () => {
							calls++;
						},
					}),
				}),
				NO_INTERFACES,
			),
		);
		await Promise.all([parts.ready(context, () => CHOSEN), parts.ready(context, () => CHOSEN)]);
		await parts.ready(context, () => CHOSEN);
		assert.equal(calls, 1);
	});

	it("answers the first kind's environment at a location, and waits for every kind's readiness", async () => {
		const parts = agentParts();
		const ready = Promise.withResolvers<void>();
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					a: () => ({ env: async () => undefined, ready: () => ready.promise }),
					b: () => ({ env: async (location) => ({ cwd: location.folder }) as never }),
				}),
				NO_INTERFACES,
			),
		);
		assert.deepEqual(await parts.env({ machine: ids.thing("m"), folder: ids.folder("/w") }, context), { cwd: "/w" });
		let done = false;
		const waiting = parts
			.ready(context, () => CHOSEN)
			.then(() => {
				done = true;
			});
		await Promise.resolve();
		assert.equal(done, false);
		ready.resolve();
		await waiting;
	});
});

describe("one owner per name, departures before arrivals", () => {
	it("keeps a task that moves to a renamed kind in one change (the old kind leaves first)", () => {
		const parts = agentParts();
		const sweep = task("test.sweep");
		parts.apply(holdingOf({}), tablesOf(partsOf({ "test.old": () => ({ tasks: [sweep] }) }), NO_INTERFACES));
		parts.apply(holdingOf({}), tablesOf(partsOf({ "test.new": () => ({ tasks: [sweep] }) }), NO_INTERFACES));
		assert.deepEqual(names(), ["test.new"]);
		assert.deepEqual(errors, []);
	});

	it("installs a task moving between two kinds in one change, whichever comes first", () => {
		const parts = agentParts();
		const moving = task("test.moving");
		const table = (owner: "a" | "b") =>
			partsOf({
				b: () => ({ tasks: owner === "b" ? [moving] : [] }),
				a: () => ({ tasks: owner === "a" ? [moving] : [] }),
			});
		parts.apply(holdingOf({}), tablesOf(table("a"), NO_INTERFACES));
		parts.apply(holdingOf({ a: [held("x")], b: [held("x")] }), tablesOf(table("b"), NO_INTERFACES));
		assert.deepEqual(registry.snapshot().extension("b")?.tasks, [moving]);
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, []);
		assert.deepEqual(errors, []);
	});

	it("installs a refused kind once what blocked it leaves, without calling it again", () => {
		const parts = agentParts();
		const shared = task("test.shared");
		const calls: string[] = [];
		const b = (): HarnessPart => {
			calls.push("b");
			return { tasks: [shared] };
		};
		const table = (aHas: boolean) => partsOf({ a: () => ({ tasks: aHas ? [shared] : [] }), b });
		const things = [held("b")];
		parts.apply(holdingOf({ b: things }), tablesOf(table(true), NO_INTERFACES));
		assert.equal(registry.snapshot().extension("b"), undefined);
		parts.apply(holdingOf({ a: [held("x")], b: things }), tablesOf(table(false), NO_INTERFACES));
		assert.deepEqual(calls, ["b"]);
		assert.deepEqual(registry.snapshot().extension("b")?.tasks, [shared]);
	});

	it("refuses an always-installed extension named like a kind, and its removal leaves the kind", () => {
		const parts = agentParts();
		parts.apply(
			holdingOf({}),
			tablesOf(partsOf({ "test.a": () => ({ tasks: [task("test.a.sweep")] }) }), NO_INTERFACES),
		);
		const kinds = registry.snapshot().extension("test.a");
		parts.plugins(pluginsOf(defineExtension({ name: "test.a" })));
		assert.equal(registry.snapshot().extension("test.a"), kinds);
		assert.ok(errors.some((line) => String(line).includes("plugin test.a")));
		parts.plugins(pluginsOf());
		assert.equal(registry.snapshot().extension("test.a"), kinds);
		// The kind still owns its name: the plugin's extension, given again, waits again.
		parts.plugins(pluginsOf(defineExtension({ name: "test.a" })));
		assert.equal(registry.snapshot().extension("test.a"), kinds);
	});

	it("never lets another source replace or uninstall the harness's own extension", () => {
		const fit = defineExtension({ name: "fit-images" });
		const parts = agentParts({ after: [fit] }, pluginsOf(defineExtension({ name: "fit-images", tasks: [] })));
		assert.equal(registry.snapshot().extension("fit-images"), fit);
		parts.plugins(pluginsOf());
		parts.apply(holdingOf({}), tablesOf(partsOf({ "fit-images": () => ({}) }), NO_INTERFACES));
		parts.apply(holdingOf({}), tablesOf(partsOf({}), NO_INTERFACES));
		assert.equal(registry.snapshot().extension("fit-images"), fit);
	});

	it("gives a name back to the waiting source once its owner leaves", () => {
		const parts = agentParts();
		parts.apply(holdingOf({}), tablesOf(partsOf({ shared: () => ({}) }), NO_INTERFACES));
		const plugin = defineExtension({ name: "shared" });
		parts.plugins(pluginsOf(plugin));
		assert.notEqual(registry.snapshot().extension("shared"), plugin);
		parts.apply(holdingOf({}), tablesOf(partsOf({}), NO_INTERFACES));
		assert.equal(registry.snapshot().extension("shared"), plugin);
	});

	it("installs an always-installed extension given again as the same object only once", () => {
		const one = defineExtension({ name: "one" });
		const parts = agentParts({}, pluginsOf(one));
		publications = 0;
		parts.plugins(pluginsOf(one));
		assert.equal(publications, 0);
	});

	it("installs an always-installed extension's tools as a part's, one installed object per contribution", () => {
		const direct = defineTool({
			name: "p_direct",
			description: "Direct.",
			parameters: obj({}),
			direct: true,
			execute: async () => ({ output: [] }),
		});
		const plugin = defineExtension({ name: "p", tools: [tool("p_hidden"), direct] });
		const parts = agentParts({}, pluginsOf(plugin));
		const installed = registry.snapshot().extension("p")!;
		const [hidden, offered] = installed.tools!;
		assert.deepEqual([hidden!.deferred, hidden!.callers], [true, ["tools"]]);
		const { execute, ...offeredFields } = offered!;
		const { execute: original, ...directFields } = direct;
		assert.notEqual(execute, original, "the harness binds the invocation when the tool executes");
		assert.deepEqual(offeredFields, directFields);
		// The same contribution again: the same installed object, nothing published (Installs compares by identity).
		publications = 0;
		parts.plugins(pluginsOf(plugin));
		assert.equal(publications, 0);
		assert.equal(registry.snapshot().extension("p"), installed);
	});

	it("lets go of an always-installed extension's installed object once it is no longer contributed", async () => {
		const parts = agentParts();
		const installed = (() => {
			parts.plugins(pluginsOf(defineExtension({ name: "p", tools: [tool("p_hidden")] })));
			return new WeakRef(registry.snapshot().extension("p")!);
		})();
		parts.plugins(pluginsOf());
		assert.ok(await collected([installed]));
	});
});

describe("a part given anew by its plugin", () => {
	// Hot swap: a slot whose build was kept (nothing it is built from changed) kept the build's whole part result, that
	// plugin's first generation, for good.
	it("keeps nothing of its old result when its slot's extension stays the same", async () => {
		const parts = agentParts();
		const holding = holdingOf({});
		const first = (() => {
			const result = { ready: async () => {} };
			parts.apply(holding, tablesOf(partsOf({ a: () => result }), NO_INTERFACES));
			return new WeakRef(result);
		})();
		const installed = registry.snapshot().extension("a");
		parts.apply(holding, tablesOf(partsOf({ a: () => ({ ready: async () => {} }) }), NO_INTERFACES));
		assert.equal(registry.snapshot().extension("a"), installed, "the same extension: the build kept");
		assert.ok(await collected([first]), "the old result collected");
	});
});

describe("calls into a part, guarded per kind", () => {
	it("gives a kind whose `again` throws nothing; the others keep theirs", () => {
		const parts = agentParts();
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					a: () => ({
						tools: [directTool("a_tool")],
						again: () => {
							throw new Error("again broke");
						},
					}),
					b: () => ({}),
				}),
				NO_INTERFACES,
			),
		);
		assert.deepEqual(names(), ["b"]);
		assert.ok(errors.some((line) => String(line).includes("again broke")));
	});

	it("takes a refresh `again` asks for while it attaches, after the apply", () => {
		const parts = agentParts();
		let value = "old";
		let calls = 0;
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					a: () => {
						calls++;
						return {
							description: value,
							again: (refresh) => {
								if (value === "old") {
									value = "new";
									refresh();
								}
								return () => {};
							},
						};
					},
				}),
				NO_INTERFACES,
			),
		);
		assert.equal(calls, 2);
		assert.equal(registry.snapshot().extension("a")?.namespace?.description, "new");
	});

	it("reports a throwing stop and goes on", () => {
		const parts = agentParts();
		const table = (description: string) =>
			partsOf({
				a: () => ({
					description,
					again: () => () => {
						throw new Error("stop broke");
					},
				}),
				b: () => ({}),
			});
		parts.apply(holdingOf({}), tablesOf(table("one"), NO_INTERFACES));
		parts.apply(holdingOf({ a: [held("x")] }), tablesOf(table("two"), NO_INTERFACES));
		assert.equal(registry.snapshot().extension("a")?.namespace?.description, "two");
		parts.close();
		assert.ok(errors.some((line) => String(line).includes("stop broke")));
	});

	it("calls nothing for a refresh of a result already replaced", () => {
		const parts = agentParts();
		const refreshes: (() => void)[] = [];
		let calls = 0;
		const table = partsOf({
			a: () => {
				calls++;
				return {
					again: (refresh) => {
						refreshes.push(refresh);
						return () => {};
					},
				};
			},
		});
		parts.apply(holdingOf({}), tablesOf(table, NO_INTERFACES));
		parts.apply(holdingOf({ a: [held("x")] }), tablesOf(table, NO_INTERFACES));
		calls = 0;
		refreshes[0]!();
		assert.equal(calls, 0);
		refreshes[1]!();
		assert.equal(calls, 1);
	});
});

describe("effects, once per kind and part", () => {
	it("runs an effect written inline in the part once, after its install, then installs every task", async () => {
		const parts = agentParts();
		const work = task("test.work");
		let runs = 0;
		let installedAtRun: Extension | undefined;
		const table = partsOf({
			a: () => ({
				tasks: [work],
				effect: async () => {
					runs++;
					installedAtRun = registry.snapshot().extension("a");
				},
			}),
		});
		parts.apply(holdingOf({}), tablesOf(table, NO_INTERFACES));
		await parts.ready(context, () => CHOSEN);
		await settled();
		assert.equal(runs, 1);
		assert.deepEqual(installedAtRun?.tasks, []);
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, [work]);
		parts.apply(holdingOf({ a: [held("x")] }), tablesOf(table, NO_INTERFACES));
		await parts.ready(context, () => CHOSEN);
		assert.equal(runs, 1);
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, [work]);
	});

	it("runs no effect for a refused install, and catches an effect's synchronous throw", async () => {
		const parts = agentParts();
		let refused = 0;
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					a: () => ({
						tasks: [task("test.a")],
						effect: () => {
							throw new Error("effect threw");
						},
					}),
					b: () => ({
						prompt: [{ key: "Bad Key" }] as never,
						effect: async () => {
							refused++;
						},
					}),
				}),
				NO_INTERFACES,
			),
		);
		await parts.ready(context, () => CHOSEN);
		assert.equal(refused, 0);
		assert.ok(errors.some((line) => String(line).includes("effect threw")));
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, []);
	});

	it("installs nothing for an effect that returns after the harness closed", async () => {
		const parts = agentParts();
		let cancelled = false;
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					k: () => ({
						tasks: [task("test.work")],
						// Returns normally once aborted, as an effect that ignores its signal's reason would.
						effect: async (_h, ctx) => {
							await untilAborted(ctx);
							cancelled = true;
						},
					}),
				}),
				NO_INTERFACES,
			),
		);
		assert.deepEqual(registry.snapshot().extension("k")?.tasks, []);
		parts.close();
		await settled();
		assert.deepEqual({ cancelled, tasks: registry.snapshot().extension("k")?.tasks }, { cancelled: true, tasks: [] });
	});

	it("runs the effect again for a new part function (a reload), ending the old one's", async () => {
		const parts = agentParts();
		const aborted: boolean[] = [];
		const latch = Promise.withResolvers<void>();
		const part = () => (): HarnessPart => ({
			effect: async (_h, ctx) => {
				await Promise.race([latch.promise, untilAborted(ctx)]);
				aborted.push(ctx.abortSignal?.aborted === true);
			},
		});
		parts.apply(holdingOf({}), tablesOf(partsOf({ a: part() }), NO_INTERFACES));
		parts.apply(holdingOf({}), tablesOf(partsOf({ a: part() }), NO_INTERFACES));
		await settled();
		latch.resolve();
		await parts.ready(context, () => CHOSEN);
		assert.deepEqual(aborted, [true, false]);
	});
});

describe("a withdrawn holding", () => {
	it("uninstalls the kinds, ends their watches and effects, drops their models; the harness's own stay", async () => {
		const fit = defineExtension({ name: "fit-images" });
		const parts = agentParts({ after: [fit] });
		let stops = 0;
		let effectAborted = false;
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					a: () => ({
						providers: [fauxProvider({ provider: "provider-a" }).provider],
						again: () => () => void stops++,
						effect: async (_h, ctx) => {
							await untilAborted(ctx);
							effectAborted = true;
						},
					}),
				}),
				NO_INTERFACES,
			),
		);
		parts.withdraw();
		await settled();
		assert.deepEqual(names(), ["fit-images"]);
		assert.deepEqual([stops, effectAborted], [1, true]);
		assert.deepEqual(parts.models.getProviders(), []);
	});
});

describe("readiness for the settings", () => {
	it("asks a give's ready again for other settings, once each, and waits for that one", async () => {
		const parts = agentParts();
		const asked: unknown[] = [];
		const gate = Promise.withResolvers<void>();
		parts.apply(
			holdingOf({}),
			tablesOf(
				partsOf({
					a: () => ({
						ready: async () => {
							asked.push(asked.length);
							if (asked.length === 2) await gate.promise;
						},
					}),
				}),
				NO_INTERFACES,
			),
		);
		await parts.ready(context, () => "first");
		await parts.ready(context, () => "first");
		let done = false;
		const waiting = parts
			.ready(context, () => "second")
			.then(() => {
				done = true;
			});
		await settled();
		assert.equal(done, false, "waits for the readiness of the new settings");
		gate.resolve();
		await waiting;
		await parts.ready(context, () => "second");
		assert.equal(asked.length, 2);
	});
});

describe("interface-wide parts", () => {
	/** A held thing of `kind` implementing `face`, linked `depth` above. */
	const implementing = (thing: string, kind: string, face: string, depth = 0): HeldThing =>
		({ thing, kind, implements: face, depth }) as unknown as HeldThing;
	/** The interface parts table: per interface name, each plugin's part. */
	it("gives each plugin's part the things the holding lists at its slot, not a kind's list", () => {
		const parts = agentParts();
		const seen: string[][] = [];
		const watching = (things: readonly HeldThing[]) => {
			seen.push(things.map(({ thing }) => thing));
			return { description: "Models." };
		};
		const slot = interfaceSlot("test.provider", "test-models");
		parts.apply(
			holdingOf({
				// The kinds' lists (their own parts' things) and the slot's: the things implementing the interface, of
				// every kind, at the binding the holding selected for this part, nearest last.
				"test.anthropic": [implementing("b", "test.anthropic", "test.provider", 1)],
				"test.box": [implementing("x", "test.box", "test.machine")],
				[slot]: [
					implementing("a", "test.openai", "test.provider", 1),
					implementing("b", "test.anthropic", "test.provider", 1),
					implementing("c", "test.anthropic", "test.provider"),
				],
			}),
			tablesOf(new Map(), interfacesOf({ "test.provider": { "test-models": watching } })),
		);
		assert.deepEqual(seen, [["a", "b", "c"]]);
		assert.deepEqual(names(), ["test.provider@test-models"]);
	});

	it("applies every plugin's part for one interface, each under its own name, also with nothing held", () => {
		const parts = agentParts();
		parts.apply(
			holdingOf({}),
			tablesOf(
				new Map(),
				interfacesOf({
					"test.provider": {
						one: () => ({ tools: [tool(agentTool("test.provider", "one"))] }),
						two: () => ({ tools: [tool(agentTool("test.provider", "two"))] }),
					},
				}),
			),
		);
		assert.deepEqual(names(), ["test.provider@one", "test.provider@two"]);
	});

	it("calls the part again only when its slot's list changes, not when a kind's does", () => {
		const parts = agentParts();
		let calls = 0;
		const table = interfacesOf({
			"test.provider": {
				p: () => {
					calls++;
					return {};
				},
			},
		});
		const slot = interfaceSlot("test.provider", "p");
		// The holding keeps a slot's array while its things stay the same.
		const listed = [implementing("a", "test.anthropic", "test.provider")];
		parts.apply(holdingOf({ [slot]: listed }), tablesOf(new Map(), table));
		parts.apply(
			holdingOf({ [slot]: listed, "test.box": [implementing("x", "test.box", "")] }),
			tablesOf(new Map(), table),
		);
		assert.equal(calls, 1);
		parts.apply(
			holdingOf({ [slot]: [...listed, implementing("b", "test.anthropic", "test.provider")] }),
			tablesOf(new Map(), table),
		);
		assert.equal(calls, 2);
	});

	it("composes the providers an interface part gives, and drops them with its plugin's part", () => {
		const parts = agentParts();
		const one = fauxProvider({ provider: "thing-1" });
		parts.apply(
			holdingOf({}),
			tablesOf(new Map(), interfacesOf({ "test.provider": { p: () => ({ providers: [one.provider] }) } })),
		);
		assert.equal(parts.models.getProvider("thing-1"), one.provider);
		parts.apply(holdingOf({}), tablesOf(new Map(), new Map()));
		assert.deepEqual(parts.models.getProviders(), []);
		assert.deepEqual(names(), []);
	});
});

/** The kinds' tools table of `entries` (each from plugin `test`). */
const kindToolsOf = (...entries: KindToolsEntry[]): KindToolsTable =>
	new Map(entries.map((value) => [value.kind, { value, plugin: "test" }]));

/** Tables of `parts`, `interfaces`, kind `tools` and interface `owners` (a new object each call). */
const tablesWith = (given: Partial<Tables>): Tables => ({
	parts: given.parts ?? new Map(),
	interfaces: given.interfaces ?? new Map(),
	tools: given.tools ?? new Map(),
	owners: given.owners ?? ({} as Owners),
});

/** Another pair of the session's objects (a new holding plugin's, after a reload). */
const OTHER_PAIR = { here: { state: LIVE }, agent: { state: LIVE } } as Pick<Holding, "here" | "agent">;

/** The tool names `name`'s installed extension has. */
const toolsOf = (name: string) =>
	registry
		.snapshot()
		.extension(name)
		?.tools?.map((each) => each.name);

describe("the kinds' tools (thingTools, workspaceTools)", () => {
	const guard = hook(ToolTask, { beforeTool: () => ({ block: "guarded" }) });

	it("installs a kind with tools only from the first holding on: its agent form, the declaration's namespace and hooks", () => {
		const parts = agentParts();
		const entry: KindToolsEntry = {
			kind: ids.kind("test.board"),
			description: "Boards: lists of cards.",
			instructions: "Ids come from things.",
			tools: () => [tool("read"), tool("cast-vote")],
			hooks: [guard],
		};
		parts.apply(holdingOf({}), tablesWith({ tools: kindToolsOf(entry) }));
		const installed = registry.snapshot().extension("test.board")!;
		assert.deepEqual(installed.namespace, {
			name: "test__board",
			description: "Boards: lists of cards.",
			instructions: "Ids come from things.",
		});
		assert.deepEqual(toolsOf("test.board"), ["test__board__read", "test__board__cast_vote"]);
		const [read] = installed.tools!;
		assert.deepEqual([read!.deferred, read!.callers], [true, ["tools"]]);
		// Nothing of the kind is held: its tools' hooks are installed all the same.
		assert.deepEqual(installed.hooks, [guard]);
	});

	it("declares no namespace for a kind none of whose own tools are listed in it: elsewhere, or none at all (a gate)", () => {
		const parts = agentParts();
		const kind = ids.kind("test.board");
		const elsewhere = { ...tool("read"), namespace: { name: "test__shelf", description: "Shelves." } };
		const declared = (tools: KindToolsEntry["tools"]): KindToolsEntry => ({
			kind,
			description: "Boards.",
			tools,
			hooks: [guard],
		});
		parts.apply(holdingOf({}), tablesWith({ tools: kindToolsOf(declared(() => [elsewhere])) }));
		const listed = registry.snapshot().extension(kind)!;
		assert.deepEqual([listed.namespace, listed.hooks, toolsOf(kind)], [undefined, [guard], ["test__board__read"]]);
		parts.apply(holdingOf({}), tablesWith({ tools: kindToolsOf(declared(() => [])) }));
		const gate = registry.snapshot().extension(kind)!;
		assert.deepEqual([gate.namespace, gate.hooks], [undefined, [guard]]);
		parts.apply(holdingOf({}), tablesWith({ tools: kindToolsOf(declared(() => [elsewhere, tool("vote")])) }));
		assert.equal(registry.snapshot().extension(kind)?.namespace?.description, "Boards.");
		// A part without the kind's own tools keeps its namespace while it has no tool yet: its tools may still come.
		parts.apply(
			holdingOf({ [kind]: [held("b1")] }),
			tablesWith({ parts: partsOf({ [kind]: () => ({ description: "Boards held." }) }) }),
		);
		assert.equal(registry.snapshot().extension(kind)?.namespace?.description, "Boards held.");
	});

	it("merges a kind's part and its tools in one extension: the part's tools first, its hooks only while held", () => {
		const parts = agentParts();
		const partHook = hook(ToolTask, { beforeTool: () => undefined });
		const peek = directTool("peek");
		let only: string | undefined;
		const part = () => ({ tools: [peek], hooks: [partHook], description: only });
		const table = partsOf({ "test.board": part });
		const entry: KindToolsEntry = {
			kind: ids.kind("test.board"),
			description: "Boards.",
			tools: () => [tool("read")],
			hooks: [guard],
		};
		const tables = tablesWith({ parts: table, tools: kindToolsOf(entry) });
		parts.apply(holdingOf({}), tables);
		assert.deepEqual(toolsOf("test.board"), ["peek", "test__board__read"]);
		assert.deepEqual(registry.snapshot().extension("test.board")?.hooks, [guard]);
		assert.equal(registry.snapshot().extension("test.board")?.namespace?.description, "Boards.");
		parts.apply(holdingOf({ "test.board": [held("b1")] }), tables);
		assert.deepEqual(registry.snapshot().extension("test.board")?.hooks, [partHook, guard]);
		assert.deepEqual(names(), ["test.board"]);
		// A part that says what its namespace holds now (a set with every tool off) is heard before the declaration.
		only = "Settings only.";
		parts.apply(holdingOf({ "test.board": [held("b2")] }), tables);
		assert.equal(registry.snapshot().extension("test.board")?.namespace?.description, "Settings only.");
	});

	it("leaves out a part's tool named as one of its kind's own, reported once, and keeps the others of both", () => {
		const parts = agentParts();
		const named = (name: string) => ({ ...tool("x"), name: `test__board__${name}` });
		const [taken, other] = [named("read"), named("roll")];
		const entry: KindToolsEntry = {
			kind: ids.kind("test.board"),
			description: "Boards.",
			tools: () => [tool("read"), tool("switch")],
		};
		let withheld = false;
		const part = () => ({ tools: [taken, other], ...(withheld ? { kindTools: "withheld" as const } : {}) });
		const tables = tablesWith({ parts: partsOf({ "test.board": part }), tools: kindToolsOf(entry) });
		parts.apply(holdingOf({ "test.board": [held("b1")] }), tables);
		assert.deepEqual(toolsOf("test.board"), ["test__board__roll", "test__board__read", "test__board__switch"]);
		const told = errors.map(String).filter((line) => line.includes("is taken by"));
		assert.equal(told.length, 1);
		assert.match(told[0]!, /the tool name test__board__read is taken by the set's own read tool/);
		// With the kind's own withheld the name stays theirs: no tool changes its meaning with a switch.
		withheld = true;
		parts.apply(holdingOf({ "test.board": [held("b2")] }), tables);
		assert.deepEqual(toolsOf("test.board"), ["test__board__roll"]);
		assert.equal(errors.map(String).filter((line) => line.includes("is taken by")).length, 1, "told once");
	});

	it("builds a kind's tools once per declaration and objects: an unchanged apply installs nothing", () => {
		const parts = agentParts();
		let built = 0;
		const seen: SessionObjects[] = [];
		const declare = (): KindToolsEntry => ({
			kind: ids.kind("test.board"),
			description: "Boards.",
			tools: (objects) => {
				built++;
				seen.push(objects);
				return [tool("read")];
			},
		});
		const tables = tablesWith({ tools: kindToolsOf(declare()), parts: partsOf({ "test.board": () => ({}) }) });
		parts.apply(holdingOf({}), tables);
		const installed = registry.snapshot().extension("test.board");
		publications = 0;
		// The kind's part given again (its things changed): its tools are not built again.
		parts.apply(holdingOf({ "test.board": [held("x")] }), tables);
		assert.deepEqual([built, publications], [1, 0]);
		assert.equal(registry.snapshot().extension("test.board"), installed);
		// A new pair (the holding's plugin reloaded): new objects, built again.
		parts.apply({ ...OTHER_PAIR, things: new Map() }, tables);
		assert.equal(built, 2);
		assert.notEqual(seen[0], seen[1]);
		assert.deepEqual([seen[1]!.here, seen[1]!.agent], [OTHER_PAIR.here, OTHER_PAIR.agent]);
		// A new declaration (the kind's plugin reloaded): built again.
		parts.apply({ ...OTHER_PAIR, things: new Map() }, tablesWith({ tools: kindToolsOf(declare()) }));
		assert.equal(built, 3);
	});

	it("gives a kind whose tools throw none of its own, reported once; its part's tools and the hooks stay", () => {
		const parts = agentParts();
		const entry: KindToolsEntry = {
			kind: ids.kind("test.board"),
			description: "Boards.",
			tools: () => {
				throw new Error("tools broke");
			},
			hooks: [guard],
		};
		const table = partsOf({ "test.board": () => ({ tools: [directTool("peek")] }) });
		parts.apply(holdingOf({}), tablesWith({ parts: table, tools: kindToolsOf(entry) }));
		parts.apply(holdingOf({ x: [] }), tablesWith({ parts: table, tools: kindToolsOf(entry) }));
		assert.deepEqual(toolsOf("test.board"), ["peek"]);
		assert.deepEqual(registry.snapshot().extension("test.board")?.hooks, [guard]);
		assert.equal(errors.filter((line) => String(line).includes("tools broke")).length, 1);
	});

	it("leaves out each tool whose name fails a check, reported once; direct tools keep their names", () => {
		const parts = agentParts({}, pluginsOf(defineExtension({ name: "p", tools: [tool("p-x"), tool("p_ok")] })));
		const entry: KindToolsEntry = {
			kind: ids.kind("test.board"),
			description: "Boards.",
			tools: () => [tool("Read"), tool("cast_vote"), tool("read")],
		};
		const table = partsOf({
			"test.board": () => ({
				tools: [
					tool(agentTool("test.board", "list")),
					tool("test__board__a-b"),
					tool(agentTool("test.other", "list")),
					tool("board_list"),
					directTool("bash"),
				],
			}),
		});
		parts.apply(holdingOf({}), tablesWith({ parts: table, tools: kindToolsOf(entry) }));
		parts.apply(holdingOf({ x: [] }), tablesWith({ parts: table, tools: kindToolsOf(entry) }));
		assert.deepEqual(toolsOf("test.board"), ["test__board__list", "bash", "test__board__read"]);
		assert.deepEqual(toolsOf("p"), ["p_ok"]);
		for (const left of ["Read", "cast_vote", "test__board__a-b", "test__other__list", "board_list", "p-x"])
			assert.equal(errors.filter((line) => String(line).includes(`${left} `)).length, 1, left);
	});

	it("keeps a tool name with the first extension that brings it; a later one goes without it until the first lets go", () => {
		const parts = agentParts({}, pluginsOf(defineExtension({ name: "p", tools: [tool("test__board__read")] })));
		const entry: KindToolsEntry = {
			kind: ids.kind("test.board"),
			description: "Boards.",
			tools: () => [tool("read"), tool("list")],
		};
		parts.apply(holdingOf({}), tablesWith({ tools: kindToolsOf(entry) }));
		assert.deepEqual(toolsOf("p"), ["test__board__read"]);
		assert.deepEqual(toolsOf("test.board"), ["test__board__list"], "the kind goes without the tool p owns");
		assert.ok(errors.some((line) => String(line).includes("test__board__read (p)")));
		// Two plugins' parts over one interface giving one tool: the first slot keeps it.
		const both = (plugins: readonly string[]) =>
			interfacesOf({
				"test.provider": Object.fromEntries(
					plugins.map((plugin) => [plugin, () => ({ tools: [tool(agentTool("test.provider", "models"))] })]),
				),
			});
		parts.apply(holdingOf({}), tablesWith({ tools: kindToolsOf(entry), interfaces: both(["a", "b"]) }));
		assert.deepEqual([toolsOf("test.provider@a"), toolsOf("test.provider@b")], [["test__provider__models"], []]);
		parts.apply(holdingOf({}), tablesWith({ tools: kindToolsOf(entry), interfaces: both(["b"]) }));
		assert.deepEqual(toolsOf("test.provider@b"), ["test__provider__models"]);
		// The always-installed one goes: the kind gets its tool.
		parts.plugins(new Map());
		assert.deepEqual(toolsOf("test.board"), ["test__board__read", "test__board__list"]);
	});

	it("names every slot of an interface after it, with its owner plugin's part's description", () => {
		const parts = agentParts();
		const interfaces = interfacesOf({
			"test.provider": { a: () => ({ description: "Ignored." }), b: () => ({ description: "Providers." }) },
		});
		parts.apply(holdingOf({}), tablesWith({ interfaces }));
		// Owners not known yet: no namespace.
		assert.equal(registry.snapshot().extension("test.provider@a")?.namespace, undefined);
		parts.apply(holdingOf({}), tablesWith({ interfaces, owners: { "test.provider": { plugin: "b" } } }));
		for (const slot of ["test.provider@a", "test.provider@b"])
			assert.deepEqual(
				registry.snapshot().extension(slot)?.namespace,
				{ name: "test__provider", description: "Providers." },
				"every slot takes the owner's description",
			);
	});
});

describe("a thing given to its kind's part (SessionObjects.given)", () => {
	const Coding = { name: ids.kind("test.coding") } as never;
	const thing = ids.thing("c1");

	/** Agent parts with the coding kind's part, the objects it was given, and an apply of `things`. */
	const coding = (readyMs = 10_000, extra: Partial<HarnessPart> = {}) => {
		const parts = agentParts({}, new Map(), readyMs);
		let objects: SessionObjects | undefined;
		const part: KindPart = (_things, given) => {
			objects = given;
			return { ...extra };
		};
		const give = (things: readonly HeldThing[], fn: KindPart = part) =>
			parts.apply(holdingOf({ "test.coding": things }), tablesWith({ parts: partsOf({ "test.coding": fn }) }));
		give([]);
		return { parts, give, objects: () => objects!, part };
	};

	it("answers last once a give holds the thing nearest, not-last behind a nearer one", async () => {
		const c = coding();
		const waiting = c.objects().given(Coding, thing, context);
		let answered: string | undefined;
		void waiting.then((answer) => {
			answered = answer;
		});
		await settled();
		assert.equal(answered, undefined);
		c.give([held("c1")]);
		assert.equal(await waiting, "last");
		c.give([held("c1"), held("c2")]);
		assert.equal(await c.objects().given(Coding, thing, context), "not-last");
	});

	it("waits while Durable refuses the give's extension, answering once one with the thing is installed", async () => {
		const c = coding(10_000, { tasks: [task("pi.generation")] });
		c.give([held("c1")]);
		const waiting = c.objects().given(Coding, thing, context);
		let answered: string | undefined;
		void waiting.then((answer) => {
			answered = answer;
		});
		await settled();
		assert.equal(answered, undefined, "a refused install is no give");
		c.give([held("c1"), held("c0")], () => ({}));
		assert.equal(await waiting, "not-last");
	});

	it("answers not-given at the bound, on a withdrawal and at its context's end", async () => {
		const bounded = coding(30);
		assert.equal(await bounded.objects().given(Coding, thing, context), "not-given");
		const withdrawn = coding();
		let answered: string | undefined;
		void withdrawn
			.objects()
			.given(Coding, thing, context)
			.then((answer) => {
				answered = answer;
			});
		withdrawn.parts.withdraw();
		// Answered at the withdrawal, long before the bound.
		await settled();
		assert.equal(answered, "not-given");
		const left = coding();
		const { context: own, cancel } = withCancel(context);
		const leaving = left.objects().given(Coding, thing, own);
		cancel();
		assert.equal(await leaving, "not-given");
	});

	it("answers from the successor's give across a reload of the kind's plugin (a new part function)", async () => {
		const c = coding();
		const waiting = c.objects().given(Coding, thing, context);
		c.give([held("c1"), held("c2")], () => ({ description: "Reloaded." }));
		assert.equal(await waiting, "not-last");
	});
});

/** Lets pending microtasks and one macrotask turn run. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("Unit A review (r1547a): given, tool owners, cost", () => {
	it("answers not-given for a mixed kind whose shaping part threw, though its acting tools are installed (Astra 3)", async () => {
		const parts = agentParts({}, new Map(), 10);
		const Mixed = testNames.thing("mixed", { version: 1, ticks: {} });
		let objects: SessionObjects | undefined;
		let fail = true;
		const table = partsOf({
			[Mixed.name]: () => {
				if (fail) throw new Error("part failed");
				return {};
			},
		});
		const tools = kindToolsOf({
			kind: ids.kind(Mixed.name),
			description: "Mixed.",
			tools: (given) => {
				objects = given;
				return [tool("make")];
			},
		});
		parts.apply(holdingOf({ [Mixed.name]: [held("x")] }), tablesWith({ parts: table, tools }));
		assert.deepEqual(toolsOf(Mixed.name), [agentTool(Mixed.name, "make")]);
		assert.equal(await objects!.given(Mixed, ids.thing("x"), context), "not-given");
		// A later successful give answers a waiter already waiting.
		const slow = agentParts({}, new Map(), 10_000);
		slow.apply(holdingOf({ [Mixed.name]: [held("x")] }), tablesWith({ parts: table, tools }));
		const waiting = objects!.given(Mixed, ids.thing("x"), context);
		fail = false;
		slow.apply(holdingOf({ [Mixed.name]: [held("x")] }), tablesWith({ parts: table, tools }));
		assert.equal(await waiting, "last");
	});

	it("answers not-given to a caller already ended and after the harness closed, never a stale last (Astra 4)", async () => {
		const parts = agentParts({}, new Map(), 10);
		const Shape = testNames.thing("shape", { version: 1, ticks: {} });
		let objects: SessionObjects | undefined;
		const table = partsOf({
			[Shape.name]: (_things, given) => {
				objects = given;
				return {};
			},
		});
		parts.apply(holdingOf({ [Shape.name]: [held("x")] }), tablesWith({ parts: table }));
		const { context: ended, cancel } = withCancel(context);
		cancel();
		assert.equal(await objects!.given(Shape, ids.thing("x"), ended), "not-given");
		assert.equal(await objects!.given(Shape, ids.thing("x"), context), "last");
		parts.close();
		assert.equal(await objects!.given(Shape, ids.thing("x"), context), "not-given");
	});

	it("gives a freed tool name to the extension already waiting for it before a newcomer (Astra 6)", () => {
		const owns = (name: string) => defineExtension({ name, tools: [directTool("run")] });
		const parts = agentParts({}, pluginsOf(owns("original")));
		parts.apply(
			holdingOf({}),
			tablesWith({ parts: partsOf({ "test.middle": () => ({ tools: [directTool("run")] }) }) }),
		);
		assert.deepEqual(toolsOf("test.middle"), []);
		// The plugin giving `original` reloads with an extension of another name, bringing the same tool.
		parts.plugins(pluginsOf(owns("newcomer")));
		assert.deepEqual([toolsOf("test.middle"), toolsOf("newcomer")], [["run"], []]);
	});

	it("checks no unchanged slot's tool names again when another slot asks to be given again (Opus S1, Astra's cost)", () => {
		let reads = 0;
		let refresh!: () => void;
		const tools = Array.from({ length: 128 }, (_, i) => {
			const name = agentTool("test.board", `read-${i}`);
			return {
				...tool(name),
				get name() {
					reads++;
					return name;
				},
			};
		});
		const parts = agentParts();
		parts.apply(
			holdingOf({}),
			tablesWith({
				parts: partsOf({
					"test.board": () => ({ description: "Board.", tools }),
					"test.other": () => ({
						again: (asked) => {
							refresh = asked;
							return () => {};
						},
					}),
				}),
			}),
		);
		reads = 0;
		publications = 0;
		refresh();
		assert.deepEqual({ publications, reads }, { publications: 0, reads: 0 });
	});

	it("ends the old pair's effect and again watch on a new pair, and runs the effect again with the new objects (Opus M2 c)", async () => {
		const parts = agentParts();
		const effects: SessionObjects[] = [];
		const signals: AbortSignal[] = [];
		let stops = 0;
		const part: KindPart = (_things, objects) => ({
			effect: async (_h, ctx) => {
				effects.push(objects);
				signals.push(ctx.abortSignal!);
			},
			again: () => () => void stops++,
		});
		const tables = tablesWith({ parts: partsOf({ "test.board": part }) });
		parts.apply(holdingOf({}), tables);
		await parts.ready(context, () => CHOSEN);
		parts.apply({ ...OTHER_PAIR, things: new Map() }, tables);
		await parts.ready(context, () => CHOSEN);
		assert.equal(stops, 1, "the old give's again stopped");
		assert.equal(effects.length, 2, "the effect ran again for the new objects");
		assert.deepEqual([effects[0]!.here, effects[1]!.here], [PAIR.here, OTHER_PAIR.here]);
		assert.equal(signals[0]!.aborted, true, "the old pair's effect context ended");
	});

	it("calls no part through again and starts no effect once the applied pair is not live (Astra 1)", () => {
		const parts = agentParts();
		const state = { value: { kind: "live" } };
		const pair = { here: { state }, agent: { state: LIVE } } as unknown as Pick<Holding, "here" | "agent">;
		let calls = 0;
		let refresh!: () => void;
		parts.apply(
			{ ...pair, things: new Map() },
			tablesWith({
				parts: partsOf({
					"test.board": () => {
						calls++;
						return {
							again: (asked) => {
								refresh = asked;
								return () => {};
							},
						};
					},
				}),
			}),
		);
		state.value = { kind: "ended" };
		refresh();
		assert.equal(calls, 1, "the part is not called with an ended pair");
		assert.deepEqual(names(), [], "everything withdrawn");
	});

	it("ends a failed effect's context, so what it held goes with it (Astra 5)", async () => {
		const parts = agentParts();
		let signal: AbortSignal | undefined;
		parts.apply(
			holdingOf({}),
			tablesWith({
				parts: partsOf({
					"test.board": () => ({
						effect: async (_h, ctx) => {
							signal = ctx.abortSignal;
							throw new Error("after holding");
						},
					}),
				}),
			}),
		);
		await parts.ready(context, () => CHOSEN);
		assert.equal(signal?.aborted, true);
	});
});

describe("Unit A recheck (r1547a, Astra): claims across a reload, cost, late namespaces", () => {
	const owns = (name: string) => defineExtension({ name, tools: [directTool("run")] });

	it("gives a freed tool name to the first claimant though it is replaced in place in the same reload", () => {
		const parts = agentParts({}, pluginsOf(owns("original"), owns("middle")));
		assert.deepEqual([toolsOf("original"), toolsOf("middle")], [["run"], []]);
		// One facet reload: `original` renamed `newcomer`; `middle` a new extension object under its name.
		parts.plugins(pluginsOf(owns("newcomer"), owns("middle")));
		assert.deepEqual([toolsOf("middle"), toolsOf("newcomer")], [["run"], []]);
	});

	it("gives a freed tool name to an earlier claimant replaced in place before a later one left unchanged", () => {
		const youngest = owns("youngest");
		const parts = agentParts({}, pluginsOf(owns("original"), owns("middle"), youngest));
		assert.deepEqual([toolsOf("original"), toolsOf("middle"), toolsOf("youngest")], [["run"], [], []]);
		parts.plugins(pluginsOf(owns("middle"), youngest));
		assert.deepEqual([toolsOf("middle"), toolsOf("youngest")], [["run"], []]);
	});

	it("reads no element of a kept interface slot's tools when another slot asks to be given again", () => {
		let reads = 0;
		let refresh!: () => void;
		const tools = new Proxy(
			Array.from({ length: 128 }, (_, i) => tool(agentTool("test.provider", `read-${i}`))),
			{
				get(array, key, receiver) {
					if (typeof key === "string" && /^\d+$/.test(key)) reads++;
					return Reflect.get(array, key, receiver);
				},
			},
		);
		const parts = agentParts();
		const table = partsOf({
			"test.other": () => ({
				again: (asked) => {
					refresh = asked;
					return () => {};
				},
			}),
		});
		const interfaces = interfacesOf({ "test.provider": { p: () => ({ description: "Provider.", tools }) } });
		parts.apply(
			holdingOf({}),
			tablesWith({ parts: table, interfaces, owners: { "test.provider": { plugin: "p" } } }),
		);
		reads = 0;
		publications = 0;
		refresh();
		assert.deepEqual({ publications, reads }, { publications: 0, reads: 0 });
	});

	it("reports an interface slot's tools with no namespace once its owner is known, not before", () => {
		const parts = agentParts();
		const interfaces = interfacesOf({
			"test.provider": { p: () => ({ tools: [tool(agentTool("test.provider", "models"))] }) },
		});
		const holding = holdingOf({});
		const reported = () =>
			errors.filter((line) => String(line).includes("tools behind code mode with no namespace")).length;
		parts.apply(holding, tablesWith({ interfaces }));
		assert.equal(reported(), 0, "the owner unknown: nothing to say yet");
		parts.apply(holding, tablesWith({ interfaces, owners: { "test.provider": { plugin: "p" } } }));
		assert.equal(reported(), 1);
	});
});

describe("a pair only loading: what is installed stays, nothing is given anew until live (Astra recheck R3)", () => {
	/** A pair whose `here` state the case sets. */
	const settable = () => {
		const state = { value: { kind: "live" } };
		const pair = { here: { state }, agent: { state: LIVE } } as unknown as Pick<Holding, "here" | "agent">;
		return { state, holding: { ...pair, things: new Map() } as Holding };
	};

	it("defers a part's refresh while loading and gives it once, when the pair is applied live again", () => {
		const parts = agentParts();
		const { state, holding } = settable();
		const calls: string[] = [];
		let refresh!: () => void;
		const tables = tablesWith({
			parts: partsOf({
				"test.board": (_things, objects) => {
					calls.push(objects.here.state.value.kind);
					return {
						again: (asked) => {
							refresh = asked;
							return () => {};
						},
					};
				},
			}),
		});
		parts.apply(holding, tables);
		const installed = registry.snapshot().extension("test.board");
		state.value = { kind: "loading" };
		refresh();
		assert.deepEqual(calls, ["live"], "not called with a loading pair");
		assert.equal(registry.snapshot().extension("test.board"), installed, "what is installed stays");
		state.value = { kind: "live" };
		parts.apply(holding, tables);
		assert.deepEqual(calls, ["live", "live"], "the refresh given once, live");
	});

	it("starts an effect whose extension got in while the pair was loading only once it is live again", () => {
		const parts = agentParts({}, pluginsOf(defineExtension({ name: "test.board" })));
		const { state, holding } = settable();
		let ran = 0;
		const tables = tablesWith({
			parts: partsOf({
				"test.board": () => ({
					effect: async () => {
						ran++;
					},
				}),
			}),
		});
		// The kind's name is an always-installed extension's: its give waits out of the registry, its effect with it.
		parts.apply(holding, tables);
		assert.equal(ran, 0);
		state.value = { kind: "loading" };
		parts.plugins(new Map());
		assert.equal(registry.snapshot().extension("test.board") !== undefined, true, "installed once the name is free");
		assert.equal(ran, 0, "no effect starts with a loading pair");
		state.value = { kind: "live" };
		parts.apply(holding, tables);
		assert.equal(ran, 1, "started once the pair is live again");
	});
});

describe("reports: once while a failure lasts, again once it worked in between", () => {
	/** How many reports name `text`. */
	const reports = (text: string) => errors.filter((line) => String(line).includes(text)).length;
	/** A function that throws `text`. */
	const fails = (text: string) => () => {
		throw new Error(text);
	};
	const AT = { machine: ids.thing("m"), folder: ids.folder("/w") };

	it("takes no success of an env a replacement took over as the current one's recovery (Astra r1)", async () => {
		const parts = agentParts();
		const old = Promise.withResolvers<undefined>();
		parts.apply(holdingOf({}), tablesOf(partsOf({ a: () => ({ env: () => old.promise }) }), NO_INTERFACES));
		const waiting = parts.env(AT, context);
		parts.apply(holdingOf({}), tablesOf(partsOf({ a: () => ({ env: fails("env broke now") }) }), NO_INTERFACES));
		await parts.env(AT, context);
		old.resolve(undefined);
		await waiting;
		await parts.env(AT, context);
		assert.equal(reports("env broke now"), 1);
	});

	it("takes no success of a readiness that ended as the current one's recovery (Astra r1)", async () => {
		const parts = agentParts();
		const old = Promise.withResolvers<void>();
		parts.apply(holdingOf({}), tablesOf(partsOf({ a: () => ({ ready: () => old.promise }) }), NO_INTERFACES));
		const waiting = parts.ready(context, () => CHOSEN);
		parts.apply(holdingOf({}), tablesOf(partsOf({ a: () => ({ ready: fails("ready broke now") }) }), NO_INTERFACES));
		await waiting;
		old.resolve();
		await settled();
		await parts.ready(context, () => "other settings");
		assert.equal(reports("ready broke now"), 1);
	});

	it("reports an env, a ready and an effect again when they fail after working", async () => {
		const parts = agentParts();
		let broken = true;
		const effect: NonNullable<HarnessPart["effect"]> = async () => {
			if (broken) throw new Error("effect broke now");
		};
		for (const [step, now] of [true, false, true].entries()) {
			broken = now;
			// A new part function each step (a reload): its effect runs again.
			const part: KindPart = () => ({
				env: async () => {
					if (broken) throw new Error("env broke now");
					return undefined;
				},
				ready: async () => {
					if (broken) throw new Error("ready broke now");
				},
				tasks: [task("test.later")],
				effect,
			});
			parts.apply(holdingOf({}), tablesOf(partsOf({ a: part }), NO_INTERFACES));
			await parts.ready(context, () => step);
			await parts.env(AT, context);
		}
		assert.deepEqual([reports("env broke now"), reports("ready broke now"), reports("effect broke now")], [2, 2, 2]);
	});

	it("reports a stop again after a stop that worked, never after a give with no stop (Astra r1)", () => {
		const parts = agentParts();
		const stops = [
			fails("stop broke now"),
			undefined,
			fails("stop broke now"),
			() => {},
			fails("stop broke now"),
			() => {},
		];
		for (const stop of stops)
			parts.apply(
				holdingOf({}),
				tablesOf(partsOf({ a: () => (stop === undefined ? {} : { again: () => stop }) }), NO_INTERFACES),
			);
		// Stopped: the first (broken), the third (broken; the give between had no stop), the fourth (works), the fifth.
		assert.equal(reports("stop broke now"), 2);
	});

	it("reports a refused tool name again once it was given right in between; one no longer given is forgotten", () => {
		const parts = agentParts();
		// A name of the kind's agent form with a `-` in it: no identifier a script calls as it is.
		const give = (name: string) =>
			parts.apply(
				holdingOf({}),
				tablesOf(
					partsOf({ "test.board": () => ({ description: "Boards.", tools: [tool(`test__board__${name}`)] }) }),
					NO_INTERFACES,
				),
			);
		give("bad-x");
		give("bad-x");
		give("good");
		give("bad-x");
		assert.equal(reports("test__board__bad-x "), 2, "broken, right, broken: twice");
		for (let i = 0; i < 32; i++) give(`bad-${i}`);
		give("good");
		give("bad-0");
		assert.equal(reports("test__board__bad-0 "), 2, "not given in between: forgotten, so reported anew");
	});

	it("reports a refused provider id and a missing namespace again once given right in between", () => {
		const parts = agentParts();
		const one = fauxProvider({ provider: "one" }).provider;
		const two = fauxProvider({ provider: "two" }).provider;
		const give = (second: typeof one, description: string | undefined) =>
			parts.apply(
				holdingOf({}),
				tablesOf(
					partsOf({
						a: () => ({ providers: [one] }),
						"test.board": () => ({
							providers: [second],
							tools: [tool(agentTool("test.board", "list"))],
							...(description === undefined ? {} : { description }),
						}),
					}),
					NO_INTERFACES,
				),
			);
		give(one, undefined);
		give(two, "Boards.");
		give(one, undefined);
		assert.deepEqual([reports("provider one"), reports("no namespace")], [2, 2]);
	});

	it("keeps nothing of a kind gone: back, still broken, it is reported anew", () => {
		const parts = agentParts();
		const broken = partsOf({ a: fails("part broke now") });
		parts.apply(holdingOf({}), tablesOf(broken, NO_INTERFACES));
		parts.apply(holdingOf({}), tablesOf(partsOf({}), NO_INTERFACES));
		parts.apply(holdingOf({}), tablesOf(partsOf({ a: fails("part broke now") }), NO_INTERFACES));
		assert.equal(reports("part broke now"), 2);
	});

	it("reports a kind's tools' declaration again once it worked in between", () => {
		const parts = agentParts();
		const entry = (broken: boolean): KindToolsEntry => ({
			kind: ids.kind("test.board"),
			description: "Boards.",
			tools: broken ? fails("tools broke now") : () => [tool("read")],
		});
		for (const broken of [true, true, false, true])
			parts.apply(holdingOf({}), tablesWith({ tools: kindToolsOf(entry(broken)) }));
		assert.equal(reports("tools broke now"), 2, "the declaration broken again after working: reported again");
	});

	it("reports an install refusal again after its part threw, recovered and installed (Astra r2)", () => {
		const parts = agentParts();
		const a = () => ({ tasks: [task("test.shared")] });
		const clashing = () => ({ tasks: [task("test.shared")] });
		const working = () => ({});
		for (const b of [clashing, fails("part broke now"), working, clashing]) {
			parts.apply(holdingOf({}), tablesOf(partsOf({ a, b }), NO_INTERFACES));
			assert.equal(names().includes("b"), b === working);
		}
		assert.equal(reports("session s1: b") - reports("part broke now"), 2);
	});

	it("reports a kind's name taken again once the kind was installed in between", () => {
		const parts = agentParts();
		const p = defineExtension({ name: "b" });
		const working = () => ({});
		const step = (b: KindPart, plugins: Plugins) => {
			parts.plugins(plugins);
			parts.apply(holdingOf({}), tablesOf(partsOf({ b }), NO_INTERFACES));
		};
		// The name is p's: b waits. p goes: b gets in. b's part throws (it leaves the registry), p takes the name back,
		// and b, working again, waits again.
		step(working, pluginsOf(p));
		step(working, pluginsOf());
		assert.ok(names().includes("b"));
		step(fails("part broke now"), pluginsOf());
		step(fails("part broke now"), pluginsOf(p));
		step(working, pluginsOf(p));
		assert.equal(reports("session s1: b") - reports("part broke now"), 2);
	});

	it("reports a refused tool name of an always-installed extension again when a cached good one came in between (Astra r2)", () => {
		const good = defineExtension({ name: "p", tools: [directTool("valid")] });
		const parts = agentParts({}, pluginsOf(good));
		const bad = () => defineExtension({ name: "p", tools: [directTool("bad-x")] });
		for (const p of [bad(), good, bad()]) parts.plugins(pluginsOf(p));
		assert.equal(reports("bad-x "), 2, "a cached good extension in between: the bad name reported again");
	});

	it("reports a cached always-installed extension's refused tool name again when it comes back (Astra r2)", () => {
		const p = defineExtension({ name: "p", tools: [directTool("bad-x")] });
		const parts = agentParts({}, pluginsOf(p));
		parts.plugins(pluginsOf());
		parts.plugins(pluginsOf(p));
		assert.equal(reports("bad-x "), 2, "back after leaving: the cached bad name reported again");
	});

	it("reports a cached kind's refused verb again when the same holding is applied after a withdrawal (Astra r2)", () => {
		const parts = agentParts();
		const entry: KindToolsEntry = {
			kind: ids.kind("test.board"),
			description: "Boards.",
			tools: () => [tool("Read")],
		};
		const holding = holdingOf({});
		const tables = tablesWith({ tools: kindToolsOf(entry) });
		parts.apply(holding, tables);
		parts.withdraw();
		parts.apply(holding, tables);
		assert.equal(reports("Read "), 2);
	});

	it("reports a part's refused tool name again after a reload without the part, the kind's tools staying (Astra r2)", () => {
		const parts = agentParts();
		const tools = kindToolsOf({ kind: ids.kind("test.board"), description: "Boards.", tools: () => [tool("read")] });
		const broken = () => ({ tools: [directTool("bad-x")] });
		for (const table of [partsOf({ "test.board": broken }), partsOf({}), partsOf({ "test.board": broken })])
			parts.apply(holdingOf({}), tablesWith({ parts: table, tools }));
		assert.equal(reports("bad-x "), 2);
	});

	it("reports a kind's refused verb again after a reload with the part alone (Astra r2)", () => {
		const parts = agentParts();
		const entry = (): KindToolsEntry => ({
			kind: ids.kind("test.board"),
			description: "Boards.",
			tools: () => [tool("Read")],
		});
		const table = partsOf({ "test.board": () => ({}) });
		for (const tools of [kindToolsOf(entry()), kindToolsOf(), kindToolsOf(entry())])
			parts.apply(holdingOf({}), tablesWith({ parts: table, tools }));
		assert.equal(reports("Read "), 2);
	});

	it("reports a cached kind's tools' failure again when the same holding is applied after a withdrawal", () => {
		const parts = agentParts();
		const entry: KindToolsEntry = {
			kind: ids.kind("test.board"),
			description: "Boards.",
			tools: fails("tools broke now"),
		};
		const holding = holdingOf({});
		const tables = tablesWith({ tools: kindToolsOf(entry) });
		parts.apply(holding, tables);
		parts.withdraw();
		parts.apply(holding, tables);
		assert.equal(reports("tools broke now"), 2);
	});

	it("reports an install Durable refused, and a tool withheld, again once installed whole in between", () => {
		const parts = agentParts();
		const shared = task("test.shared");
		const refusing = (clash: boolean) => ({
			a: () => ({ tasks: [shared] }),
			b: () => ({ tasks: clash ? [task("test.shared")] : [] }),
		});
		for (const [step, clash] of [false, true, true, false, true].entries())
			parts.apply(holdingOf({ b: [held(String(step))] }), tablesOf(partsOf(refusing(clash)), NO_INTERFACES));
		assert.equal(reports("session s1: b"), 2, "refused, installed, refused");
		// Withheld: p owns the tool the kind brings, lets it go, takes it back while the kind goes without it a while.
		const p = defineExtension({ name: "p", tools: [tool("test__board__read")] });
		const board = (read: boolean): KindToolsEntry => ({
			kind: ids.kind("test.board"),
			description: "Boards.",
			tools: () => (read ? [tool("read"), tool("list")] : [tool("list")]),
		});
		parts.plugins(pluginsOf(p));
		parts.apply(holdingOf({}), tablesWith({ tools: kindToolsOf(board(true)) }));
		parts.plugins(new Map());
		parts.plugins(pluginsOf(p));
		parts.apply(holdingOf({}), tablesWith({ tools: kindToolsOf(board(false)) }));
		parts.apply(holdingOf({}), tablesWith({ tools: kindToolsOf(board(true)) }));
		assert.equal(reports("test__board__read (p)"), 2);
	});
});
