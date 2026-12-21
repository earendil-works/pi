// A kind's models as rows (`model-rows.ts`): `modelRows` tells each change of a kind's models as the splices that
// make it, and after a failure the next value whole, also when its rows are the same (a failed member waits for a
// value: a value withheld for having no splices would keep it failed).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { FauxModelProvider } from "../../../test/faux-model-provider.ts";
import { drivenProvider, framesOf } from "./driven-provider.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

let s: ProvidersServer | undefined;

afterEach(async () => {
	await s?.close();
	s = undefined;
});

describe("modelRows", () => {
	it("tells the value after a failure whole, also with the same rows", { timeout: 30_000 }, async () => {
		const driven = drivenProvider("helper");
		s = await providersServer([], [driven.facet]);
		const ann = await s.person("Ann");
		const thing = await testModelProvider(s, { workspace: s.pi, by: ann }, context);
		await s.host.root(async (ctx) => {
			const ref = await ctx.get(FauxModelProvider.contract, { workspace: s!.pi, thing });
			const watch = await ref.models.watch(ctx);
			const frames = framesOf(watch);
			driven.fail();
			await frames.seen(1, "the failure");
			driven.heal();
			await frames.seen(2, "the value after the failure");
			await watch.stop();
			assert.deepEqual(frames.kinds, ["failed", "value"]);
		}, context);
	});
});
