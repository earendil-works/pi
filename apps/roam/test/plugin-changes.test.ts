// The one ordering point for what runs (`src/plugin-changes.ts`): source changes and Apply one at a time, each to
// settlement; a caller aborted before its turn drops its change, one aborted later only stops waiting; turns start once
// the plugins loaded, and none once the server closed; a publication's repositories owed until a rollout delivers them
// (no step stopped; each of their facets it built a script that reached every host of its kind, also where no host of
// it runs; each of their plugins it removed gone everywhere), paid by any later rollout. Then on Pi Roam's real server:
// a published plugin rolled out and delivered; one that fails on the server owed until an Apply delivers it; one whose
// worker facet fails to build with no worker running owed.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { type Context, withCancel } from "@earendil-works/chord/context";
import type { AppliedChanges, Built, BuiltFacet, Plugin, RolloutHost } from "@earendil-works/chord/plugins";
import {
	type AppliedHost,
	type ApplyRecord,
	type ApplyScope,
	BACKGROUND_CONTEXT as context,
	type PluginOnOff,
	type PluginRow,
	type PluginSourceKey,
	until,
} from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import {
	type OwedState,
	type PluginListAnswer,
	type PublishChange,
	ServerCommands,
	ServerRuntime,
	type SourcePublished,
} from "@earendil-works/pi-roam/v1/server";
import { ids, owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { FACET_CACHE } from "../src/api/v1/testing/facet-cache.ts";
import type { AppliedFolder, AppliedIdentity } from "../src/applied-plugins.ts";
import type { AppliedRollout } from "../src/applying.ts";
import { INSTALLED_BASES } from "../src/base-code.ts";
import { deliveryOf } from "../src/delivery.ts";
import { type Loaded, PluginChanges } from "../src/plugin-changes.ts";
import type { PluginRows } from "../src/plugin-rows.ts";
import { PluginSelection } from "../src/plugin-selection.ts";
import { chosenPlugins, type FileSwitches, requiredOfRows, selectionOf } from "../src/plugin-switches.ts";
import type { SelectionInputs } from "../src/selection-hook.ts";
import { PluginStateStore } from "../src/selection-store.ts";
import { recording } from "./observer.ts";
import { manifestOf, onlyBuiltIns, written } from "./support.ts";
import { collected } from "./until.ts";

/** A source and the repository it publishes. */
const POLLS = { source: "npm:@acme/polls" as PluginSourceKey, repository: "npm-polls" };

/** What `POLLS`' publication answers when it changed the link. */
const PUBLISHED: SourcePublished = {
	published: [POLLS.repository],
	outcomes: [
		{
			source: POLLS.source,
			outcome: { kind: "installed", artifact: { kind: "npm", name: "@acme/polls", version: "1.0.0" } },
		},
	],
};

/** The facet kinds of Pi Roam's rollout steps. */
const KINDS = new Map([
	["server", ["server"]],
	["workers", ["worker"]],
	["web", ["web"]],
]);

/** The row of the plugin at `path` named `name` with `facets`, chosen, on or off by its default. */
function row(path: string, name: string, facets: string[], on: "on" | "off" = "on"): PluginRow {
	return {
		plugin: ids.pluginPath(path),
		root: "/plugins",
		rootRequired: false,
		dir: `/plugins/${path}`,
		facets,
		origin: "yours",
		manifest: {
			name: ids.plugin(name),
			version: "1.0.0",
			title: name,
			description: "",
			icon: null,
			requires: [],
			default: on,
		},
		warnings: [],
		docs: { readme: false, changelog: false },
		verdict: { kind: "chosen" },
		switch: { kind: "free", on: on === "on", from: "default" },
	};
}

/** No kind runs anything: the applied record before any baseline. */
const NOTHING_RUNS: AppliedIdentity = { kinds: {} };

/** A folder of the user root as the applied record keeps it. */
function folder(plugin: string, name: string | null = null): AppliedFolder {
	return {
		plugin: ids.pluginPath(plugin),
		root: "/plugins",
		dir: `/plugins/${plugin}`,
		name: name === null ? null : ids.plugin(name),
	};
}

/** The server reloaded with nothing failing. */
const CLEAN_SERVER: AppliedHost = { kind: "reloaded", host: "server", failed: [] };

/** A rollout whose server reloaded with nothing failing, that built nothing. */
const CLEAN = result(record([["server", [CLEAN_SERVER]]]));

describe("the order of changes", () => {
	it("runs no turn before the plugins loaded, then one change at a time, each to its rollout's end", async () => {
		const { changes, applies, loaded } = queue();
		const log: string[] = [];
		const first = changes.change(
			source(async () => {
				log.push("publish 1");
				return PUBLISHED;
			}),
			context,
		);
		const second = changes.change(
			source(async () => {
				log.push("publish 2");
				return PUBLISHED;
			}),
			context,
		);
		await Promise.resolve();
		assert.deepEqual(log, [], "nothing before bind");
		changes.bind(loaded);
		const rollout = await applies.next();
		assert.deepEqual(log, ["publish 1"], "the second waits for the first's rollout");
		rollout.resolve(CLEAN);
		assert.equal((await first).kind, "delivered");
		(await applies.next()).resolve(CLEAN);
		assert.equal((await second).kind, "delivered");
		assert.deepEqual(log, ["publish 1", "publish 2"]);
	});

	it("drops a change whose caller aborted before its turn: nothing published, nothing rolled out", async () => {
		const { changes, applies, loaded } = queue();
		changes.bind(loaded);
		const held = Promise.withResolvers<SourcePublished>();
		const first = changes.change(
			source(() => held.promise),
			context,
		);
		const caller = withCancel(context);
		let published = false;
		const dropped = changes.change(
			source(async () => {
				published = true;
				return PUBLISHED;
			}),
			caller.context,
		);
		caller.cancel(new Error("gone"));
		await assert.rejects(dropped, /gone/);
		held.resolve({ published: [], outcomes: [] });
		assert.deepEqual(await first, { kind: "delivered", switched: [], sources: [], record: null });
		// The next rollout is an Apply queued after it: the dropped change held no turn.
		const apply = changes.apply(context);
		const next = await applies.next();
		assert.equal(published, false, "nothing published before its turn");
		next.resolve(CLEAN);
		await apply;
	});

	for (let depth = 0; depth < 8; depth++) {
		it(`starts no change once the server closed, ${depth} microtasks after the plugins loaded`, async () => {
			const own = withCancel(context);
			const changes = new PluginChanges(own.context);
			let published = false;
			const answer = changes.change(
				{
					kind: "source",
					sources: [],
					publish: async (ctx) => {
						published = ctx.abortSignal?.aborted === true;
						return { published: [], outcomes: [] };
					},
				},
				context,
			);
			changes.bind(loadedWith({ apply: () => assert.fail("no apply"), applyOnly: () => assert.fail("no apply") }));
			const later = (left: number): void => {
				if (left === 0) own.cancel(new Error("server closed"));
				else queueMicrotask(() => later(left - 1));
			};
			later(depth);
			await Promise.allSettled([answer]);
			assert.equal(published, false, "nothing published on a closed server");
		});
	}

	it("an idle queue keeps nothing of the last rollout's outcome", async () => {
		const changes = new PluginChanges(withCancel(context).context);
		// Each rollout made anew: its failed host's error is the result's alone.
		const failing = async () =>
			result(record([["workers", [{ kind: "failed", host: "s1", lines: ["lost worker"] }]]]));
		changes.bind(loadedWith({ apply: failing, applyOnly: failing }));
		const error = await changes.apply(context).then((applied) => {
			const host = applied.steps[0]!.hosts[0]!;
			assert.ok(host.kind === "failed");
			return new WeakRef(host.error as object);
		});
		assert.equal(await collected([error]), true, "the rollout's error collected");
	});

	it("says that a change is under way from its turn to its rollout's end, also one that fails", async () => {
		const { changes, applies, loaded } = queue();
		changes.bind(loaded);
		for (const fails of [false, true]) {
			assert.equal(changes.changing.value, false);
			const apply = changes.apply(context);
			const rollout = await applies.next();
			assert.equal(changes.changing.value, true);
			if (fails) rollout.reject(new Error("no apply"));
			else rollout.resolve(CLEAN);
			await Promise.allSettled([apply]);
			assert.equal(changes.changing.value, false);
		}
	});

	it("runs a change to its end once its turn came, its caller aborted meanwhile: the rollout runs, the debt is paid", async () => {
		const { changes, applies, loaded } = queue();
		changes.bind(loaded);
		const caller = withCancel(context);
		const answer = changes.change(
			source(async () => PUBLISHED),
			caller.context,
		);
		const rollout = await applies.next();
		// The server's own context, carrying the identity the change was made for.
		assert.equal(
			rollout.context.abortSignal,
			applies.own.abortSignal,
			"the rollout runs in the server's own context",
		);
		caller.cancel(new Error("gone"));
		await assert.rejects(answer, /gone/);
		assert.deepEqual(owed(changes), [POLLS]);
		rollout.resolve(CLEAN);
		// The next turn starts once the change settled: by then its own rollout paid what it owed.
		const apply = changes.apply(context);
		const next = await applies.next();
		assert.deepEqual(owed(changes), []);
		next.resolve(CLEAN);
		await apply;
	});

	it("Apply's requester gone during its rollout stops waiting; the rollout settles and pays before the next turn", async () => {
		const { changes, applies, loaded } = queue();
		changes.bind(loaded);
		const published = changes.change(
			source(async () => PUBLISHED),
			context,
		);
		(await applies.next()).reject(new Error("discovery refused"));
		await published;
		const requester = withCancel(context);
		const apply = changes.apply(requester.context);
		const rollout = await applies.next();
		requester.cancel(new Error("the owner left"));
		await assert.rejects(apply, /the owner left/);
		rollout.resolve(CLEAN);
		const next = changes.apply(context);
		const after = await applies.next();
		assert.deepEqual(owed(changes), [], "Apply's rollout paid what it delivered");
		after.resolve(CLEAN);
		await next;
	});

	it("runs the startup commit before a pi.json generation queued during the load", async () => {
		const { changes, loaded } = queue();
		const order: string[] = [];
		const startup = changes.change(
			source(async () => {
				order.push("startup commit");
				return { published: [], outcomes: [] };
			}),
			context,
		);
		const generation = changes.config(() => {
			order.push("pi.json generation");
			return undefined;
		}, context);
		changes.bind(loaded);
		await Promise.all([startup, generation]);
		assert.deepEqual(order, ["startup commit", "pi.json generation"], "the startup commit first");
	});

	it("Apply takes its turn behind a change, and the next change waits for Apply's rollout", async () => {
		const { changes, applies, loaded } = queue();
		changes.bind(loaded);
		const apply = changes.apply(context);
		const applying = await applies.next();
		assert.equal(applying.context, context, "Apply runs for its requester");
		let published = false;
		const after = changes.change(
			source(async () => {
				published = true;
				return { published: [], outcomes: [] };
			}),
			context,
		);
		await Promise.resolve();
		assert.equal(published, false);
		applying.resolve(CLEAN);
		await apply;
		await after;
		assert.equal(published, true);
	});
});

describe("what a source change owes", () => {
	it("a publication that throws: the change rejects, nothing owed, nothing rolled out", async () => {
		const { changes, applies, loaded } = queue();
		changes.bind(loaded);
		await assert.rejects(
			changes.change(
				source(async () => {
					throw new Error("every change refused");
				}),
				context,
			),
			/every change refused/,
		);
		assert.deepEqual(owed(changes), []);
		assert.equal(applies.started, 0);
	});

	it("nothing published and nothing owed: delivered with no record and the outcomes, no rollout", async () => {
		const { changes, applies, loaded } = queue();
		changes.bind(loaded);
		const outcomes: SourcePublished["outcomes"] = [
			{ source: POLLS.source, outcome: { kind: "refused", why: "pinned by pi.json" } },
		];
		assert.deepEqual(
			await changes.change(
				source(async () => ({ published: [], outcomes })),
				context,
			),
			{
				kind: "delivered",
				switched: [],
				sources: outcomes,
				record: null,
			},
		);
		assert.equal(applies.started, 0);
	});

	for (const [title, failed, why, after = NOTHING_RUNS] of [
		[
			"a host of a kind it built failed",
			result(record([["server", [{ kind: "failed", host: "server", lines: ["exited"] }]]]), [
				[POLLS.repository, "server", "script"],
			]),
			"server failed",
		],
		[
			"one of its plugins failed on a host",
			result(
				record([
					[
						"server",
						[
							{
								kind: "reloaded",
								host: "server",
								failed: [{ plugin: ids.pluginPath("npm-polls/votes"), lines: ["x"] }],
							},
						],
					],
				]),
				[["npm-polls/votes", "server", "script"]],
			),
			"npm-polls/votes failed on server",
		],
		[
			"a repository whose facet failed its build stays owed, no worker running",
			result(
				record([
					["server", [CLEAN_SERVER]],
					["workers", []],
				]),
				[[POLLS.repository, "worker", "failed"]],
			),
			"npm-polls's worker facet failed to build",
		],
		[
			"one of its plugins removed, a worker it ran on failing",
			result(
				record([
					["server", [CLEAN_SERVER]],
					["workers", [{ kind: "failed", host: "session:s1", lines: ["exited"] }]],
				]),
				[],
				[POLLS.repository],
			),
			"npm-polls is not removed from every worker host yet",
			{ kinds: { server: [], worker: [folder(POLLS.repository)] } },
		],
		[
			"a plugin of its own whose new manifest dropped its worker facet, the workers step failing",
			result(
				record([
					["server", [CLEAN_SERVER]],
					["workers", [{ kind: "failed", host: "session:s1", lines: ["exited"] }]],
				]),
				[[POLLS.repository, "server", "script"]],
			),
			"npm-polls is not removed from every worker host yet",
			{ kinds: { server: [folder(POLLS.repository)], worker: [folder(POLLS.repository)] } },
		],
		[
			"the rollout stopped",
			result({ ...record([["server", [CLEAN_SERVER]]]), stopped: { step: "workers", lines: ["x"] } }),
			"the rollout stopped at its workers step",
		],
	] satisfies [string, AppliedRollout, string, AppliedIdentity?][]) {
		it(`${title}: owed with the record and why, until a later rollout delivers it`, async () => {
			const { changes, applies, applied, loaded } = queue();
			changes.bind(loaded);
			const answer = changes.change(
				source(async () => PUBLISHED),
				context,
			);
			applied.value = after;
			(await applies.next()).resolve(failed);
			assert.deepEqual(
				await answer,
				{ kind: "owed", switched: [], sources: PUBLISHED.outcomes, record: failed.record, why },
				"owed until a rollout delivers it",
			);
			assert.deepEqual(owed(changes), [POLLS]);
			// A later change with nothing of its own rolls out what is still owed, and pays it.
			const retry = changes.change(
				source(async () => ({ published: [], outcomes: [] })),
				context,
			);
			// The retry delivered: no kind runs an old facet of it any more.
			applied.value = NOTHING_RUNS;
			(await applies.next()).resolve(CLEAN);
			assert.deepEqual(await retry, { kind: "delivered", switched: [], sources: [], record: CLEAN.record });
			assert.deepEqual(owed(changes), []);
		});
	}

	it("a server-only plugin removed while a worker host fails is delivered: no worker ran it", async () => {
		const { changes, applies, applied, loaded } = queue();
		changes.bind(loaded);
		const answer = changes.change(
			source(async () => PUBLISHED),
			context,
		);
		applied.value = { kinds: { server: [], worker: [] } };
		(await applies.next()).resolve(
			result(
				record([
					["server", [CLEAN_SERVER]],
					["workers", [{ kind: "failed", host: "session:s1", lines: ["exited"] }]],
				]),
				[],
				[POLLS.repository],
			),
		);
		assert.equal((await answer).kind, "delivered");
		assert.deepEqual(owed(changes), []);
	});

	it("rolls out only what is owed: the published repositories' plugins, recorded as a source change", async () => {
		const { changes, applies, loaded } = queue();
		changes.bind(loaded);
		const answer = changes.change(
			source(async () => PUBLISHED),
			context,
		);
		const rollout = await applies.next();
		assert.deepEqual(rollout.scope, { kind: "source", sources: [POLLS.source] });
		assert.deepEqual(
			["npm-polls", "npm-polls/votes", "npm-pollster", "ports"].map((name) => rollout.taken?.(name)),
			[true, true, false, false],
			"only the owed repository's plugins",
		);
		rollout.resolve(CLEAN);
		await answer;
	});

	it("a plugin of its own removed from every host, and another plugin failing, leave nothing owed", async () => {
		const { changes, applies, loaded } = queue();
		changes.bind(loaded);
		const other = result(
			record([
				[
					"server",
					[
						{
							kind: "reloaded",
							host: "server",
							failed: [{ plugin: ids.pluginPath("npm-pollster"), lines: ["x"] }],
						},
					],
				],
				["workers", []],
				["web", [{ kind: "reloaded", host: "web", failed: [] }]],
			]),
			[
				["npm-polls/votes", "server", "script"],
				["npm-pollster", "server", "script"],
			],
			["npm-polls/old"],
		);
		const answer = changes.change(
			source(async () => PUBLISHED),
			context,
		);
		(await applies.next()).resolve(other);
		assert.equal((await answer).kind, "delivered");
		assert.deepEqual(owed(changes), []);
	});

	it("a rollout that rejects (a build that threw): owed with no record and its words", async () => {
		const { changes, applies, loaded } = queue();
		changes.bind(loaded);
		const answer = changes.change(
			source(async () => PUBLISHED),
			context,
		);
		(await applies.next()).reject(new Error("discovery refused"));
		assert.deepEqual(await answer, {
			kind: "owed",
			switched: [],
			sources: PUBLISHED.outcomes,
			record: null,
			why: "discovery refused",
		});
		assert.deepEqual(owed(changes), [POLLS]);
	});

	it("Apply pays what its rollout delivered", async () => {
		const { changes, applies, loaded } = queue();
		changes.bind(loaded);
		const answer = changes.change(
			source(async () => PUBLISHED),
			context,
		);
		(await applies.next()).reject(new Error("discovery refused"));
		await answer;
		const apply = changes.apply(context);
		(await applies.next()).resolve(CLEAN);
		await apply;
		assert.deepEqual(owed(changes), []);
	});
});

/** The published plugin's server facet, which loads. */
const FACET = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\n\nexport default defineFacet(() => {});\n';

describe("a switch", () => {
	/** Polls, running on the server and in workers, on by default. */
	const POLLS_ROW = row("polls", "acme.polls", ["server", "worker"]);
	/** Polls as each kind runs it. */
	const RUNNING: AppliedIdentity = {
		kinds: { server: [folder("polls", "acme.polls")], worker: [folder("polls", "acme.polls")] },
	};

	it("refuses a name no plugin has: nothing written, nothing rolled out", async () => {
		const { changes, applies, loaded, writes } = queue([POLLS_ROW]);
		changes.bind(loaded);
		const answer = await changes.change({ kind: "switch", request: { plugins: ["acme.gone"], on: false } }, context);
		assert.deepEqual(
			answer,
			{ kind: "refused", refusals: [{ kind: "unknown", name: "acme.gone", why: "no plugin has it" }] },
			"nothing written for a refused switch",
		);
		assert.deepEqual([writes, applies.started], [[], 0], "nothing written for a refused switch");
	});

	it("refuses a plugin whose folder moved since it was applied: nothing written", async () => {
		const { changes, applies, loaded, writes } = queue([POLLS_ROW]);
		const rows = loaded.rows();
		changes.bind({
			...loaded,
			rows: () => ({
				...rows,
				scopeOf: () => ({ kind: "refused", why: "moved", plugins: [ids.pluginPath("polls")] }),
			}),
		});
		const answer = await changes.change({ kind: "switch", request: { plugins: ["acme.polls"], on: false } }, context);
		assert.deepEqual(answer, {
			kind: "refused",
			refusals: [
				{
					kind: "identity",
					plugin: "acme.polls",
					words: "acme.polls moved to another folder since it was applied: Apply delivers both",
				},
			],
		});
		assert.deepEqual([writes, applies.started], [[], 0]);
	});

	it("turns a running plugin off: written, its removal owed and rolled out, paid once no kind runs it", async () => {
		const { changes, applies, applied, loaded, writes, selection } = queue([POLLS_ROW]);
		changes.bind(loaded);
		applied.value = RUNNING;
		const answer = changes.change({ kind: "switch", request: { plugins: ["acme.polls"], on: false } }, context);
		// Its rollout starts, or (owing nothing) the change answers at once.
		const rollout = await Promise.race([applies.next(), answer.then(() => undefined)]);
		assert.deepEqual(changes.owed.value.plugins, { "acme.polls": "off" }, "the switch owes the removal");
		assert.ok(rollout !== undefined);
		assert.deepEqual(rollout.scope, { kind: "switch", plugins: ["acme.polls"] }, "a targeted apply of the switch");
		assert.deepEqual(
			[rollout.taken?.("polls"), rollout.taken?.("ports")],
			[true, false],
			"it takes the switched plugin's folder alone",
		);
		assert.deepEqual(writes, [[{ plugin: "acme.polls", on: false }]]);
		assert.equal(selection.inputs.switches.get(ids.plugin("acme.polls")), false, "the next discovery chooses by it");
		applied.value = { kinds: { server: [], worker: [] } };
		rollout.resolve(CLEAN);
		assert.deepEqual(await answer, {
			kind: "delivered",
			switched: [{ plugin: "acme.polls", on: false }],
			sources: [],
			record: CLEAN.record,
		});
		assert.deepEqual(changes.owed.value.plugins, {});
	});

	it("a kind still running the plugin keeps its removal owed until a later rollout removes it", async () => {
		const { changes, applies, applied, loaded } = queue([POLLS_ROW]);
		changes.bind(loaded);
		applied.value = RUNNING;
		const answer = changes.change({ kind: "switch", request: { plugins: ["acme.polls"], on: false } }, context);
		const rollout = await applies.next();
		applied.value = { kinds: { server: [], worker: [folder("polls", "acme.polls")] } };
		rollout.resolve(CLEAN);
		const owedAnswer = await answer;
		assert.deepEqual(
			owedAnswer.kind === "owed" ? owedAnswer.why : owedAnswer.kind,
			"acme.polls is not removed from every worker host yet",
			"owed while a worker runs it",
		);
		const apply = changes.apply(context);
		const next = await applies.next();
		applied.value = { kinds: { server: [], worker: [] } };
		next.resolve(CLEAN);
		await apply;
		assert.deepEqual(changes.owed.value.plugins, {}, "Apply's rollout paid it");
	});

	it("a switch that changes nothing that runs owes nothing: written, nothing rolled out", async () => {
		const { changes, applies, loaded, writes } = queue([row("ports", "acme.ports", ["server"], "off")]);
		changes.bind(loaded);
		const answer = await changes.change({ kind: "switch", request: { plugins: ["acme.ports"], on: false } }, context);
		assert.deepEqual(answer, {
			kind: "delivered",
			switched: [{ plugin: "acme.ports", on: false }],
			sources: [],
			record: null,
		});
		assert.deepEqual([writes.length, applies.started], [1, 0]);
	});

	it("turning on a plugin whose worker facet fails to build stays owed, no worker running", async () => {
		const { changes, applies, applied, loaded } = queue([row("polls", "acme.polls", ["server", "worker"], "off")]);
		changes.bind(loaded);
		applied.value = { kinds: { server: [] } };
		const answer = changes.change({ kind: "switch", request: { plugins: ["acme.polls"], on: true } }, context);
		const rollout = await applies.next();
		assert.deepEqual(changes.owed.value.plugins, { "acme.polls": "on" });
		applied.value = { kinds: { server: [folder("polls", "acme.polls")] } };
		rollout.resolve(
			result(
				record([
					["server", [CLEAN_SERVER]],
					["workers", []],
				]),
				[
					["polls", "server", "script"],
					["polls", "worker", "failed"],
				],
			),
		);
		const owedAnswer = await answer;
		assert.deepEqual(
			owedAnswer.kind === "owed" ? owedAnswer.why : owedAnswer.kind,
			"acme.polls's worker facet failed to build",
			"a failed build is never paid",
		);
	});
});

describe("source changes on Pi Roam's server", () => {
	it("delivers a published plugin; one failing on the server stays owed until an Apply delivers it", async (t) => {
		const server = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		const publishing = (text: string) =>
			source(async () => {
				await written(join(server.userRoot, POLLS.repository, "plugin.json"), manifestOf("acme.polls"));
				await writeFile(join(server.userRoot, POLLS.repository, "server.ts"), text);
				return PUBLISHED;
			});
		const delivered = await runtime.plugins.change(publishing(FACET), context);
		assert.equal(delivered.kind, "delivered", JSON.stringify(delivered));
		assert.deepEqual(delivered.kind === "delivered" ? delivered.sources : [], PUBLISHED.outcomes);
		const broken = await runtime.plugins.change(publishing('throw new Error("polls: broken");\n'), context);
		assert.equal(broken.kind, "owed", JSON.stringify(broken));
		assert.match(broken.kind === "owed" ? broken.why : "", /^npm-polls failed on server/);
		assert.deepEqual(await owedOn(runtime), { plugins: {}, repositories: [POLLS] });
		await writeFile(join(server.userRoot, POLLS.repository, "server.ts"), FACET);
		await server.apply(context);
		assert.deepEqual(await owedOn(runtime), { plugins: {}, repositories: [] });
	});

	it("a repository whose worker facet fails to build, no worker running, stays owed", async (t) => {
		const server = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		const answer = await runtime.plugins.change(
			source(async () => {
				await written(join(server.userRoot, POLLS.repository, "plugin.json"), manifestOf("acme.polls"));
				await written(join(server.userRoot, POLLS.repository, "worker.ts"), "export default {{{ syntax error");
				return PUBLISHED;
			}),
			context,
		);
		assert.equal(answer.kind, "owed", JSON.stringify(answer));
		assert.equal(answer.kind === "owed" ? answer.why : "", "npm-polls's worker facet failed to build");
		assert.deepEqual(await owedOn(runtime), { plugins: {}, repositories: [POLLS] });
	});

	it("a plugin that drops its web facet stays owed while the page step, refused, keeps the old one", async (t) => {
		const server = await testServer({ leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		const view = (await server.host.registry(ServerRuntime, context)).value.plugins;
		const repository = POLLS.repository;
		const dir = join(server.userRoot, repository);
		await mkdir(dir);
		await writeFile(
			join(dir, "plugin.json"),
			JSON.stringify({ name: "acme.polls", title: "X", description: "X", version: "1.0.0" }),
		);
		await writeFile(join(dir, "server.ts"), FACET);
		await writeFile(join(dir, "web.ts"), FACET);
		await server.apply(context);
		const web = () =>
			view
				.rows()
				.applied()
				.kinds.web?.find(({ plugin }) => plugin === repository)?.name;
		assert.equal(web(), "acme.polls");
		// The page step refuses once: a base file the page read changed.
		t.mock.method(INSTALLED_BASES, "pageRead", () => ["base.ts"], { times: 1 });
		const answer = await view.change(
			source(async () => {
				await rm(join(dir, "web.ts"));
				await writeFile(join(dir, "server.ts"), `${FACET}export const version = 2;\n`);
				return { published: [repository], outcomes: [] };
			}),
			context,
		);
		assert.equal(answer.record?.steps.at(-1)?.hosts[0]?.kind, "failed");
		assert.equal(web(), "acme.polls", "the page still runs its old web facet");
		assert.equal(answer.kind, "owed", "owed while a kind runs a facet the plugin dropped");
	});

	// Astra, final review of ERNDL-1838: Check again on another folder cleared this debt, its fix never shipped.
	it("keeps a repository owed across Check again on another plugin, which pays only its own debts", async (t) => {
		const server = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		const other = ids.pluginPath("other");
		await written(join(server.userRoot, other, "plugin.json"), manifestOf("acme.other"));
		await written(join(server.userRoot, other, "server.ts"), FACET);
		await server.apply(context);
		const worker = join(server.userRoot, POLLS.repository, "worker.ts");
		const published = await runtime.plugins.change(
			source(async () => {
				await written(join(server.userRoot, POLLS.repository, "plugin.json"), manifestOf("acme.polls"));
				await written(worker, "export default {{{ syntax error");
				return PUBLISHED;
			}),
			context,
		);
		assert.equal(published.kind, "owed", JSON.stringify(published));
		await writeFile(worker, FACET);
		const root = runtime.plugins.rows().byPath(other)!.root;
		assert.equal((await runtime.plugins.recheck({ plugin: other, root }, context)).kind, "applied");
		const runs = () =>
			runtime.plugins
				.rows()
				.applied()
				.kinds.worker?.some(({ name }) => name === "acme.polls") === true;
		assert.equal(runs(), false, "the repository's fix is outside Check again");
		assert.deepEqual((await owedOn(runtime))?.repositories, [POLLS], "still owed until it ships");
		await server.apply(context);
		assert.equal(runs(), true);
		assert.deepEqual((await owedOn(runtime))?.repositories, []);
	});
});

describe("switches on Pi Roam's server", () => {
	it("turns a plugin off and on: its code leaves and comes back, its row says so, and a restart keeps it off", async (t) => {
		let server = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		const dir = join(server.userRoot, "polls");
		await mkdir(dir);
		await writeFile(
			join(dir, "plugin.json"),
			JSON.stringify({ name: "acme.polls", version: "1.0.0", title: "Polls", description: "Polls." }),
		);
		await writeFile(
			join(dir, "server.ts"),
			`import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";

export default defineFacet((host) => {
	contribute(host, plugin("acme.polls").id("ping"), (self) => {
		self.contribute(ServerCommands, { name: "polls-ping", run: async () => "pong" });
	});
});
`,
		);
		await server.apply(context);
		const runs = async () => (await server.host.registry(ServerCommands, context)).value.has("polls-ping");
		const switchOf = async () => {
			const runtime = (await server.host.registry(ServerRuntime, context)).value;
			return runtime.plugins.rows().byName(ids.plugin("acme.polls"))?.switch;
		};
		const switching = async (on: boolean) => {
			const runtime = (await server.host.registry(ServerRuntime, context)).value;
			return runtime.plugins.change({ kind: "switch", request: { plugins: ["acme.polls"], on } }, context);
		};
		assert.equal(await runs(), true);
		const off = await switching(false);
		assert.equal(off.kind, "delivered", JSON.stringify(off));
		assert.equal(await runs(), false, "its code left the server");
		assert.deepEqual(await switchOf(), { kind: "free", on: false, from: "app" });
		server = await server.restart(context);
		assert.equal(await runs(), false, "off after a restart: the start read the stored switch");
		const on = await switching(true);
		assert.equal(on.kind, "delivered", JSON.stringify(on));
		assert.equal(await runs(), true, "its code came back");
		assert.deepEqual(await switchOf(), { kind: "free", on: true, from: "app" });
	});

	it("holds the selection store for a switch's write alone: no reference outlives its turn", async (t) => {
		const { server, change } = await switchFixture(t, "server.ts", GOOD);
		const references = server.host.references(PluginStateStore);
		const before = references.value.length;
		for (let i = 0; i < 5; i++) assert.equal((await change(true)).kind, "delivered");
		assert.equal(references.value.length, before, "no store reference left by the switches");
	});

	it("refuses a name two folders claim as one identity refusal, never as a name no plugin has", async (t) => {
		const { server, runtime, change } = await switchFixture(t, "server.ts", GOOD);
		await putPlugin(server.userRoot, "two", X, "server.ts", GOOD);
		await server.apply(context);
		const answer = await change(false);
		assert.deepEqual(
			answer.kind === "refused" ? answer.refusals.map(({ kind }) => kind) : answer.kind,
			["identity"],
			"two claimants: the identity refusal alone",
		);
		assert.equal(runtime.plugins.rows().scopeOf(ids.plugin(X)).kind, "refused");
	});

	it("owes an enable whose kind has no set yet: its facet fails to build, nothing ran it", async (t) => {
		const { runtime, change } = await switchFixture(t, "worker.ts", BROKEN, "off");
		assert.equal(runtime.plugins.rows().applied().kinds.worker, undefined, "no worker set yet");
		const answer = await change(true);
		assert.equal(answer.kind, "owed", `no build of it ran anywhere: ${JSON.stringify(answer)}`);
	});

	it("a switch reversing a failed enable takes the plugin out of the next worker's set too", async (t) => {
		const { runtime, change } = await switchFixture(t, "worker.ts", GOOD, "off");
		const inNext = async () => (await runtime.workerScripts(context)).some(({ plugin }) => plugin.name === "one");
		failWorkersOnce(t, (await runtime.runner(context))!);
		assert.equal((await change(true)).kind, "owed");
		const off = await change(false);
		assert.equal(off.kind, "delivered", JSON.stringify(off));
		assert.equal(await inNext(), false, "the reversed enable leaves nothing in the next worker's set");
	});

	it("a switch reversing a failed removal puts the plugin back in the next worker's set", async (t) => {
		const { runtime, change } = await switchFixture(t, "worker.ts", GOOD);
		const inNext = async () => (await runtime.workerScripts(context)).some(({ plugin }) => plugin.name === "one");
		assert.equal(await inNext(), true);
		failWorkersOnce(t, (await runtime.runner(context))!);
		assert.equal((await change(false)).kind, "owed");
		const on = await change(true);
		assert.equal(on.kind, "delivered", JSON.stringify(on));
		assert.equal(await inNext(), true, "the reversed removal puts it back in the next worker's set");
	});

	it("the same switch again after a failed rollout retries it and delivers", async (t) => {
		const { runtime, change } = await switchFixture(t, "worker.ts", GOOD, "off");
		await runtime.workerScripts(context);
		failWorkersOnce(t, (await runtime.runner(context))!);
		assert.equal((await change(true)).kind, "owed");
		const again = await change(true);
		assert.equal(again.kind, "delivered", JSON.stringify(again));
		assert.notEqual(again.kind === "delivered" ? again.record : null, null, "rolled out again");
	});

	for (const kind of ["workers", "web"] as const)
		it(`an enable making the ${kind}' first set pays nothing when that step failed`, async (t) => {
			let server = await testServer(
				{ plugins: [], leaveOut: onlyBuiltIns("control", "runner"), bases: "installed" },
				context,
			);
			t.after(() => server.close(context));
			await putPlugin(server.userRoot, "one", X, kind === "workers" ? "worker.ts" : "web.ts", GOOD, "off");
			await writeFile(join(server.userRoot, "one", "server.ts"), GOOD);
			server = await server.restart(context);
			const runtime = (await server.host.registry(ServerRuntime, context)).value;
			if (kind === "workers") failWorkersOnce(t, (await runtime.runner(context))!);
			// The page step refuses to publish while a file of the page's base changed.
			else t.mock.method(INSTALLED_BASES, "pageRead", () => ["base.ts"], { times: 1 });
			const answer = await runtime.plugins.change({ kind: "switch", request: { plugins: [X], on: true } }, context);
			assert.equal(answer.kind, "owed", `a first set's failed step pays nothing: ${JSON.stringify(answer)}`);
		});

	it("shows a delivered off at once, before any worker took the plugin's set", async (t) => {
		const { server, change } = await switchFixture(t, "worker.ts", GOOD);
		assert.equal((await change(false)).kind, "delivered");
		const row = await listed(server);
		assert.deepEqual([row?.switch, row?.state], [{ kind: "free", on: false, from: "app" }, "off"], "projected off");
	});

	it("shows an enable whose discovery was refused as switched on and pending", async (t) => {
		const { server, change } = await switchFixture(t, "server.ts", GOOD, "off");
		t.mock.method(
			PluginSelection.prototype,
			"judge",
			async () => {
				throw new Error("unable to read");
			},
			{ times: 1 },
		);
		const answer = await change(true);
		assert.deepEqual(
			[answer.kind, answer.kind === "refused" ? undefined : answer.record],
			["owed", null],
			JSON.stringify(answer),
		);
		const row = await listed(server);
		assert.deepEqual(
			[row?.switch, row?.state],
			[{ kind: "free", on: true, from: "app" }, "on_pending"],
			"the committed switch shown, its start owed",
		);
	});

	it("shows a plugin of a repository whose rollout failed as pending", async (t) => {
		const { server, runtime } = await switchFixture(t, "server.ts", GOOD);
		const answer = await runtime.plugins.change(
			{
				kind: "source",
				sources: [{ repository: "one", source: "npm:one" as PluginSourceKey }],
				publish: async () => {
					await putPlugin(server.userRoot, "one", X, "server.ts", BROKEN);
					return { published: ["one"], outcomes: [] };
				},
			},
			context,
		);
		assert.equal(answer.kind, "owed");
		assert.equal((await listed(server))?.state, "on_pending", "the owed repository's plugin pending");
	});

	it("ships nothing for a switch whose plugin's folder now holds another plugin: owed, the other never loaded", async (t) => {
		const { server, change } = await switchFixture(t, "server.ts", GOOD);
		await putPlugin(
			server.userRoot,
			"one",
			"acme.y",
			"server.ts",
			`import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";

export default defineFacet((host) => {
	contribute(host, plugin("acme.y").id("ping"), (self) => {
		self.contribute(ServerCommands, { name: "y-ping", run: async () => "pong" });
	});
});
`,
		);
		const answer = await change(false);
		const loaded = (await server.host.registry(ServerCommands, context)).value.has("y-ping");
		assert.deepEqual(
			[loaded, answer.kind, answer.kind === "owed" ? answer.record : undefined],
			[false, "owed", null],
			"the folder's other plugin never built: the captured identity refused the discovery",
		);
	});

	it("takes the Pi's pi.json plugins.off and plugins.on live: reported per generation, rolled out, locked rows", async (t) => {
		const { server, runtime } = await switchFixture(t, "server.ts", PINGING);
		const commands = await server.host.registry(ServerCommands, context);
		const reportOf = async (what: string) =>
			(await runtime.config.check(within(what, context))).files
				.find(({ name }) => name === "pi.json")
				?.entries.filter(({ reporter }) => reporter === "pi.plugin-state")
				.map(({ at, status }) => [at, status]);
		await writeFile(
			join(server.dataDir, "pi.json"),
			JSON.stringify({ plugins: { off: [X, "acme.nobody", "Not A Name", "acme.both"], on: ["acme.both"] } }),
		);
		assert.deepEqual(
			await reportOf("the report of plugins.off"),
			[
				["/plugins/off/0", "applied"],
				["/plugins/off/1", "waiting"],
				["/plugins/off/2", "not-applied"],
				["/plugins/off/3", "not-applied"],
				["/plugins/on/0", "not-applied"],
			],
			"each entry of the newest generation judged",
		);
		await until(commands, (served) => !served.has("x-ping"), within("acme.x off by pi.json", context));
		const row = await listed(server);
		const current = row?.switch;
		assert.equal(
			current?.kind === "locked" ? current.by.kind : JSON.stringify(current),
			"file",
			"locked by the file",
		);
		await writeFile(join(server.dataDir, "pi.json"), "{}");
		assert.deepEqual(await reportOf("the report of an empty plugins section"), [], "an empty report, still made");
		await until(commands, (served) => served.has("x-ping"), within("acme.x back on", context));
	});

	it("rolls out only what a switch owes: a plugin added and not applied stays a change for Apply", async (t) => {
		const { server, change } = await switchFixture(t, "server.ts", PINGING);
		const commands = await server.host.registry(ServerCommands, context);
		await putPlugin(server.userRoot, "fresh", "acme.fresh", "server.ts", pinging("acme.fresh", "fresh-ping"));
		assert.equal((await change(false)).kind, "delivered");
		assert.equal((await change(true)).kind, "delivered");
		assert.equal(commands.value.has("fresh-ping"), false, "neither switch's rollout built the new plugin");
		await server.apply(context);
		assert.equal(commands.value.has("fresh-ping"), true, "Apply delivers it");
	});

	it("owes the removal of a plugin that runs though its default turned off unapplied: never a delivered no-op", async (t) => {
		const { server, change } = await switchFixture(t, "server.ts", PINGING);
		const commands = await server.host.registry(ServerCommands, context);
		await putPlugin(server.userRoot, "one", X, "server.ts", PINGING, "off");
		const off = await change(false);
		assert.ok(off.kind === "delivered" && off.record !== null, `rolled out: ${JSON.stringify(off)}`);
		assert.equal(commands.value.has("x-ping"), false, "its code left the server");
	});

	it("refuses in the hook a switch on of a plugin moved since: owed, nothing built", async (t) => {
		const { server, change } = await switchFixture(t, "server.ts", PINGING, "off");
		const commands = await server.host.registry(ServerCommands, context);
		await rename(join(server.userRoot, "one"), join(server.userRoot, "two"));
		const on = await change(true);
		assert.deepEqual(
			[on.kind, on.kind === "owed" ? on.record : undefined],
			["owed", null],
			`the moved folder never built: ${JSON.stringify(on)}`,
		);
		assert.equal(commands.value.has("x-ping"), false);
	});

	it("shows a lock that keeps the same position at once, owing nothing and rolling nothing out", async (t) => {
		const { server, runtime } = await switchFixture(t, "server.ts", PINGING);
		const switchNow = async () => (await listed(server))?.switch;
		const lastApply = async () => {
			const attached = (await runtime.plugins.lastApply({ advance: () => {}, end: () => {} }, context))!;
			attached.detach();
			return attached.value?.seq;
		};
		const before = await lastApply();
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { on: [X] } }));
		await runtime.config.check(within("the lock's generation taken", context));
		assert.equal((await switchNow())?.kind, "locked", "locked by the file at once");
		await writeFile(join(server.dataDir, "pi.json"), "{}");
		await runtime.config.check(within("the lock removed", context));
		assert.deepEqual(await switchNow(), { kind: "free", on: true, from: "default" }, "free again");
		assert.deepEqual(
			[await lastApply(), (await owedOn(runtime))?.plugins],
			[before, {}],
			"nothing owed, nothing rolled out",
		);
	});

	it("takes the newest pi.json generation: an app switch and the file's lock, the file's newest winning", async (t) => {
		const { server, runtime, change } = await switchFixture(t, "server.ts", PINGING);
		const commands = await server.host.registry(ServerCommands, context);
		assert.equal((await change(false)).kind, "delivered", "the app's switch");
		// Two generations in a row: the turn takes the newest, the first is judged by it.
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { off: [X] } }));
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { on: [X] } }));
		await runtime.config.check(within("the newest generation", context));
		await until(commands, (served) => served.has("x-ping"), within("on by the file's newest generation", context));
		const refused = await change(false);
		assert.deepEqual(
			refused.kind === "refused" ? refused.refusals.map(({ kind }) => kind) : refused.kind,
			["locked"],
			"the file's lock refuses the app",
		);
	});

	it("switches the Pi's own copy of a name both owner roots hold, the shared copy in its scope", async (t) => {
		const shared = await mkdtemp(join(tmpdir(), "pi-roam-shared-"));
		t.after(() => rm(shared, { recursive: true, force: true }));
		let server = await testServer(
			{ plugins: [], leaveOut: onlyBuiltIns("control"), bases: "installed", sharedRoot: shared },
			context,
		);
		t.after(() => server.close(context));
		await putPlugin(server.userRoot, "one", X, "server.ts", PINGING);
		await putPlugin(shared, "one", X, "server.ts", pinging(X, "shared-ping"));
		server = await server.restart(context);
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		const commands = await server.host.registry(ServerCommands, context);
		assert.deepEqual([commands.value.has("x-ping"), commands.value.has("shared-ping")], [true, false]);
		const off = await runtime.plugins.change({ kind: "switch", request: { plugins: [X], on: false } }, context);
		assert.equal(off.kind, "delivered", JSON.stringify(off));
		assert.ok(
			off.kind === "delivered" && off.record?.scope?.kind === "switch",
			"one switch of the name, the shared copy taken with it",
		);
		assert.deepEqual([commands.value.has("x-ping"), commands.value.has("shared-ping")], [false, false], "both off");
	});

	it("keeps a published repository owed past a refused discovery, Apply counting it with no row, and an Apply delivers it", async (t) => {
		const { server, runtime } = await switchFixture(t, "server.ts", GOOD);
		const commands = await server.host.registry(ServerCommands, context);
		const plugins = await (await server.client(await owner(server, context), context)).get(
			ControlPlugins,
			{},
			context,
		);
		t.mock.method(
			PluginSelection.prototype,
			"judge",
			async () => {
				throw new Error("unable to read");
			},
			{ times: 1 },
		);
		const answer = await runtime.plugins.change(
			{
				kind: "source",
				sources: [
					{ repository: "npm-new", source: "npm:new" as PluginSourceKey },
					{ repository: "npm-refused", source: "npm:refused" as PluginSourceKey },
				],
				publish: async () => {
					await putPlugin(server.userRoot, "npm-new", "acme.new", "server.ts", pinging("acme.new", "new-ping"));
					return {
						published: ["npm-new"],
						outcomes: [{ source: "npm:refused" as PluginSourceKey, outcome: { kind: "refused", why: "nope" } }],
					};
				},
			},
			context,
		);
		assert.deepEqual([answer.kind, answer.kind === "owed" ? answer.record : undefined], ["owed", null]);
		assert.deepEqual(
			(await owedOn(runtime))?.repositories.map(({ repository }) => repository),
			["npm-new"],
		);
		await until(plugins.toApply, (count) => count === 1, within("Apply counting the owed repository", context));
		await plugins.apply({}, context);
		await until(plugins.toApply, (count) => count === 0, within("Apply delivered it", context));
		assert.equal(commands.value.has("new-ping"), true, "the published plugin runs");
	});

	it("reports a pi.json entry waiting for its plugin again once a discovery finds it: applied", async (t) => {
		const { server, runtime } = await switchFixture(t, "server.ts", GOOD);
		const statusOf = async (what: string) =>
			(await runtime.config.check(within(what, context))).files
				.find(({ name }) => name === "pi.json")
				?.entries.find(({ reporter, at }) => reporter === "pi.plugin-state" && at === "/plugins/off/0")?.status;
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { off: ["acme.new"] } }));
		assert.equal(await statusOf("the report before the plugin"), "waiting");
		await putPlugin(server.userRoot, "new", "acme.new", "server.ts", GOOD);
		await server.apply(context);
		assert.equal(await statusOf("the report once the plugin came"), "applied", "reported again against the new rows");
	});

	it("an off while the first worker set builds leaves the plugin out of every later worker set", async (t) => {
		// The build is held through the run's facet cache: a run without one (the mutation runner's copy) can't hold it.
		if (FACET_CACHE === undefined) return t.skip("needs the run's facet cache to hold a build");
		const { runtime, change } = await switchFixture(t, "worker.ts", GOOD);
		const built = held(t, FACET_CACHE, "one", "worker");
		const first = runtime.workerScripts(context);
		await built.entered;
		// The first set's build goes on while the switch takes its turn: released once the removal is owed.
		const owing = (await runtime.plugins.owed(
			{
				advance: (call) => {
					if (call.kind === "value" && (call.value as OwedState).plugins[X] === "off") built.release();
				},
				end: () => {},
			},
			context,
		))!;
		try {
			assert.equal((await change(false)).kind, "delivered");
		} finally {
			owing.detach();
			built.release();
		}
		await first;
		assert.equal(await inNextWorker(runtime), false, "the switched-off plugin in no later worker set");
	});

	it("an off before any worker ran leaves the plugin out of the first worker set, also when its discovery fails", async (t) => {
		const { runtime, change } = await switchFixture(t, "worker.ts", GOOD);
		assert.equal((await change(false)).kind, "delivered");
		t.mock.method(
			PluginSelection.prototype,
			"judge",
			async () => {
				throw new Error("unable to read");
			},
			{ times: 1 },
		);
		assert.notEqual(
			await inNextWorker(runtime).catch(() => undefined),
			true,
			"the first worker set never takes the switched-off plugin",
		);
	});

	for (const from of ["off", "on"] as const)
		for (const between of ["nothing", "its default put back and another plugin checked again"] as const)
			it(`a switch reversing an Apply that reached the workers in part (${from} by default; between them ${between}) delivers to the next worker set`, async (t) => {
				const { server, runtime, change } = await switchFixture(t, "worker.ts", GOOD, from);
				assert.equal(await inNextWorker(runtime), from === "on");
				await putPlugin(server.userRoot, "y", "acme.y", "server.ts", GOOD);
				await putPlugin(server.userRoot, "one", X, "worker.ts", GOOD, from === "on" ? "off" : "on");
				failWorkersOnce(t, (await runtime.runner(context))!);
				const applied = await runtime.apply(context);
				assert.equal(applied.record.steps.find(({ name }) => name === "workers")?.hosts[0]?.kind, "failed");
				assert.equal(await inNextWorker(runtime), from === "off", "the Apply shipped the new set to Chord");
				if (between !== "nothing") {
					// The installed discovery chooses X as at the start again; Y's rollout ships nothing of X.
					await putPlugin(server.userRoot, "one", X, "worker.ts", GOOD, from);
					const y = runtime.plugins.rows().byName(ids.plugin("acme.y"))!;
					assert.equal(
						(await runtime.plugins.recheck({ plugin: y.plugin, root: y.root }, context)).kind,
						"applied",
					);
					assert.equal(await inNextWorker(runtime), from === "off", "Y's rollout left X as the Apply shipped it");
				}
				const answer = await change(from === "on");
				assert.equal(answer.kind, "delivered", JSON.stringify(answer));
				assert.equal(
					await inNextWorker(runtime),
					from === "on",
					"the installed discovery's choice owed as switched, not the record of the hosts alone",
				);
			});

	it("a plugin whose server facet failed to build at the start, switched off, fails nowhere any more", async (t) => {
		const { runtime, change } = await switchFixture(t, "server.ts", BROKEN);
		assert.equal((await change(false)).kind, "delivered");
		const failures = (await runtime.plugins.failures({ advance: () => {}, end: () => {} }, context))!;
		failures.detach();
		assert.equal(
			failures.value.some(({ failed }) => failed.some(({ plugin }) => plugin === "one")),
			false,
			"the switched-off plugin's start failure gone",
		);
	});
});

