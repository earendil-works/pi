// One model provider's models on the server (`model-provider-models.ts`): its rows follow the thing's own `models`
// list; after a failure the next value is told whole, also with the same rows; a list that fails before its first value
// leaves nothing running once its last holder goes, and its waits don't grow while readers come and go (at most one per
// object); a thing removed before its rows attach lists none without a failure; a thing whose place is archived lists
// none (also read first during the archive) and its models again once restored; a keyed thing remade under its id lists
// its models again; its place's hold is let go when its last holder goes before the place answered.

import assert from "node:assert/strict";
import { afterEach, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Reference,
	ThingPlace,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { FauxModelProvider, fauxServer } from "../../../test/faux-model-provider.ts";
import { eventually } from "../../../test/until.ts";
import { builtInModelProviders, SessionModels } from "../contract.ts";
import { ModelProviderModels } from "../own.ts";
import { type DrivenMode, drivenProvider, framesOf } from "./driven-provider.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;

let s: ProvidersServer | undefined;

afterEach(async () => {
	await s?.close();
	s = undefined;
});

/** Lets the event loop turn once (what was ready to run has run). */
const turn = () => new Promise(setImmediate);

/** A driven provider (`mode`) made in a session `s1`, on a fresh server whose roots `t` counts while they run. */
async function drivenIn(t: TestContext, mode: DrivenMode) {
	const driven = drivenProvider(mode);
	const server = await providersServer([], [driven.facet]);
	s = server;
	const ann = await server.person("Ann");
	const workspace = await server.workspace("s1");
	const thing = await testModelProvider(server, { workspace, by: ann }, context);
	const root = server.host.root.bind(server.host);
	let running = 0;
	t.mock.method(server.host, "root", async (...args: Parameters<typeof root>) => {
		running++;
		try {
			return await root(...args);
		} finally {
			running--;
		}
	});
	return { server, driven, workspace, thing, running: () => running };
}

describe("ModelProviderModels' rows", () => {
	it("tell the value after a failure whole, also with the same rows", { timeout: 30_000 }, async (t) => {
		const { server, driven, thing } = await drivenIn(t, "rows");
		await server.host.root(async (ctx) => {
			const ref = await ctx.get(ModelProviderModels, { provider: thing });
			const watch = await ref.models.watch(ctx);
			const frames = framesOf(watch);
			driven.fail();
			await frames.seen(1, "the failure");
			driven.heal();
			await frames.seen(2, "the provider's value after the failure");
			await watch.stop();
			assert.deepEqual(frames.kinds, ["failed", "value"]);
		}, context);
	});

	it("of a list that fails before its first value leave nothing running once its last holder goes", async (t) => {
		const { server, driven, workspace, running } = await drivenIn(t, "first-fails");
		await server.host.root(async (ctx) => {
			await ctx.get(SessionModels, { workspace, agents: "own" });
			await driven.entered;
		}, context);
		// Its waits end with the object (their context is its attempt's): no root holds the thing any more.
		await eventually(running, (roots) => roots === 0);
		assert.equal(driven.attaches(), 1, "the source attached again after its last holder went");
	});

	it("of a list that fails before its first value keep at most one wait while readers come and go", async (t) => {
		const { server, driven, thing, running } = await drivenIn(t, "first-fails");
		await server.host.root(async (ctx) => {
			const ref = await ctx.get(ModelProviderModels, { provider: thing });
			const counts: number[] = [];
			for (let i = 0; i < 4; i++) {
				const reader = withCancel(context);
				const watch = ref.models.watch(reader.context).catch(() => undefined);
				await driven.entered;
				await turn();
				reader.cancel();
				await watch;
				await turn();
				counts.push(running());
			}
			// One wait for the first models, held from the first reader until the next attach, the first value or the
			// object's end (Chord tells nothing when it lets go of a pending attachment): it doesn't grow.
			assert.deepEqual(counts, [counts[0], counts[0], counts[0], counts[0]], "the waits don't grow");
		}, context);
	});

	it("of a thing removed before they attach list none, without a failure", async () => {
		s = await providersServer();
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Anthropic);
		await s.host.root(async (ctx) => {
			const ref = await ctx.get(ModelProviderModels, { provider: thing });
			await s!.things.remove({ workspace: s!.pi, thing }, context);
			const watch = await ref.models.watch(ctx);
			assert.deepEqual(watch.value.rows, []);
			await watch.stop();
			// A failure is reported on a microtask of its batch: let those run.
			await turn();
			assert.deepEqual(
				s!.w.errors.filter(({ kind }) => kind === "follow_failed"),
				[],
			);
		}, context);
	});

	it("of a thing whose place is archived list none, also read first then, and its models again once restored", async () => {
		s = await providersServer();
		const ann = await s.person("Ann");
		const place = await s.workspace("child");
		const thing = await s.make(ann, place, Anthropic);
		const archived = (on: boolean) =>
			s!.things.setArchived({ parent: s!.pi, workspace: place, archived: on }, context);
		await s.host.root(async (ctx) => {
			const ref = await ctx.get(ModelProviderModels, { provider: thing });
			const watch = await ref.models.watch(ctx);
			const all = (await until(ref.models, ({ rows }) => rows.length > 0, within("the rows", ctx))).rows.length;
			await archived(true);
			await until(ref.models, ({ rows }) => rows.length === 0, within("the rows gone with the place archived", ctx));
			await archived(false);
			await until(ref.models, ({ rows }) => rows.length === all, within("the rows back with the place", ctx));
			await watch.stop();
		}, context);
		// A list first read while the place is archived lists none, then the models once it is restored.
		await archived(true);
		await s.host.root(async (ctx) => {
			const ref = await ctx.get(ModelProviderModels, { provider: thing });
			const watch = await ref.models.watch(ctx);
			assert.deepEqual(watch.value.rows, []);
			await archived(false);
			await until(ref.models, ({ rows }) => rows.length > 0, within("the rows once restored", ctx));
			await watch.stop();
		}, context);
	});

	it("of a keyed thing remade under its id list its models again", { timeout: 30_000 }, async () => {
		s = await providersServer([], [{ name: "pi.test-model-provider", facet: fauxServer }]);
		await s.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			// Made by a plugin under a key (as Radius's models are): made again, it has the same id.
			const make = () =>
				makeThing(
					things,
					FauxModelProvider,
					{
						workspace: s!.pi,
						name: "Faux",
						input: {},
						by: { kind: "plugin", plugin: ids.plugin("test.maker") },
						key: "models",
					},
					ctx,
				);
			const { thing } = await make();
			const ref = await ctx.get(ModelProviderModels, { provider: thing });
			await things.remove({ thing }, ctx);
			const watch = await ref.models.watch(ctx);
			assert.deepEqual(watch.value.rows, []);
			assert.equal((await make()).thing, thing);
			await until(ref.models, ({ rows }) => rows.length === 2, within("models restored under the same key", ctx));
			await watch.stop();
		}, context);
	});

	it("let go of the thing's place when their last holder goes before it answered", { timeout: 30_000 }, async (t) => {
		s = await providersServer();
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Anthropic);
		// The real hold, only told to the test when it is the place's.
		const hold = s.host.hold.bind(s.host);
		const placed = Promise.withResolvers<Reference<typeof ThingPlace>>();
		t.mock.method(s.host, "hold", ((...args: Parameters<typeof hold>) => {
			const ref = hold(...args);
			if (args[0].name === ThingPlace.name) placed.resolve(ref as unknown as Reference<typeof ThingPlace>);
			return ref;
		}) as typeof hold);
		const models = hold(ModelProviderModels, { provider: thing }, context);
		const place = await placed.promise;
		// The object's open is given up while it waits for the place's first answer.
		models.release();
		// Its state's watch ends with it: read the state until it says so (a case that times out names the wait).
		within("the place let go", context);
		await eventually(
			() => place.state.value.kind,
			(kind) => kind === "ended",
		);
		assert.deepEqual(s.host.references(ThingPlace).value, []);
	});
});
