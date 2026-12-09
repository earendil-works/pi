// A non-model consumer signs in and adopts credentials through Auth without Providers installed.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type FlowName, until } from "@earendil-works/p4/v1";
import { CredentialFlows, CredentialSignIns } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { refused } from "../../things/test/kind-server.ts";
import { type World, world } from "../../things/test/world.ts";
import { CredentialSignIn } from "../contract.ts";
import auth from "../server.ts";

const FLOW = "test.calendar" as FlowName;
const OTHER = "test.mail" as FlowName;
const ann = { kind: "person", person: ids.person("ann"), name: "Ann" } as const;
const bob = ids.person("bob");
const consumer = defineFacet((_host, self) =>
	self.contribute(CredentialFlows, [
		{
			flow: FLOW,
			methods: [{ method: "token", label: { namespace: "test", key: "token", params: [] } }],
			run: async (interaction) => {
				const account = await interaction.prompt({ type: "text", message: "Account" });
				const grant = await interaction.prompt({ type: "secret", message: "Grant" });
				return { account, grant };
			},
		},
	]),
);

let w: World | undefined;

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

describe("external sign-ins", () => {
	it("hands a consumer its own credential once, for the person and flow that signed in", async () => {
		w = await world(context, [
			{ name: "pi.auth", facet: auth },
			{ name: "test-calendar", facet: consumer },
		]);
		const attempt = await w.host.root(
			async (ctx) => {
				const sign = await ctx.get(CredentialSignIn, {});
				assert.deepEqual(
					sign.flows.value.map(({ flow }) => flow),
					[FLOW],
				);
				const attempt = await sign.start({ flow: FLOW, method: "token" }, ctx);
				for (const [type, value] of [
					["text", "calendar-account"],
					["secret", "synthetic-calendar-grant"],
				] as const) {
					const asked = await until(
						sign.attempt,
						(state) => state?.status === "working" && state.prompt?.type === type,
						within(type, ctx),
					);
					assert.ok(asked?.status === "working" && asked.prompt !== null);
					await sign.answer({ prompt: asked.prompt.prompt, value }, ctx);
				}
				const done = await until(
					sign.attempt,
					(state) => state?.status === "done",
					within("finished sign-in", ctx),
				);
				assert.ok(!JSON.stringify(done).includes("synthetic-calendar-grant"));
				return attempt;
			},
			context,
			{ principal: ann },
		);
		const own = await w.host.get(CredentialSignIns, { person: ann.person }, context);
		const foreign = await w.host.get(CredentialSignIns, { person: bob }, context);
		await refused(foreign.adopt({ attempt, flow: FLOW }, context), "invalid", "noAttempt");
		assert.deepEqual(await own.adopt({ attempt, flow: FLOW }, context), {
			account: "calendar-account",
			grant: "synthetic-calendar-grant",
		});
		await refused(own.adopt({ attempt, flow: FLOW }, context), "invalid", "noAttempt");
		const held = await own.hold({ flow: FLOW, credential: { grant: "synthetic-held-grant" } }, context);
		await refused(own.adopt({ attempt: held, flow: OTHER }, context), "invalid", "otherFlow");
		await refused(own.adopt({ attempt: held, flow: FLOW }, context), "invalid", "noAttempt");
	});

	it("drops unadopted credentials on Auth reload", async () => {
		w = await world(context, [{ name: "pi.auth", facet: auth }]);
		const own = await w.host.get(CredentialSignIns, { person: ann.person }, context);
		const attempt = await own.hold({ flow: FLOW, credential: { grant: "synthetic-reload-grant" } }, context);
		await w.reload("pi.auth", context);
		const after = await w.host.get(CredentialSignIns, { person: ann.person }, context);
		await refused(after.adopt({ attempt, flow: FLOW }, context), "invalid", "noAttempt");
	});
});