/** A server facet of plugin `name` serving the command `command`. */
function pinging(name: string, command: string): string {
	return `import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";

export default defineFacet((host) => {
	contribute(host, plugin("${name}").id("ping"), (self) => {
		self.contribute(ServerCommands, { name: "${command}", run: async () => "pong" });
	});
});
`;
}

/** `acme.x`'s server facet serving the command `x-ping`. */
const PINGING = pinging("acme.x", "x-ping");

/** `acme.x` as `pi-roam plugin list` lists it on `server`. */
async function listed(server: TestServer): Promise<PluginListAnswer["plugins"][number] | undefined> {
	const command = (await server.host.registry(ServerCommands, context)).value.get("plugin-list");
	assert.ok(command !== undefined, "the plugin-list command");
	// The control plugin's answer to its own command.
	return ((await command.run(context, null)) as PluginListAnswer).plugins.find(({ name }) => name === X);
}

/** Whether `runtime`'s next worker set takes `acme.x` (folder `one`). */
async function inNextWorker(runtime: ServerRuntime): Promise<boolean> {
	return (await runtime.workerScripts(context)).some(({ plugin }) => plugin.name === "one");
}

/** Holds `cache`'s build of plugin `name`'s `facet` until `release`; `entered` once it began. */
function held(t: TestContext, cache: NonNullable<typeof FACET_CACHE>, name: string, facet: string) {
	const entered = Promise.withResolvers<void>();
	const released = Promise.withResolvers<void>();
	const build = cache.facet.bind(cache);
	t.mock.method(cache, "facet", async (...args: Parameters<typeof build>) => {
		if (args[0].name === name && args[1] === facet) {
			entered.resolve();
			await released.promise;
		}
		return build(...args);
	});
	return { entered: entered.promise, release: () => released.resolve() };
}

