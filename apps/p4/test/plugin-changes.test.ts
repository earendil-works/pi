// The one ordering point for what runs (`src/plugin-changes.ts`): source changes and Apply one at a time, each to
// settlement; a caller aborted before its turn drops its change, one aborted later only stops waiting; turns start once
// the plugins loaded, and none once the server closed; a publication's repositories owed until a rollout delivers them
// (no step stopped; each of their facets it built a script that reached every host of its kind, also where no host of
// it runs; each of their plugins it removed gone everywhere), paid by any later rollout. Then on p4's real server: a
// published plugin rolled out and delivered; one that fails on the server owed until an Apply delivers it; one whose
// worker facet fails to build with no worker running owed.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { type Context, withCancel } from "@earendil-works/chord/context";
import type { AppliedChanges, Built, BuiltFacet, Plugin, RolloutHost } from "@earendil-works/chord/plugins";
import {
	type AppliedHost,
	type ApplyRecord,
	BACKGROUND_CONTEXT as context,
	type PluginSourceKey,
} from "@earendil-works/p4/v1";
import { type OwedState, type PluginChange, ServerRuntime, type SourcePublished } from "@earendil-works/p4/v1/server";
import { ids, testServer } from "@earendil-works/p4/v1/testing";
import type { AppliedFolder, AppliedIdentity } from "../src/applied-plugins.ts";
import type { AppliedRollout } from "../src/applying.ts";
import { deliveryOf } from "../src/delivery.ts";
import { PluginChanges } from "../src/plugin-changes.ts";
import { recording } from "./observer.ts";
import { onlyBuiltIns } from "./support.ts";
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

/** The facet kinds of p4's rollout steps. */
const KINDS = new Map([
	["server", ["server"]],
	["workers", ["worker"]],
	["web", ["web"]],
]);

/** No kind runs anything: the applied record before any baseline. */
const NOTHING_RUNS: AppliedIdentity = { kinds: {} };

/** A folder of the user root as the applied record keeps it. */
function folder(plugin: string): AppliedFolder {
	return { plugin: ids.pluginPath(plugin), root: "/plugins", dir: `/plugins/${plugin}`, name: null };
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
			changes.bind({ applying: { apply: () => assert.fail("no apply") }, applied: { value: NOTHING_RUNS } });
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
		changes.bind({ applying: { apply: failing }, applied: { value: NOTHING_RUNS } });
		const error = await changes.apply(context).then((applied) => {
			const host = applied.steps[0]!.hosts[0]!;
			assert.ok(host.kind === "failed");
			return new WeakRef(host.error as object);
		});
		assert.equal(await collected([error]), true, "the rollout's error collected");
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
		assert.equal(rollout.context, applies.own, "the rollout runs in the server's own context");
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
const FACET = 'import { defineFacet } from "@earendil-works/p4/v1";\n\nexport default defineFacet(() => {});\n';

describe("source changes on p4's server", () => {
	it("delivers a published plugin; one failing on the server stays owed until an Apply delivers it", async (t) => {
		const server = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		const publishing = (text: string) =>
			source(async () => {
				await writeFile(join(server.userRoot, `${POLLS.repository}.server.ts`), text);
				return PUBLISHED;
			});
		const delivered = await runtime.plugins.change(publishing(FACET), context);
		assert.equal(delivered.kind, "delivered", JSON.stringify(delivered));
		assert.deepEqual(delivered.kind === "delivered" ? delivered.sources : [], PUBLISHED.outcomes);
		const broken = await runtime.plugins.change(publishing('throw new Error("polls: broken");\n'), context);
		assert.equal(broken.kind, "owed", JSON.stringify(broken));
		assert.match(broken.kind === "owed" ? broken.why : "", /^npm-polls failed on server/);
		assert.deepEqual(await owedOn(runtime), { plugins: {}, repositories: [POLLS] });
		await writeFile(join(server.userRoot, `${POLLS.repository}.server.ts`), FACET);
		await server.apply(context);
		assert.deepEqual(await owedOn(runtime), { plugins: {}, repositories: [] });
	});

	it("a repository whose worker facet fails to build, no worker running, stays owed", async (t) => {
		const server = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		const answer = await runtime.plugins.change(
			source(async () => {
				await writeFile(join(server.userRoot, `${POLLS.repository}.worker.ts`), "export default {{{ syntax error");
				return PUBLISHED;
			}),
			context,
		);
		assert.equal(answer.kind, "owed", JSON.stringify(answer));
		assert.equal(answer.kind === "owed" ? answer.why : "", "npm-polls's worker facet failed to build");
		assert.deepEqual(await owedOn(runtime), { plugins: {}, repositories: [POLLS] });
	});
});

/** A source change of `POLLS` whose publication is `publish`. */
function source(publish: (context: Context) => Promise<SourcePublished>): PluginChange {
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

/** A rollout the stand-in apply path started: its requester, and how the test settles it. */
type Rollout = {
	readonly context: Context;
	resolve(result: AppliedRollout): void;
	reject(error: Error): void;
};

/** A queue over a stand-in apply path whose rollouts the test settles, taken in the order they start. */
function queue() {
	const own = withCancel(context).context;
	const rollouts: Rollout[] = [];
	let taken = 0;
	let wake: (() => void) | undefined;
	const applies = {
		own,
		/** How many rollouts started. */
		get started() {
			return rollouts.length;
		},
		apply(requester: Context): Promise<AppliedRollout> {
			const settled = Promise.withResolvers<AppliedRollout>();
			rollouts.push({ context: requester, resolve: settled.resolve, reject: settled.reject });
			wake?.();
			return settled.promise;
		},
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
	// What each kind runs after a rollout, as the test sets it: A's record of the applied folders.
	const applied: { value: AppliedIdentity } = { value: { kinds: {} } };
	return { changes: new PluginChanges(own), applies, applied, loaded: { applying: applies, applied } };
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
