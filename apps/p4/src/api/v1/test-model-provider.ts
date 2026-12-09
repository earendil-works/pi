// A model provider for other plugins' tests (`testModelProvider`): a thing of the test kind
// `pi.test-model-provider.faux` (the plugin `TEST_MODEL_PROVIDER`, `faux-model-provider/` beside this module, shipped
// as source with the API like the built-in plugins; loaded into the test server with `plugins`), made as the server in
// a workspace by a person: its two faux models offered to the agents there (Use by default), each request answered with
// the script's next answer, no sign-in. Nothing of it is in `/v1/server`.

import { join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { ProviderId } from "../../../plugins/providers/contract.ts";
import { Things } from "../../../plugins/things/contract.server.ts";
import { makeThing } from "../../../plugins/things/things-object.ts";
import type { P4Principal } from "../../app.ts";
import { ROOT } from "../../install.ts";
import { FauxModelProvider } from "./faux-model-provider/contract.ts";
import type { WorkspaceId } from "./ids.ts";
import type { TestServer } from "./testing.ts";

/** The test model provider plugin's directory, for `testServer({ plugins: [TEST_MODEL_PROVIDER] })`. */
export const TEST_MODEL_PROVIDER = join(ROOT, "src", "api", "v1", "faux-model-provider");

/**
 * Makes a test model provider named `name` ("Faux") in `workspace` by person `by`, its requests answered with `script`
 * in turn (the last one repeating; "ok" without one); its thing's id. Its models: `faux-1` and `faux-thinking`.
 */
export async function testModelProvider(
	server: Pick<TestServer, "host">,
	args: {
		readonly workspace: WorkspaceId;
		readonly by: Extract<P4Principal, { kind: "person" }>;
		readonly script?: readonly string[];
		readonly name?: string;
	},
	context: Context,
): Promise<ProviderId> {
	const { workspace, by, script, name = "Faux" } = args;
	return server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const { thing } = await makeThing(
			things,
			FauxModelProvider,
			{
				workspace,
				name,
				input: script === undefined ? {} : { script: [...script] },
				by: { kind: "person", person: by.person },
			},
			ctx,
		);
		return thing;
	}, context);
}