/** A facet that does not build. */
const BROKEN = "const = ;";

/** Makes `runner`'s next rollout fail on a worker (`w1`), once. */
function failWorkersOnce(
	t: TestContext,
	runner: { reload(context: Context): Promise<{ hosts: readonly RolloutHost[] }> },
) {
	t.mock.method(
		runner,
		"reload",
		async () => ({ hosts: [{ kind: "failed", host: "w1", error: new Error("lost worker") }] }),
		{ times: 1 },
	);
}

/** A facet that builds and does nothing. */
const GOOD = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

/** The plugin the switch fixtures turn on and off. */
const X = "acme.x";

/** Writes plugin `name` in folder `dir` of `root`: its manifest (on or off by default) and its facet file `file`. */
async function putPlugin(root: string, dir: string, name: string, file: string, body: string, initial = "on") {
	const path = join(root, dir);
	await mkdir(path, { recursive: true });
	await writeFile(
		join(path, "plugin.json"),
		JSON.stringify({ name, version: "1.0.0", title: name, description: name, default: initial }),
	);
	await writeFile(join(path, file), body);
}

/**
 * A server with the control and runner plugins and `acme.x` in the user root's folder `one` (its facet `file`, on or off
 * by default), started with it; its runtime and the switch of `acme.x`.
 */
