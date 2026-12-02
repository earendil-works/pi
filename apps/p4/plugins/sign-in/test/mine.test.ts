// A person's own sign-ins (`mine.ts`, `MySignIns`): the caller's rows only, by the time they were made, without their
// subject or principal, each with its provider's title (none for a provider not there); the sign-in the caller is on; ending one of theirs ends it (and closes its links), an id that
// isn't theirs ends nothing; a worker and the server are refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError, MySignIns, type P4Principal, until } from "@earendil-works/p4/v1";
import { ThingsStore } from "../../things/contract.server.ts";
import { SignIns } from "../contract.server.ts";
import { signInWorld } from "./support.ts";

describe("a person's own sign-ins", () => {
	it("lists only the caller's, ends one of theirs and none of another's", async () => {
		const w = await signInWorld(context);
		try {
			const store = await w.host.get(ThingsStore, {}, context);
			const by = { kind: "plugin", plugin: "test" } as const;
			const ada = await store.createPerson({ name: "Ada", madeBy: by }, context);
			const bo = await store.createPerson({ name: "Bo", madeBy: by }, context);
			const signIns = await w.host.get(SignIns, {}, context);
			const issue = (person: string, name: string, label: string) =>
				signIns.issue(
					{ person: { id: person, name }, provider: "test", subject: person, label, kind: "browser" },
					context,
				);
			const laptop = await issue(ada, "Ada", "laptop");
			const phone = await issue(ada, "Ada", "phone");
			const bos = await issue(bo, "Bo", "desk");
			const principal: P4Principal = { kind: "person", id: ada, name: "Ada", signIn: laptop.id };
			await w.host.root(
				async (ctx) => {
					const mine = await ctx.get(MySignIns, {});
					const listed = await until(mine.list, ({ rows }) => rows.length === 2, ctx);
					assert.deepEqual(
						listed.rows.map(({ id, label }) => [id, label]),
						[
							[laptop.id, "laptop"],
							[phone.id, "phone"],
						],
					);
					assert.deepEqual(Object.keys(listed.rows[0]!).sort(), [
						"created",
						"id",
						"kind",
						"label",
						"lastUsed",
						"provider",
					]);
					assert.equal(mine.current.value, laptop.id);
					assert.equal(await mine.revoke({ id: bos.id }, ctx), false, "another person's sign-in");
					assert.equal(await mine.revoke({ id: phone.id }, ctx), true);
					assert.deepEqual(w.closed, [phone.id]);
					await until(mine.list, ({ rows }) => rows.length === 1, ctx);
				},
				context,
				{ principal },
			);
		} finally {
			await w.close(context);
		}
	});

	it("names each sign-in's provider as people read it, from the providers there; none for one not there", async () => {
		const w = await signInWorld(context);
		try {
			const store = await w.host.get(ThingsStore, {}, context);
			const ada = await store.createPerson({ name: "Ada", madeBy: { kind: "plugin", plugin: "test" } }, context);
			const signIns = await w.host.get(SignIns, {}, context);
			const issue = (provider: string) =>
				signIns.issue(
					{ person: { id: ada, name: "Ada" }, provider, subject: ada, label: "Chrome · Android", kind: "browser" },
					context,
				);
			const owner = await issue("owner");
			const gone = await issue("a-provider-since-removed");
			await w.host.root(
				async (ctx) => {
					const mine = await ctx.get(MySignIns, {});
					const listed = await until(mine.list, ({ rows }) => rows.length === 2, ctx);
					assert.deepEqual(
						listed.rows.map(({ id, via }) => [id, via]),
						[
							[owner.id, { namespace: "sign-in", key: "owner", params: [] }],
							[gone.id, undefined],
						],
					);
				},
				context,
				{ principal: { kind: "person", id: ada, name: "Ada", signIn: owner.id } },
			);
		} finally {
			await w.close(context);
		}
	});

	it("refuses a worker and the server", async () => {
		const w = await signInWorld(context);
		try {
			for (const principal of [{ kind: "worker", session: "s1" }, { kind: "server" }] as const) {
				await assert.rejects(
					w.host.root(async (ctx) => ctx.get(MySignIns, {}, { readyTimeout: 500 }), context, { principal }),
					(error: unknown) => isChordError(error) && error.code === "forbidden",
				);
			}
		} finally {
			await w.close(context);
		}
	});
});
