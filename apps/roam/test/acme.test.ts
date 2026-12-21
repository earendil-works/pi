// Device policy end to end on a real server (target §4, "Device policy"; the restrictions' design, "the Acme trace"):
// an administrator's pi.json, in a device policy folder of the test's own, lets nobody make a model provider but the
// standalone Radius one and Radius's models, and lets MCP servers reach only Acme's address. The kinds view names each
// kind's refusal; an owner's make of an MCP server elsewhere is refused with the policy's reason; an older server at an
// address the policy doesn't allow is held back once the file says so, server code included, while one at Acme's
// address stays usable; relaxed, it is let in again.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, ThingKindsView, until, Workspace } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { builtInKindOf, builtInModelProviders, ModelProviderV5 } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, ThingBlocks, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";

/** Acme's MCP server, the one address its policy allows. */
const ACME = "https://mcp.acme.example/";

/** An address Acme's policy doesn't allow. */
const ELSEWHERE = "https://mcp.random.example/mcp";

/** The standalone Radius model provider's kind. */
const RADIUS_PROVIDER = builtInKindOf("radius")!.name;

/** Acme's device policy. */
const ACME_POLICY = {
	kinds: {
		[ModelProviderV5.name]: { make: "none" },
		[RADIUS_PROVIDER]: { make: "kind" },
		"pi.radius.models": { make: "kind" },
		[McpServerKind.name]: { allow: [{ url: ACME }] },
	},
};

let server: TestServer;
let admin: string;

/** Writes device policy's pi.json. */
const policy = (file: object) => writeFile(join(admin, "pi.json"), JSON.stringify(file), { mode: 0o600 });

before(async () => {
	admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-acme-")));
	server = await testServer({ admin: { folder: admin } }, context);
});

after(async () => {
	try {
		await server.close(context);
	} finally {
		await rm(admin, { recursive: true, force: true });
	}
});

describe("Acme's device policy", () => {
	it("holds back what it doesn't allow, server code included, names every refusal, and lets it in once relaxed", async () => {
		const things = await server.host.get(Things, {}, context);
		const pi = await things.pi({}, context);
		const by = { kind: "plugin", plugin: ids.plugin("test.acme") } as const;
		const make = async (name: string, url: string) =>
			(
				await makeThing(
					things,
					McpServerKind,
					{ workspace: pi, name, input: { transport: { kind: "http", url } }, by },
					context,
				)
			).thing;
		// Made before the file: an older server at an address the policy won't allow, and one at Acme's.
		const older = await make("Random", ELSEWHERE);
		const acme = await make("Acme docs", ACME);
		const judged = async (thing: typeof older) =>
			server.host.get(ThingBlocks, { thing, kind: McpServerKind.name }, context);
		const [olderBlocks, acmeBlocks] = [await judged(older), await judged(acme)];

		await policy(ACME_POLICY);
		await until(
			olderBlocks.judged,
			({ block }) => block?.reason === "notAllowed",
			within("the older server held back", context),
		);
		assert.equal(acmeBlocks.judged.value.block, null, "Acme's server stays usable");
		await assert.rejects(
			server.host.get(McpServerKind.contract, { workspace: pi, thing: older }, context),
			{ code: "forbidden" },
			"server code is refused the older server too",
		);

		const view = await server.host.get(ThingKindsView, {}, context);
		await until(
			view.policies,
			(refused) => refused[builtInModelProviders()[0]!.name]?.key === "policyNoMake",
			within("the kinds view names the providers' refusal", context),
		);
		for (const kind of builtInModelProviders()) {
			const expected = kind.name === RADIUS_PROVIDER ? undefined : "policyNoMake";
			assert.equal(view.policies.value[kind.name]?.key, expected, `${kind.name}'s refusal in the kinds view`);
		}
		view.release();

		const ann = await owner(server, context);
		const refusal = await server.host.root(
			async (ctx) => {
				const workspace = await ctx.get(Workspace, { workspace: pi });
				try {
					await workspace.makeThing!(
						{ kind: McpServerKind.name, name: "Evil", input: { transport: { kind: "http", url: ELSEWHERE } } },
						ctx,
					);
					return "made";
				} catch (error) {
					return (error as { readonly details?: { readonly message?: { readonly key?: string } } }).details
						?.message?.key;
				}
			},
			context,
			{ principal: ann },
		);
		assert.equal(refusal, "policyNotAllowed", "an owner's make elsewhere is refused with the policy's reason");

		await policy({});
		await until(olderBlocks.judged, ({ block }) => block === null, within("let in again once relaxed", context));
		olderBlocks.release();
		acmeBlocks.release();
	});
});