async function switchFixture(t: TestContext, file: string, body: string, initial = "on") {
	let server = await testServer(
		{ plugins: [], leaveOut: onlyBuiltIns("control", "runner"), bases: "installed" },
		context,
	);
	t.after(() => server.close(context));
	await putPlugin(server.userRoot, "one", X, file, body, initial);
	server = await server.restart(context);
	const runtime = (await server.host.registry(ServerRuntime, context)).value;
	const change = (on: boolean) => runtime.plugins.change({ kind: "switch", request: { plugins: [X], on } }, context);
	return { server, runtime, change };
}

/** A source change of `POLLS` whose publication is `publish`. */
function source(publish: (context: Context) => Promise<SourcePublished>): PublishChange {
	return { kind: "source", sources: [POLLS], publish };
}

/** What `changes` owes now, by repository. */
function owed(changes: PluginChanges): OwedState["repositories"] {
	return changes.owed.value.repositories;
}

/** What the server's runtime says it owes now. */
async function owedOn(runtime: ServerRuntime): Promise<OwedState | undefined> {
	return (await runtime.plugins.owed(recording(), context))?.value;
}

/** A rollout the stand-in apply path started: its requester, what a targeted one took, and how the test settles it. */
type Rollout = {
	readonly context: Context;
	/** A targeted apply's scope and predicate; Apply's are `undefined`. */
	readonly scope: ApplyScope | undefined;
	readonly taken: ((name: string) => boolean) | undefined;
	resolve(result: AppliedRollout): void;
	reject(error: Error): void;
};

