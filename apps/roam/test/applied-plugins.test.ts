// Which folder each kind runs (`src/applied-plugins.ts`) and what a rollout delivered (`src/delivery.ts`): a kind's
// first set is its baseline (successful builds only, a failed evaluation at load dropped); after a rollout a plugin
// reaches a kind only when that kind's step ran with every host reloaded without it failing (or stopped), a step with no
// hosts delivering a script build; a web-only plugin is recorded by the page step, a worker-only one by the workers'; a
// step with a failed host keeps the kind's old folders; a removal reaches only the kinds whose step delivered.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
	AppliedChanges,
	Built,
	BuiltFacet,
	Plugin,
	PluginScript,
	RolloutHost,
} from "@earendil-works/chord/plugins";
import type { PluginName, PluginPath } from "@earendil-works/pi-roam/v1";
import { AppliedPlugins, type NameOf } from "../src/applied-plugins.ts";
import { deliveryOf } from "../src/delivery.ts";

/** Chord's record of plugin `name` in the root `/r`, with facets of `kinds`. */
function plugin(name: string, ...kinds: string[]): Plugin {
	const dir = `/r/${name}`;
	return {
		name,
		dir,
		root: "/r",
		repo: dir,
		required: false,
		layout: "directory",
		facets: Object.fromEntries(kinds.map((kind) => [kind, `${dir}/${kind}.ts`])),
		package: undefined,
	};
}

/** A facet of `name` of `kind`, built or failed. */
function facet(name: string, kind: string, built: "script" | "failed" = "script"): BuiltFacet {
	// A script's other fields play no part in what was delivered.
	return built === "script"
		? ({ kind: "script", plugin: name, facet: kind } as unknown as BuiltFacet)
		: { kind: "failed", plugin: name, facet: kind, errors: ["broken"] };
}

/** A script of `each`'s facet of `kind`. */
function script(each: Plugin, kind: string, built: "script" | "failed" = "script"): PluginScript {
	return { plugin: each, built: facet(each.name, kind, built) };
}

/** Each folder's name: `acme.<Chord name>`. */
const nameOf: NameOf = (each) => `acme.${each.name}` as PluginName;

/** The steps' kinds by name, as Pi Roam's apply has them. */
const KINDS = new Map([
	["server", ["server"]],
	["workers", ["worker"]],
	["web", ["web"]],
]);

/** A host that reloaded, `failed` failing there. */
function reloaded(host: string, ...failed: string[]): RolloutHost {
	return {
		kind: "reloaded",
		host,
		report: {
			plugins: { added: [], changed: [], removed: [] },
			failed: failed.map((name) => ({ plugin: name, error: new Error("x") })),
			objects: [],
		},
	};
}

/** A host that failed. */
const FAILED_HOST: RolloutHost = { kind: "failed", host: "s1", error: new Error("crashed") };

/** A rollout's outcome: its steps' hosts, by step name. */
function applied(steps: Record<string, readonly RolloutHost[]>): AppliedChanges {
	return {
		steps: Object.entries(steps).map(([name, hosts]) => ({ name, hosts })),
		stopped: undefined,
		restartNeeded: [],
	};
}

/** What a rollout shipped: `plugins` built with `facets`, `removed` gone. */
function built(plugins: readonly Plugin[], facets: readonly BuiltFacet[], removed: readonly string[] = []): Built {
	return { plugins: Object.fromEntries(plugins.map((each) => [each.name, each])), facets, removed };
}

/** Every step of `outcome` shipping `shipped`, by step name (Chord filters each step's; most cases ship one `Built`). */
function eachStep(outcome: AppliedChanges, shipped: Built): ReadonlyMap<string, Built> {
	return new Map(outcome.steps.map(({ name }) => [name, shipped]));
}

/** What `outcome` of shipping `shipped` at every step delivered. */
function deliveryIn(outcome: AppliedChanges, shipped: Built) {
	return deliveryOf(outcome, eachStep(outcome, shipped), KINDS);
}

