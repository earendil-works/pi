// A model provider for other plugins' tests (`testModelProvider`, D331 Q5): a thing of the test kind
// `test-models.faux` (the plugin `TEST_MODEL_PROVIDER`, loaded into the test server with `plugins`), made as the
// server in a workspace by a person: its two faux models offered to the agents there (Use by default), each request
// answered with the script's next answer, no sign-in. Nothing of it is in `/v1/server`.

import { fileURLToPath } from "node:url";
import type { Context } from "@earendil-works/chord/context";
import { Things } from "../../../plugins/things/contract.server.ts";
import type { P4Principal } from "../../app.ts";
import type { TestServer } from "./testing.ts";

/** The test model provider plugin's directory, for `testServer({ plugins: [TEST_MODEL_PROVIDER] })`. */
export const TEST_MODEL_PROVIDER = fileURLToPath(new URL("../../../test/plugins/model-provider/", import.meta.url));

/**
 * Makes a test model provider named `name` ("Faux") in `workspace` by person `by`, its requests answered with `script`
 * in turn (the last one repeating; "ok" without one); its thing's id. Its models: `faux-1` and `faux-thinking`.
 */
export async function testModelProvider(
	server: Pick<TestServer, "host">,
	args: {
		readonly workspace: string;
		readonly by: Extract<P4Principal, { kind: "person" }>;
		readonly script?: readonly string[];
		readonly name?: string;
	},
	context: Context,
): Promise<string> {
	const { workspace, by, script, name = "Faux" } = args;
	return server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const { thing } = await things.make(
			{
				kind: "test-models.faux",
				workspace,
				name,
				input: script === undefined ? {} : { script: [...script] },
				by: { kind: "person", person: by.id },
			},
			ctx,
		);
		return thing;
	}, context);
}