/** A queue over a stand-in apply path whose rollouts the test settles, taken in the order they start. */
function queue(listed: readonly PluginRow[] = []) {
	const own = withCancel(context).context;
	const rollouts: Rollout[] = [];
	let taken = 0;
	let wake: (() => void) | undefined;
	const start = (requester: Context, scope?: ApplyScope, which?: (name: string) => boolean) => {
		const settled = Promise.withResolvers<AppliedRollout>();
		rollouts.push({ context: requester, scope, taken: which, resolve: settled.resolve, reject: settled.reject });
		wake?.();
		return settled.promise;
	};
	const applies = {
		own,
		/** How many rollouts started. */
		get started() {
			return rollouts.length;
		},
		apply: (requester: Context) => start(requester),
		applyOnly: (scope: ApplyScope, which: (name: string) => boolean, requester: Context) =>
			start(requester, scope, which),
		/** The next rollout not taken yet, once it started. */
		async next(): Promise<Rollout> {
			while (taken === rollouts.length) {
				const woken = Promise.withResolvers<void>();
				wake = woken.resolve;
				await woken.promise;
			}
			return rollouts[taken++]!;
		},
	};
	const loaded = loadedWith(applies, listed);
	return { changes: new PluginChanges(own), applies, ...loaded, loaded };
}

