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
import { BACKGROUND_CONTEXT as context, plugin, type TableItem, untilAborted, withCancel } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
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
	hook,
	type InterfaceHarness,
	interfaceSlot,
	type KindPart,
	type Registry,
	ToolTask,
} from "@earendil-works/p4/v1/worker";
import { Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { obj } from "@earendil-works/pi-schema";
import { collected } from "../../../test/until.ts";
import { AgentParts, type InterfaceParts, type Parts, type Plugins } from "../agent-parts.ts";
import { effectsOf } from "../effects.ts";
import type { Own } from "../installs.ts";

const testNames = plugin("test");

const SESSION: HarnessSession = {
	session: ids.session("s1"),
	workspace: ids.workspace("s1"),
	things: () => [],
	hold: () => {
		throw new Error("no session-scoped object here");
	},
	location: async () => undefined,
	env: async () => undefined,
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
	workspace: ids.workspace("s1"),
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
const agentParts = (own: Partial<Own> = {}, plugins: Plugins = new Map()) =>
	new AgentParts(
		registry,
		SESSION,
		{ before: own.before ?? [], after: own.after ?? [] },
		plugins,
		effectsOf(durable),
		() => composed++,
		context,
	);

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
			NO_INTERFACES,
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
		parts.apply(holdingOf({ a, b: [held("one")], c }), table, NO_INTERFACES);
		const [beforeA, beforeC] = [registry.snapshot().extension("a"), registry.snapshot().extension("c")];
		calls.length = 0;
		publications = 0;
		parts.apply(holdingOf({ a, b: [held("one"), held("two")], c }), table, NO_INTERFACES);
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
		parts.apply(holdingOf({ a: [held("x")] }), table, NO_INTERFACES);
		const installed = registry.snapshot().extension("a");
		publications = 0;
		parts.apply(holdingOf({ a: [held("x")] }), table, NO_INTERFACES);
		assert.equal(publications, 0);
		assert.equal(registry.snapshot().extension("a"), installed);
	});

	it("keeps the extension for an equivalent prompt: a section and a list of it, no prompt and an empty list", () => {
		const parts = agentParts();
		const section = { key: "hello", render: () => "" };
		const prompts: HarnessPart["prompt"][] = [section, [section], section, undefined, [], undefined];
		let i = 0;
		const table = partsOf({ a: () => ({ prompt: prompts[i] }) });
		parts.apply(holdingOf({ a: [held("0")] }), table, NO_INTERFACES);
		const first = registry.snapshot().extension("a");
		for (i = 1; i < 3; i++) parts.apply(holdingOf({ a: [held(String(i))] }), table, NO_INTERFACES);
		assert.equal(registry.snapshot().extension("a"), first);
		parts.apply(holdingOf({ a: [held("3")] }), table, NO_INTERFACES);
		const none = registry.snapshot().extension("a");
		assert.notEqual(none, first);
		for (i = 4; i < 6; i++) parts.apply(holdingOf({ a: [held(String(i))] }), table, NO_INTERFACES);
		assert.equal(registry.snapshot().extension("a"), none);
	});

	it("appends a kind registered later and uninstalls one whose part is gone", () => {
		const parts = agentParts();
		parts.apply(holdingOf({}), partsOf({ a: () => ({}), b: () => ({}) }), NO_INTERFACES);
		parts.apply(holdingOf({}), partsOf({ b: () => ({}), c: () => ({}), a: () => ({}) }), NO_INTERFACES);
		assert.deepEqual(names(), ["a", "b", "c"]);
		parts.apply(holdingOf({}), partsOf({ c: () => ({}) }), NO_INTERFACES);
		assert.deepEqual(names(), ["c"]);
	});

	it("leaves a kind out when Durable refuses its extension, and reports it once", () => {
		const parts = agentParts();
		const shared = task("test.shared");
		const ok = { a: () => ({ tasks: [shared] }), b: () => ({}) };
		parts.apply(holdingOf({}), partsOf(ok), NO_INTERFACES);
		// b's new extension takes a's task name: refused; b was installed before and is left out now.
		const refusing = { ...ok, b: () => ({ tasks: [task("test.shared")] }) };
		parts.apply(holdingOf({ b: [held("x")] }), partsOf(refusing), NO_INTERFACES);
		parts.apply(holdingOf({ b: [held("y")] }), partsOf(refusing), NO_INTERFACES);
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
		parts.apply(holdingOf({}), table(false), NO_INTERFACES);
		parts.apply(holdingOf({ b: [held("x")] }), table(true), NO_INTERFACES);
		assert.deepEqual(names(), ["a"]);
		assert.ok(errors.some((line) => String(line).includes("broken part")));
	});

	it("installs code mode's slot, the always-installed ones, the kinds, and image fitting last", () => {
		const fit = defineExtension({ name: "fit-images" });
		const parts = agentParts(
			{ before: [defineExtension({ name: "codemode" })], after: [fit] },
			pluginsOf(defineExtension({ name: "dispatcher" })),
		);
		assert.deepEqual(names(), ["codemode", "dispatcher", "fit-images"]);
		assert.equal(publications, 3, "one publication per extension at open");
		parts.apply(holdingOf({}), partsOf({ a: () => ({}) }), NO_INTERFACES);
		assert.deepEqual(names(), ["codemode", "dispatcher", "a", "fit-images"], "fit-images moved behind the kind");
		// An always-installed extension contributed later appends, and image fitting moves back behind it.
		parts.plugins(pluginsOf(defineExtension({ name: "dispatcher" }), defineExtension({ name: "late" })));
		assert.deepEqual(names(), ["codemode", "dispatcher", "a", "late", "fit-images"]);
		assert.equal(registry.snapshot().extension("fit-images"), fit);
	});

	it("moves image fitting only when a name is appended: a kind replaced in place moves nothing", () => {
		const parts = agentParts({ after: [defineExtension({ name: "fit-images" })] });
		const table = partsOf({ a: (things) => ({ tools: things.map(({ thing }) => tool(`a_${thing}`)) }) });
		parts.apply(holdingOf({}), table, NO_INTERFACES);
		publications = 0;
		parts.apply(holdingOf({ a: [held("x")] }), table, NO_INTERFACES);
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
		parts.apply(holdingOf({}), table, NO_INTERFACES);
		assert.deepEqual(registry.snapshot().extension("a")?.hooks, undefined, "no hooks with nothing held");
		parts.apply(holdingOf({ a: [held("x")] }), table, NO_INTERFACES);
		assert.deepEqual(registry.snapshot().extension("a")?.hooks, GUARD, "the hooks while held");
		parts.apply(holdingOf({ a: [] }), table, NO_INTERFACES);
		assert.deepEqual(registry.snapshot().extension("a")?.hooks, undefined, "no hooks once let go");
	});

	it("installs nothing again for the same hook objects; new hooks replace in place, keeping the place", () => {
		const parts = agentParts();
		const table = partsOf({ a: () => ({ hooks: GUARD }), b: () => ({}) });
		parts.apply(holdingOf({ a: [held("x")] }), table, NO_INTERFACES);
		const installed = registry.snapshot().extension("a");
		publications = 0;
		parts.apply(holdingOf({ a: [held("x"), held("y")] }), table, NO_INTERFACES);
		assert.equal(publications, 0, "the same hooks reinstall nothing");
		assert.equal(registry.snapshot().extension("a"), installed);
		// A reload: a new part function with new hook objects.
		const other = [hook(ToolTask, { beforeTool: () => undefined })];
		parts.apply(
			holdingOf({ a: [held("x")] }),
			partsOf({ a: () => ({ hooks: other }), b: () => ({}) }),
			NO_INTERFACES,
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
		parts.apply(holdingOf({}), new Map(), interfaces);
		assert.deepEqual(registry.snapshot().extension("test.machine@p")?.hooks, undefined, "none with nothing held");
		// The holding lists the part's things at its slot.
		parts.apply(holdingOf({ [interfaceSlot("test.machine", "p")]: [box] }), new Map(), interfaces);
		assert.deepEqual(registry.snapshot().extension("test.machine@p")?.hooks, GUARD, "the hooks while held");
	});

	it("keeps the hooks while an effect holds the new tasks back, and once every task is installed", async () => {
		const parts = agentParts();
		const ran = Promise.withResolvers<void>();
		const table = partsOf({ a: () => ({ hooks: GUARD, tasks: [task("test.new")], effect: () => ran.promise }) });
		parts.apply(holdingOf({ a: [held("x")] }), table, NO_INTERFACES);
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
		parts.apply(holdingOf({}), partsOf({ a: () => ({ tasks: [old] }) }), NO_INTERFACES);
		const table = partsOf({ a: () => ({ tasks: [old, renamed], effect }) });
		parts.apply(holdingOf({ a: [held("x")] }), table, NO_INTERFACES);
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
		parts.apply(holdingOf({ a: [held("y")] }), table, NO_INTERFACES);
		assert.equal(effects, 1);
	});

	it("reports a failed effect, keeps the new tasks out, and runs it again at the part's next call", async () => {
		const parts = agentParts();
		let fail = true;
		const effect: NonNullable<HarnessPart["effect"]> = async () => {
			if (fail) throw new Error("effect failed");
		};
		const table = partsOf({ a: () => ({ tasks: [task("test.new")], effect }) });
		parts.apply(holdingOf({ a: [held("x")] }), table, NO_INTERFACES);
		await parts.ready(context, () => CHOSEN);
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, []);
		assert.ok(errors.some((line) => String(line).includes("effect failed")));
		fail = false;
		parts.apply(holdingOf({ a: [held("y")] }), table, NO_INTERFACES);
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
		parts.apply(holdingOf({}), table, NO_INTERFACES);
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
			partsOf({ a: () => ({ providers: [one.provider] }), b: () => ({ providers: [two.provider] }) }),
			NO_INTERFACES,
		);
		assert.notEqual(parts.models, first);
		assert.equal(parts.models.getProvider("one"), one.provider);
		assert.ok(errors.some((line) => String(line).includes("provider one")));
		const before = parts.models;
		parts.apply(holdingOf({ c: [] }), partsOf({ a: () => ({ providers: [] }) }), NO_INTERFACES);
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
			b: (things) => ({ tools: things.map(({ thing }) => tool(thing)) }),
		});
		parts.apply(holdingOf({}), table, NO_INTERFACES);
		const models = parts.models;
		parts.apply(holdingOf({ b: [held("x")] }), table, NO_INTERFACES);
		assert.equal(parts.models, models);
		// Each new Models is told (the settings follower writes a model once the models have it).
		assert.equal(composed, 1);
	});

	it("takes no provider from a kind left out: a refused install, a losing name", () => {
		const parts = agentParts({}, pluginsOf(defineExtension({ name: "taken" })));
		const provider = (id: string) => [fauxProvider({ provider: id }).provider];
		parts.apply(
			holdingOf({}),
			partsOf({
				refused: () => ({
					prompt: [{ key: "Bad Key", render: () => "" }] as never,
					providers: provider("l1"),
				}),
				taken: () => ({ providers: provider("l2") }),
			}),
			NO_INTERFACES,
		);
		assert.deepEqual(parts.models.getProviders(), []);
	});

	it("asks the next kind for an environment when one throws, reported", async () => {
		const parts = agentParts();
		parts.apply(
			holdingOf({}),
			partsOf({
				a: () => ({
					env: () => {
						throw new Error("env broke");
					},
				}),
				b: () => ({ env: async () => ({ cwd: "/b" }) as never }),
			}),
			NO_INTERFACES,
		);
		assert.deepEqual(await parts.env({ machine: ids.thing("m"), folder: ids.folder("/w") }, context), { cwd: "/b" });
		assert.ok(errors.some((line) => String(line).includes("env broke")));
	});

	it("gives no environment from a kind left out, as it gives no providers: a losing name, a refused install", async () => {
		const env = (cwd: string) => async () => ({ cwd }) as never;
		// Opus's repro E: the kind's name is an always-installed extension's.
		const losing = agentParts({}, pluginsOf(defineExtension({ name: "test.machine" })));
		losing.apply(holdingOf({}), partsOf({ "test.machine": () => ({ env: env("/losing") }) }), NO_INTERFACES);
		assert.equal(await losing.env({ machine: ids.thing("m"), folder: ids.folder("/w") }, context), undefined);
		// Opus's repro F: Durable refuses the kind's extension (its task is an always-installed one's).
		registry = createRegistry();
		const refused = agentParts({}, pluginsOf(defineExtension({ name: "p", tasks: [task("test.t")] })));
		refused.apply(
			holdingOf({}),
			partsOf({ k: () => ({ tasks: [task("test.t")], env: env("/refused") }) }),
			NO_INTERFACES,
		);
		assert.equal(registry.snapshot().extension("k"), undefined);
		assert.equal(await refused.env({ machine: ids.thing("m"), folder: ids.folder("/w") }, context), undefined);
		// Astra's: a losing kind ahead of an installed one leaves the environment to the installed one.
		registry = createRegistry();
		const both = agentParts({}, pluginsOf(defineExtension({ name: "k" })));
		both.apply(
			holdingOf({}),
			partsOf({ k: () => ({ env: env("/losing") }), ok: () => ({ env: env("/present") }) }),
			NO_INTERFACES,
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
			partsOf({ a: () => ({ ready: (ctx) => untilAborted(ctx).then(() => ctx.abortSignal?.throwIfAborted()) }) }),
			NO_INTERFACES,
		);
		const { context: cancelled, cancel } = withCancel(context);
		const rejected = assert.rejects(stuck.ready(cancelled, () => CHOSEN));
		cancel(new Error("caller gone"));
		await rejected;
	});

	it("lets the caller leave a part's ready that ignores its context", { timeout: 5000 }, async () => {
		const parts = agentParts();
		parts.apply(holdingOf({}), partsOf({ a: () => ({ ready: () => new Promise<void>(() => {}) }) }), NO_INTERFACES);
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
		parts.apply(holdingOf({}), table, NO_INTERFACES);
		let done = false;
		const waiting = parts
			.ready(context, () => CHOSEN)
			.then(() => {
				done = true;
			});
		parts.apply(holdingOf({ a: [held("x")] }), table, NO_INTERFACES);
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
		parts.apply(holdingOf({}), partsOf({ a: () => ({ effect: () => new Promise<void>(() => {}) }) }), NO_INTERFACES);
		const waiting = parts.ready(context, () => CHOSEN);
		parts.apply(holdingOf({}), partsOf({}), NO_INTERFACES);
		await waiting;
	});

	for (const hang of ["effect", "ready"] as const)
		it(`keeps nothing of the callers that left a wait on ${hang === "effect" ? "an effect" : "a part's shared ready"} that hangs`, async () => {
			// Astra's repros (review rounds 2 and 3): `ready: () => loading`, one promise every caller waited on.
			const loading = new Promise<void>(() => {});
			const parts = agentParts();
			parts.apply(
				holdingOf({}),
				partsOf({ a: () => (hang === "effect" ? { effect: () => loading } : { ready: () => loading }) }),
				NO_INTERFACES,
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
		parts.apply(holdingOf({}), partsOf({ provider: () => ({ ready: () => loading.promise }) }), NO_INTERFACES);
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
			partsOf({ first, second: () => ({ env: () => void old++ as never }), third }),
			NO_INTERFACES,
		);
		const resolving = parts.env({ machine: ids.thing("m"), folder: ids.folder("/") }, context);
		parts.apply(
			holdingOf({}),
			partsOf({ first, second: () => ({ env: () => ({ cwd: "new" }) as never }), third }),
			NO_INTERFACES,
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
			parts.apply(holdingOf({}), partsOf({ a: slow, b: next }), NO_INTERFACES);
			const resolving = parts.env({ machine: ids.thing("m"), folder: ids.folder("/") }, context);
			parts.apply(
				holdingOf({}),
				partsOf({ a: () => ({ env: () => ({ cwd: "new" }) as never }), b: next }),
				NO_INTERFACES,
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
			partsOf({
				a: () => ({
					ready: async () => {
						calls++;
					},
				}),
			}),
			NO_INTERFACES,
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
			partsOf({
				a: () => ({ env: async () => undefined, ready: () => ready.promise }),
				b: () => ({ env: async (location) => ({ cwd: location.folder }) as never }),
			}),
			NO_INTERFACES,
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
		parts.apply(holdingOf({}), partsOf({ "test.old": () => ({ tasks: [sweep] }) }), NO_INTERFACES);
		parts.apply(holdingOf({}), partsOf({ "test.new": () => ({ tasks: [sweep] }) }), NO_INTERFACES);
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
		parts.apply(holdingOf({}), table("a"), NO_INTERFACES);
		parts.apply(holdingOf({ a: [held("x")], b: [held("x")] }), table("b"), NO_INTERFACES);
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
		parts.apply(holdingOf({ b: things }), table(true), NO_INTERFACES);
		assert.equal(registry.snapshot().extension("b"), undefined);
		parts.apply(holdingOf({ a: [held("x")], b: things }), table(false), NO_INTERFACES);
		assert.deepEqual(calls, ["b"]);
		assert.deepEqual(registry.snapshot().extension("b")?.tasks, [shared]);
	});

	it("refuses an always-installed extension named like a kind, and its removal leaves the kind", () => {
		const parts = agentParts();
		parts.apply(holdingOf({}), partsOf({ "test.a": () => ({ tasks: [task("test.a.sweep")] }) }), NO_INTERFACES);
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
		parts.apply(holdingOf({}), partsOf({ "fit-images": () => ({}) }), NO_INTERFACES);
		parts.apply(holdingOf({}), partsOf({}), NO_INTERFACES);
		assert.equal(registry.snapshot().extension("fit-images"), fit);
	});

	it("gives a name back to the waiting source once its owner leaves", () => {
		const parts = agentParts();
		parts.apply(holdingOf({}), partsOf({ shared: () => ({}) }), NO_INTERFACES);
		const plugin = defineExtension({ name: "shared" });
		parts.plugins(pluginsOf(plugin));
		assert.notEqual(registry.snapshot().extension("shared"), plugin);
		parts.apply(holdingOf({}), partsOf({}), NO_INTERFACES);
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
		assert.deepEqual(offered, direct);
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

describe("calls into a part, guarded per kind", () => {
	it("gives a kind whose `again` throws nothing; the others keep theirs", () => {
		const parts = agentParts();
		parts.apply(
			holdingOf({}),
			partsOf({
				a: () => ({
					tools: [tool("a_tool")],
					again: () => {
						throw new Error("again broke");
					},
				}),
				b: () => ({}),
			}),
			NO_INTERFACES,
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
			partsOf({
				a: () => {
					calls++;
					return {
						namespace: { name: "ns", description: value },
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
		);
		assert.equal(calls, 2);
		assert.equal(registry.snapshot().extension("a")?.namespace?.description, "new");
	});

	it("reports a throwing stop and goes on", () => {
		const parts = agentParts();
		const table = (description: string) =>
			partsOf({
				a: () => ({
					namespace: { name: "a", description },
					again: () => () => {
						throw new Error("stop broke");
					},
				}),
				b: () => ({}),
			});
		parts.apply(holdingOf({}), table("one"), NO_INTERFACES);
		parts.apply(holdingOf({ a: [held("x")] }), table("two"), NO_INTERFACES);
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
		parts.apply(holdingOf({}), table, NO_INTERFACES);
		parts.apply(holdingOf({ a: [held("x")] }), table, NO_INTERFACES);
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
		parts.apply(holdingOf({}), table, NO_INTERFACES);
		await parts.ready(context, () => CHOSEN);
		await settled();
		assert.equal(runs, 1);
		assert.deepEqual(installedAtRun?.tasks, []);
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, [work]);
		parts.apply(holdingOf({ a: [held("x")] }), table, NO_INTERFACES);
		await parts.ready(context, () => CHOSEN);
		assert.equal(runs, 1);
		assert.deepEqual(registry.snapshot().extension("a")?.tasks, [work]);
	});

	it("runs no effect for a refused install, and catches an effect's synchronous throw", async () => {
		const parts = agentParts();
		let refused = 0;
		parts.apply(
			holdingOf({}),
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
		parts.apply(holdingOf({}), partsOf({ a: part() }), NO_INTERFACES);
		parts.apply(holdingOf({}), partsOf({ a: part() }), NO_INTERFACES);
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
			partsOf({
				a: () => ({
					ready: async () => {
						asked.push(asked.length);
						if (asked.length === 2) await gate.promise;
					},
				}),
			}),
			NO_INTERFACES,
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

	it("gives each plugin's part the things the holding lists at its slot, not a kind's list", () => {
		const parts = agentParts();
		const seen: string[][] = [];
		const watching = (things: readonly HeldThing[]) => {
			seen.push(things.map(({ thing }) => thing));
			return { namespace: { name: "models", description: "Models." } };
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
			new Map(),
			interfacesOf({ "test.provider": { "test-models": watching } }),
		);
		assert.deepEqual(seen, [["a", "b", "c"]]);
		assert.deepEqual(names(), ["test.provider@test-models"]);
	});

	it("applies every plugin's part for one interface, each under its own name, also with nothing held", () => {
		const parts = agentParts();
		parts.apply(
			holdingOf({}),
			new Map(),
			interfacesOf({
				"test.provider": { one: () => ({ tools: [tool("one_list")] }), two: () => ({ tools: [tool("two_list")] }) },
			}),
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
		parts.apply(holdingOf({ [slot]: listed }), new Map(), table);
		parts.apply(holdingOf({ [slot]: listed, "test.box": [implementing("x", "test.box", "")] }), new Map(), table);
		assert.equal(calls, 1);
		parts.apply(
			holdingOf({ [slot]: [...listed, implementing("b", "test.anthropic", "test.provider")] }),
			new Map(),
			table,
		);
		assert.equal(calls, 2);
	});

	it("composes the providers an interface part gives, and drops them with its plugin's part", () => {
		const parts = agentParts();
		const one = fauxProvider({ provider: "thing-1" });
		parts.apply(
			holdingOf({}),
			new Map(),
			interfacesOf({ "test.provider": { p: () => ({ providers: [one.provider] }) } }),
		);
		assert.equal(parts.models.getProvider("thing-1"), one.provider);
		parts.apply(holdingOf({}), new Map(), new Map());
		assert.deepEqual(parts.models.getProviders(), []);
		assert.deepEqual(names(), []);
	});
});

/** Lets pending microtasks and one macrotask turn run. */
const settled = () => new Promise((resolve) => setImmediate(resolve));
