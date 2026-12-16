// The one ordering point for what runs (`src/plugin-changes.ts`): source changes and Apply one at a time, each to
// settlement; a caller aborted before its turn drops its change, one aborted later only stops waiting; turns start once
// the plugins loaded; a publication's repositories owed until a rollout delivers them (no step stopped, no host failed,
// none of their plugins failed), paid by any later rollout. Then on p4's real server: a published plugin rolled out and
// delivered, one that fails on the server owed until an Apply delivers it.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { type Context, withCancel } from "@earendil-works/chord/context";
import { type ApplyRecord, BACKGROUND_CONTEXT as context, type PluginSourceKey } from "@earendil-works/p4/v1";
import {
	type ApplyResult,
	type OwedState,
	type PluginChange,
	ServerRuntime,
	type SourcePublished,
} from "@earendil-works/p4/v1/server";
import { ids, testServer } from "@earendil-works/p4/v1/testing";
import { PluginChanges } from "../src/plugin-changes.ts";
import { recording } from "./observer.ts";
import { onlyBuiltIns } from "./support.ts";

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

/** A record whose every host reloaded with nothing failing. */
const CLEAN = record([{ kind: "reloaded", host: "server", failed: [] }]);

describe("the order of changes", () => {
	it("runs no turn before the plugins loaded, then one change at a time, each to its rollout's end", async () => {
		const { changes, applies } = queue();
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
		changes.bind(applies);
		const rollout = await applies.next();
		assert.deepEqual(log, ["publish 1"], "the second waits for the first's rollout");
		rollout.resolve(result(CLEAN));
		assert.equal((await first).kind, "delivered");
		(await applies.next()).resolve(result(CLEAN));
		assert.equal((await second).kind, "delivered");
		assert.deepEqual(log, ["publish 1", "publish 2"]);
	});

	it("drops a change whose caller aborted before its turn: nothing published, nothing rolled out", async () => {
		const { changes, applies } = queue();
		changes.bind(applies);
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
		next.resolve(result(CLEAN));
		await apply;
	});

	it("runs a change to its end once its turn came, its caller aborted meanwhile: the rollout runs, the debt is paid", async () => {
		const { changes, applies } = queue();
		changes.bind(applies);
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
		rollout.resolve(result(CLEAN));
		// The next turn starts once the change settled: by then its own rollout paid what it owed.
		const apply = changes.apply(context);
		const next = await applies.next();
		assert.deepEqual(owed(changes), []);
		next.resolve(result(CLEAN));
		await apply;
	});

	it("Apply takes its turn behind a change, and the next change waits for Apply's rollout", async () => {
		const { changes, applies } = queue();
		changes.bind(applies);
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
		applying.resolve(result(CLEAN));
		await apply;
		await after;
		assert.equal(published, true);
	});
});

describe("what a source change owes", () => {
	it("a publication that throws: the change rejects, nothing owed, nothing rolled out", async () => {
		const { changes, applies } = queue();
		changes.bind(applies);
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
		const { changes, applies } = queue();
		changes.bind(applies);
		const outcomes = [{ source: POLLS.source, outcome: { kind: "refused", why: "pinned by pi.json" } }] as const;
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

	for (const [title, failed, why] of [
		["a host failed", record([{ kind: "failed", host: "session:s1", lines: ["exited"] }]), "session:s1 failed"],
		[
			"one of its plugins failed on a host",
			record([
				{ kind: "reloaded", host: "server", failed: [{ plugin: ids.pluginPath("npm-polls/votes"), lines: ["x"] }] },
			]),
			"npm-polls/votes failed on server",
		],
		[
			"the rollout stopped",
			{ ...CLEAN, stopped: { step: "workers", lines: ["x"] } },
			"the rollout stopped at its workers step",
		],
	] satisfies [string, ApplyRecord, string][]) {
		it(`${title}: owed with the record and why, until a later rollout delivers it`, async () => {
			const { changes, applies } = queue();
			changes.bind(applies);
			const answer = changes.change(
				source(async () => PUBLISHED),
				context,
			);
			(await applies.next()).resolve(result(failed));
			assert.deepEqual(
				await answer,
				{ kind: "owed", switched: [], sources: PUBLISHED.outcomes, record: failed, why },
				"owed until a rollout delivers it",
			);
			assert.deepEqual(owed(changes), [POLLS]);
			// A later change with nothing of its own rolls out what is still owed, and pays it.
			const retry = changes.change(
				source(async () => ({ published: [], outcomes: [] })),
				context,
			);
			(await applies.next()).resolve(result(CLEAN));
			assert.deepEqual(await retry, { kind: "delivered", switched: [], sources: [], record: CLEAN });
			assert.deepEqual(owed(changes), []);
		});
	}

	it("another plugin failing doesn't keep a repository owed", async () => {
		const { changes, applies } = queue();
		changes.bind(applies);
		const other = record([
			{ kind: "reloaded", host: "server", failed: [{ plugin: ids.pluginPath("npm-pollster"), lines: ["x"] }] },
		]);
		const answer = changes.change(
			source(async () => PUBLISHED),
			context,
		);
		(await applies.next()).resolve(result(other));
		assert.equal((await answer).kind, "delivered");
		assert.deepEqual(owed(changes), []);
	});

	it("a rollout that rejects (a build that threw): owed with no record and its words", async () => {
		const { changes, applies } = queue();
		changes.bind(applies);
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
		const { changes, applies } = queue();
		changes.bind(applies);
		const answer = changes.change(
			source(async () => PUBLISHED),
			context,
		);
		(await applies.next()).reject(new Error("discovery refused"));
		await answer;
		const apply = changes.apply(context);
		(await applies.next()).resolve(result(CLEAN));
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
	resolve(result: ApplyResult): void;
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
		start(requester: Context): Promise<ApplyResult> {
			const settled = Promise.withResolvers<ApplyResult>();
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
	return { changes: new PluginChanges(own), applies };
}

/** An apply's result with `record`. */
function result(record: ApplyRecord): ApplyResult {
	return { steps: [], stopped: undefined, restartNeeded: [], comparison: { kind: "compared" }, record };
}

/** A settled apply's record with one step of `hosts`. */
function record(hosts: ApplyRecord["steps"][number]["hosts"]): ApplyRecord {
	return {
		seq: 1,
		appliedAt: ids.epochMs(1),
		steps: [{ name: "server", hosts }],
		stopped: null,
		restartNeeded: [],
		comparison: { kind: "compared" },
	};
}