/** Takes `outcome` of shipping `shipped` (at every step) into `record`, over `kinds`. */
function deliver(
	record: AppliedPlugins,
	outcome: AppliedChanges,
	shipped: Built,
	kinds: readonly string[] = ["server", "worker", "web"],
): void {
	record.delivered(deliveryIn(outcome, shipped), kinds, nameOf);
}

/** The Chord names `record` holds for `kind`. */
function names(record: AppliedPlugins, kind: string): string[] | undefined {
	return record.value.kinds[kind]?.map(({ plugin }) => plugin);
}

describe("baselines", () => {
	it("takes a kind's first set, its successful builds, named by the manifests; never twice", () => {
		const record = new AppliedPlugins();
		const a = plugin("a", "server");
		const b = plugin("b", "server");
		record.baseline("server", [script(a, "server"), script(b, "server", "failed")], nameOf);
		assert.deepEqual(
			record.value.kinds.server,
			[{ plugin: "a", root: "/r", dir: "/r/a", name: "acme.a" }],
			"a failed build runs nowhere",
		);
		record.baseline("server", [script(b, "server")], nameOf);
		assert.deepEqual(names(record, "server"), ["a"]);
	});

	it("drops a plugin whose evaluation failed at the server's load, and records it once a delivery reaches it", () => {
		const record = new AppliedPlugins();
		const a = plugin("a", "server");
		record.baseline("server", [script(a, "server")], nameOf);
		record.failedToLoad("server", ["a"]);
		assert.deepEqual(names(record, "server"), [], "a failed evaluation runs nowhere");
		deliver(record, applied({ server: [reloaded("server")] }), built([a], [facet("a", "server")]));
		assert.deepEqual(names(record, "server"), ["a"]);
	});

	it("publishes nothing when a kind's folders stay the same", () => {
		const record = new AppliedPlugins();
		const a = plugin("a", "server");
		record.baseline("server", [script(a, "server")], nameOf);
		const before = record.value;
		deliver(record, applied({ server: [reloaded("server")] }), built([a], [facet("a", "server")]));
		assert.equal(record.value, before);
	});
});

