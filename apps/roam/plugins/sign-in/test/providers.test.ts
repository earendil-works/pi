// The providers (`providers.ts`): a provider's routes answer under `/_pi-roam/sign-in/<name>/` (and under the old
// prefix, `/_p4/sign-in/<name>/`, the only base routes still served there), public; a name
// no provider contributes gets 404, also once its plugin is gone, whose sign-ins still revoke; a second provider of one
// name is reported and the first by plugin name kept.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
} from "@earendil-works/pi-roam/v1";
import { SignInFlow, SignInProviders } from "../contract.server.ts";
import { request, type SignInWorld, signInWorld } from "./support.ts";

let w: SignInWorld | undefined;

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

/** A provider plugin `plugin` named `name`: its page answers who it is, its post completes a sign-in. */
const provider = (plugin: string, name = "idp"): PluginFacet<PiRoamPrincipal> => ({
	name: plugin,
	facet: defineFacet((_host, self) =>
		self.contribute(SignInProviders, {
			name,
			title: { namespace: "test", key: "idp", params: [] },
			routes: {
				"GET /": async () => ({ kind: "json", value: plugin }),
				"POST /token": async (_request, ctx) => {
					const done = await (await ctx.get(SignInFlow, {})).complete(
						{ provider: name, subject: "ada", name: "Ada", makes: "person", label: "x", kind: "browser" },
						ctx,
					);
					return { kind: "json", value: done.kind === "signed-in" ? done.issued.token : null };
				},
			},
		}),
	),
});

describe("a provider's routes", () => {
	it("answer under its prefix, public; an unknown name and a removed provider's get 404, its sign-ins still revoke", async () => {
		w = await signInWorld(context, [provider("test-idp")]);
		const page = await w.fetch(request("/_pi-roam/sign-in/idp/"));
		assert.deepEqual([page.status, await page.json()], [200, "test-idp"]);
		const token = (await (
			await w.fetch(request("/_pi-roam/sign-in/idp/token", { method: "POST" }))
		).json()) as string;
		assert.equal((await w.fetch(request("/_pi-roam/signed-in", { token }))).status, 200);
		assert.equal((await w.fetch(request("/_pi-roam/sign-in/nobody/"))).status, 404);
		await w.reload(
			"test-idp",
			context,
			defineFacet(() => {}),
		);
		assert.equal((await w.fetch(request("/_pi-roam/sign-in/idp/"))).status, 404);
		assert.equal((await w.fetch(request("/_pi-roam/signed-in", { token }))).status, 200, "its sign-in stays");
		await (await w.host.get(SignInFlow, {}, context)).revokeIdentity({ provider: "idp", subject: "ada" }, context);
		assert.equal((await w.fetch(request("/_pi-roam/signed-in", { token }))).status, 401);
	});

	// Served while Radius's shell opens `/_p4/sign-in/radius/` and desktop apps released before the rename reach a
	// Radius Pi there (`docs/install.md`, "Open"); no other base route is served under `/_p4/`.
	it("answer under the old prefix /_p4/sign-in/ too, the only base routes there", async () => {
		w = await signInWorld(context, [provider("test-idp")]);
		const page = await w.fetch(request("/_p4/sign-in/idp/"));
		assert.deepEqual([page.status, await page.json()], [200, "test-idp"]);
		const token = (await (await w.fetch(request("/_p4/sign-in/idp/token", { method: "POST" }))).json()) as string;
		assert.equal((await w.fetch(request("/_pi-roam/signed-in", { token }))).status, 200);
		assert.equal((await w.fetch(request("/_p4/sign-in/nobody/"))).status, 404);
		assert.equal((await w.fetch(request("/_p4/signed-in", { token }))).status, 404);
		assert.equal((await w.fetch(request("/_p4/sign-out", { method: "POST", token }))).status, 404);
		assert.equal((await w.fetch(request("/_p4/invite/"))).status, 404);
	});

	it("of a second provider of one name are not served: reported, the first by plugin name kept", async () => {
		w = await signInWorld(context, [provider("test-b"), provider("test-a")]);
		const page = await w.fetch(request("/_pi-roam/sign-in/idp/"));
		assert.equal(await page.json(), "test-a");
		assert.ok(JSON.stringify(w.errors).includes('\\"idp\\" is contributed twice'), JSON.stringify(w.errors));
	});
});