/**
 * What the queue gets once the plugins loaded, over `applying`: the record of what each kind runs (the test sets it
 * after a rollout, as A's record would), `listed`'s rows with their switches by the selection's inputs now, the
 * selection's inputs, and the switches written.
 */
function loadedWith(applying: Loaded["applying"], listed: readonly PluginRow[] = []) {
	const applied: { value: AppliedIdentity } = { value: NOTHING_RUNS };
	const writes: PluginOnOff[][] = [];
	let inputs: SelectionInputs = { denied: new Map(), file: { off: new Map(), on: new Map() }, switches: new Map() };
	const selection = {
		get inputs() {
			return inputs;
		},
		switched: (switches: readonly PluginOnOff[]) => {
			const stored = new Map(inputs.switches);
			for (const { plugin, on } of switches) stored.set(plugin, on);
			inputs = { ...inputs, switches: stored };
		},
		filed: (file: FileSwitches) => {
			inputs = { ...inputs, file };
		},
	};
	const loaded: Loaded = {
		applying,
		applied,
		// The installed discovery as its rollout leaves it: each row's switch by the selection's inputs now (a stand-in
		// rollout installs them at once).
		rows: () => {
			const switches = selectionOf(chosenPlugins(listed), { ...inputs, required: requiredOfRows(listed) });
			return rowsOf(listed.map((row) => ({ ...row, switch: switches.get(row.manifest!.name) ?? row.switch })));
		},
		selection,
		write: async (switches) => {
			writes.push([...switches]);
		},
	};
	return { ...loaded, applied, writes };
}

