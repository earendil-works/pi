// The plugin's contracts as its releases had them: a plugin with its own copy of an older `SignIns` is served by
// today's server, every member of it. The older contract is a release's own files, in `releases/` (`git show
// v1.12.0:apps/roam/plugins/sign-in/contract.server.ts`), never edited. Needs no page: the server's host alone.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, listOf, plugin, Server, until } from "@earendil-works/pi-roam/v1";
import { owner, within } from "@earendil-works/pi-roam/v1/testing";
import { SignIns } from "../contract.server.ts";
import { SignIns as SignInsThen } from "./releases/1.12.0/contract.server.ts";
import { PersonSignIns } from "./releases/1.12.0/contract.ts";
import { type SignInWorld, signInWorld } from "./support.ts";

let w: SignInWorld | undefined;

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

it("serves a plugin built against 1.12.0, whose SignIns has neither named nor providerOf", async () => {
	w = await signInWorld(context);
	const { person, name } = await owner(w, context);
	const identity = { provider: "app", subject: "one" };
	await w.host.root(async (ctx) => {
		const then = await ctx.get(SignInsThen, {});
		const now = await ctx.get(SignIns, {});
		const { signIn, token } = await then.issue({ person, name, ...identity, label: "An app", kind: "device" }, ctx);
		assert.deepEqual(await then.verify(token, ctx), { kind: "person", person, name, signIn });
		assert.equal(await now.providerOf(signIn, ctx), "app", "one server's sign-ins, whichever version asks");
		const { items } = await then.rows.ofIdentity.page(identity, 9, ctx);
		assert.deepEqual(
			items.map((row) => [row.signIn, row.label]),
			[[signIn, "An app"]],
		);
		assert.match((await then.urlToken({ signIn, path: "/x/file" }, ctx)).url, /^\/x\/file\?/);
		assert.equal(await then.revoke({ person, signIn }, ctx), true);
		assert.equal(await now.verify(token, ctx), null);
		await then.issue({ person, name, ...identity, label: "Again", kind: "device" }, ctx);
		await then.revokeOf({ persons: [person] }, ctx);
		assert.deepEqual((await now.rows.ofIdentity.page(identity, 9, ctx)).items, []);
	}, context);
});

it("serves its live count of people's sign-ins, as an object of that plugin reads it", async () => {
	const then = plugin("test.then");
	const Counts = then.remote("counts", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { people: listOf(PersonSignIns) },
		methods: {},
	});
	w = await signInWorld(context, [
		{
			name: then.name,
			facet: defineFacet((host) =>
				host.serve(Counts, (_params, _principal, self) => ({
					people: self.list("people", self.get(SignInsThen, {}).people).value,
				})),
			),
		},
	]);
	const { person, name } = await owner(w, context);
	await w.host.root(async (ctx) => {
		const { people } = await ctx.get(Counts, {});
		const signIns = await ctx.get(SignIns, {});
		const made = { person, name, provider: "app", subject: "one", label: "An app", kind: "device" } as const;
		for (const count of [1, 2]) {
			await signIns.issue(made, ctx);
			const { rows } = await until(
				people,
				({ rows }) => rows.length > 0 && rows[0]!.count >= count,
				within("the count", ctx),
			);
			assert.deepEqual(
				rows.map((row) => [row.person, row.count]),
				[[person, count]],
			);
		}
	}, context);
});