describe("deliveries", () => {
	/** A record with each kind's baseline empty. */
	function started(): AppliedPlugins {
		const record = new AppliedPlugins();
		for (const kind of ["server", "worker", "web"]) record.baseline(kind, [], nameOf);
		return record;
	}

	it("records a web-only plugin by the page step and a worker-only one by the workers step", () => {
		const record = started();
		const page = plugin("page", "web");
		const work = plugin("work", "worker");
		deliver(
			record,
			applied({ server: [reloaded("server")], workers: [reloaded("s1")], web: [reloaded("web")] }),
			built([page, work], [facet("page", "web"), facet("work", "worker")]),
		);
		assert.deepEqual(names(record, "web"), ["page"]);
		assert.deepEqual(names(record, "worker"), ["work"]);
		assert.deepEqual(names(record, "server"), []);
	});

	it("delivers a script build through a step with no hosts, never a failed one", () => {
		const record = started();
		const good = plugin("good", "worker");
		const bad = plugin("bad", "worker");
		deliver(
			record,
			applied({ workers: [] }),
			built([good, bad], [facet("good", "worker"), facet("bad", "worker", "failed")]),
		);
		assert.deepEqual(names(record, "worker"), ["good"], "a failed build never delivered");
	});

	it("keeps a plugin's old folder on a host it failed on, and a kind's whole set when a host failed", () => {
		const record = started();
		const a = plugin("a", "server", "worker");
		const shipped = built([a], [facet("a", "server"), facet("a", "worker")]);
		const outcome = applied({ server: [reloaded("server", "a")], workers: [reloaded("s0"), FAILED_HOST] });
		const delivery = deliveryIn(outcome, shipped);
		assert.equal(delivery.delivered("a" as PluginPath, "server"), false, "its new code failed there");
		assert.equal(delivery.delivered("a" as PluginPath, "worker"), false, "a worker of the step failed");
		deliver(record, outcome, shipped);
		assert.deepEqual(names(record, "server"), []);
		assert.deepEqual(names(record, "worker"), []);
	});

	it("counts a stopped host as delivered: it takes the current set at its next start", () => {
		const a = plugin("a", "worker");
		const shipped = built([a], [facet("a", "worker")]);
		const delivery = deliveryIn(applied({ workers: [{ kind: "stopped", host: "s1" }] }), shipped);
		assert.equal(delivery.delivered("a" as PluginPath, "worker"), true);
	});

	it("keeps a server removal's worker folder when the workers step failed, and a retry delivers it", () => {
		const record = new AppliedPlugins();
		const a = plugin("a", "server", "worker");
		record.baseline("server", [script(a, "server")], nameOf);
		record.baseline("worker", [script(a, "worker")], nameOf);
		const removal = built([], [], ["a"]);
		deliver(record, applied({ server: [reloaded("server")], workers: [FAILED_HOST] }), removal);
		assert.deepEqual(names(record, "server"), []);
		assert.deepEqual(names(record, "worker"), ["a"]);
		deliver(record, applied({ server: [reloaded("server")], workers: [reloaded("s1")] }), removal);
		assert.deepEqual(names(record, "worker"), []);
	});

	it("drops a kind a built plugin no longer has, and leaves alone a kind whose step never ran", () => {
		const record = new AppliedPlugins();
		const before = plugin("a", "server", "web");
		record.baseline("server", [script(before, "server")], nameOf);
		record.baseline("web", [script(before, "web")], nameOf);
		const after = plugin("a", "server");
		deliver(
			record,
			applied({ server: [reloaded("server")], web: [reloaded("web")] }),
			built([after], [facet("a", "server")]),
		);
		assert.deepEqual(names(record, "web"), []);
		const later = plugin("b", "server", "web");
		deliver(
			record,
			applied({ server: [reloaded("server")] }),
			built([later], [facet("b", "server"), facet("b", "web")]),
		);
		assert.deepEqual(names(record, "server"), ["a", "b"]);
		assert.deepEqual(names(record, "web"), [], "the page step never ran: nothing reached the page");
	});

	it("records no kind that has no baseline yet: its first set is its baseline", () => {
		const record = new AppliedPlugins();
		const a = plugin("a", "worker");
		deliver(record, applied({ workers: [] }), built([a], [facet("a", "worker")]), ["worker"]);
		assert.equal(record.value.kinds.worker, undefined);
	});

	it("takes a facet a step left out (a newer build superseded it) for no removal: its plugin still declares it", () => {
		const record = new AppliedPlugins();
		const a = plugin("a", "worker", "server");
		record.baseline("worker", [script(a, "worker")], nameOf);
		deliver(record, applied({ server: [reloaded("server")], workers: [] }), built([a], [facet("a", "server")]));
		assert.deepEqual(names(record, "worker"), ["a"], "a facet left out keeps its folder");
	});

	it("reads each step from what it shipped: a worker facet the workers step left out isn't delivered there", () => {
		const record = new AppliedPlugins();
		const a = plugin("a", "worker", "server");
		record.baseline("worker", [script(a, "worker")], nameOf);
		const outcome = applied({ server: [reloaded("server")], workers: [] });
		const delivery = deliveryOf(
			outcome,
			new Map([
				["server", built([a], [facet("a", "server"), facet("a", "worker")])],
				["workers", built([a], [facet("a", "server")])],
			]),
			KINDS,
		);
		assert.equal(delivery.delivered("a" as PluginPath, "worker"), false, "not shipped by the workers step");
		assert.equal(delivery.delivered("a" as PluginPath, "server"), true);
		record.delivered(delivery, ["worker"], () => "acme.new" as PluginName);
		assert.equal(record.value.kinds.worker?.[0]?.name, "acme.a", "the worker keeps its old folder and name");
	});
});
