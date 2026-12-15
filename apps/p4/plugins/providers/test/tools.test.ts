// The models tool (`tools.ts`): `pi__providers__model_provider__models` answers `SessionModels.list` for the session's
// worker, as structured output (the rows) and as text, filtered by its query; replay-safe; refused while the session's
// models aren't held.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/p4/v1";
import { within } from "@earendil-works/p4/v1/testing";
import { withChordHost } from "@earendil-works/p4/v1/worker";
import type { SessionObjects } from "@earendil-works/p4/v1/worker/harness";
import { BUILT_IN_MODEL_PROVIDERS } from "../contract.ts";
import { ModelsInUse } from "../models-in-use.ts";
import { modelsTool } from "../tools.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === "pi.providers.anthropic")!;

let s: ProvidersServer;

beforeEach(async () => {
	s = await providersServer();
});

afterEach(() => s.close());

/** Runs the models tool with `args` (the tool's own `execute`, as Durable calls it). */
const run = (tool: ReturnType<typeof modelsTool>, args: { query?: string }) =>
	tool.execute(args, undefined as never, context) as Promise<{ structuredOutput?: unknown; output: unknown[] }>;

describe("the models tool", () => {
	it("answers the session's model providers' rows, filtered by its query, replay-safe", async () => {
		const ann = await s.person("Ann");
		const session = await s.workspace("s1");
		const thing = await s.make(ann, session, Anthropic);
		const inUse = new ModelsInUse(
			() => null,
			() => undefined,
			// No warming: no request remembered, every one dispatched.
			{ sent: () => {}, dispatchable: () => true },
		);
		const tool = modelsTool(inUse);
		assert.equal(tool.name, "pi__providers__model_provider__models");
		assert.equal(tool.replay, "safe");
		await assert.rejects(run(tool, {}), /still loading/);
		// Only `here.info`'s workspace is read (the session's); `hold` holds on the test host, as the server.
		const objects = { here: { info: { value: { workspace: session } } } } as unknown as SessionObjects;
		const { context: give, cancel } = withCancel(context);
		inUse.attach(objects, withChordHost(s.host, give));
		try {
			await inUse.ready([], within("the session's models", context));
			const all = (await run(tool, {})).structuredOutput as { provider: string; models: { model: string }[] }[];
			assert.deepEqual(
				all.map(({ provider }) => provider),
				[thing],
			);
			const some = (await run(tool, { query: "haiku" })).structuredOutput as { models: { name: string }[] }[];
			assert.ok(some[0]!.models.length > 0 && some[0]!.models.length < all[0]!.models.length);
			assert.ok(some[0]!.models.every(({ name }) => /haiku/i.test(name)));
		} finally {
			cancel();
		}
	});
});