/** `rows`' lookups as the base makes them, each name held by its one folder, nothing moved, no other name claimed. */
function rowsOf(rows: readonly PluginRow[]): PluginRows {
	const byName = new Map(rows.flatMap((row) => (row.manifest === null ? [] : [[row.manifest.name, row] as const])));
	const folder = (row: PluginRow) => ({
		plugin: row.plugin,
		root: row.root,
		dir: row.dir,
		name: row.manifest?.name ?? null,
	});
	return {
		all: rows,
		byName: (name) => byName.get(name),
		byPath: (plugin) => rows.find((row) => row.plugin === plugin),
		neededBy: () => [],
		requiresFrom: () => [],
		location: () => undefined,
		applied: () => NOTHING_RUNS,
		scopeOf: (name) => {
			const row = byName.get(name);
			// A name no folder claims: as the base answers it, refused with no folder.
			return row === undefined
				? { kind: "refused", why: "moved", plugins: [] }
				: { kind: "scope", winner: folder(row), claimants: [] };
		},
		folderScope: () => undefined,
	};
}

/**
 * An apply's result with `record`, and, when it built anything, its evidence: each facet built (a Chord name, its
 * kind, a script or a failure), the plugins removed, delivered as the record's hosts say.
 */
function result(
	record: ApplyRecord,
	facets?: readonly (readonly [string, string, "script" | "failed"])[],
	removed: readonly string[] = [],
): AppliedRollout {
	const rolled: AppliedChanges = {
		steps: record.steps.map(({ name, hosts }) => ({ name, hosts: hosts.map(rolloutHost) })),
		stopped: record.stopped === null ? undefined : { step: record.stopped.step, error: new Error("stopped") },
		restartNeeded: [],
	};
	const built: Built | undefined =
		facets === undefined
			? undefined
			: {
					// The payment reads a facet's plugin, kind and build outcome only; the delivery reads each built plugin's
					// facet kinds (a kind it declares none of is removed from that kind's hosts).
					facets: facets.map(([plugin, facet, kind]) => ({ kind, plugin, facet }) as unknown as BuiltFacet),
					plugins: Object.fromEntries(
						facets.map(([plugin]) => [
							plugin,
							{
								name: plugin,
								facets: Object.fromEntries(
									facets.filter(([of]) => of === plugin).map(([, facet]) => [facet, ""]),
								),
							} as unknown as Plugin,
						]),
					),
					removed,
				};
	return {
		...rolled,
		comparison: { kind: "compared" },
		record,
		evidence:
			built === undefined
				? undefined
				: {
						// Every step shipped the same build: nothing superseded during the rollout.
						delivery: deliveryOf(rolled, new Map(rolled.steps.map(({ name }) => [name, built])), KINDS),
						built,
						kinds: KINDS,
					},
	};
}

/** A host as Chord's rollout answered it, from the record's form. */
function rolloutHost(host: AppliedHost): RolloutHost {
	switch (host.kind) {
		case "reloaded":
			return {
				kind: "reloaded",
				host: host.host,
				report: {
					plugins: { added: [], changed: [], removed: [] },
					failed: host.failed.map(({ plugin, lines }) => ({ plugin, error: new Error(lines[0]) })),
					objects: [],
				},
			};
		case "stopped":
			return host;
		case "failed":
			return { kind: "failed", host: host.host, error: new Error(host.lines[0]) };
	}
}

/** A settled apply's record with `steps`, each named, with its hosts. */
function record(steps: readonly (readonly [string, AppliedHost[]])[]): ApplyRecord {
	return {
		seq: 1,
		appliedAt: ids.epochMs(1),
		steps: steps.map(([name, hosts]) => ({ name, hosts })),
		stopped: null,
		restartNeeded: [],
		comparison: { kind: "compared" },
	};
}
