// One model provider's models on the server (`model-provider-models.ts`): its rows follow the thing's own `models`
// list; after a failure the next value is told whole, also with the same rows; a list that fails before its first
// value leaves nothing running once its last holder goes, and its waits don't grow while readers come and go (at most
// one per object); a thing removed before its rows attach lists none without a failure.

import assert from "node:assert/strict";
import { afterEach, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/p4/v1";
import { testModelProvider } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { BUILT_IN_MODEL_PROVIDERS, SessionModels } from "../contract.ts";
import { ModelProviderModels } from "../own.ts";
import { type DrivenMode, drivenProvider, framesOf } from "./driven-provider.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.anthropic")!;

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
	it("tell the value after a failure whole, also with the same rows", async (t) => {
		const { server, driven, thing } = await drivenIn(t, "rows");
		await server.host.root(async (ctx) => {
			const ref = await ctx.get(ModelProviderModels, { provider: thing });
			const watch = await ref.models.watch(ctx);
			const frames = framesOf(watch);
			driven.fail();
			await frames.seen(1);
			driven.heal();
			await frames.seen(2);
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
			assert.deepEqual(counts, [counts[0], counts[0], counts[0], counts[0]]);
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
});
