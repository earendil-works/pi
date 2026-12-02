// A person's own sign-ins (`mine.ts`, `MySignIns`): the caller's rows only, without their subject or principal, each
// with its provider's title (none for a provider not there), the latest used first (made in another order), 50 a page,
// the caller's own among them wherever it falls; the same for two of the person's devices (nothing in it is one
// device's); ending one of theirs ends it (and closes its links), an id that isn't theirs ends nothing; a worker and
// the server are refused.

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
					// Made in one millisecond or two: compared as a set (the order has its own case below).
					assert.deepEqual(
						listed.rows.map(({ id, label }) => [id, label]).sort(),
						[
							[laptop.id, "laptop"],
							[phone.id, "phone"],
						].sort(),
						"the caller's sign-in among them, as every other of theirs",
					);
					assert.deepEqual(Object.keys(listed.rows[0]!).sort(), [
						"created",
						"id",
						"kind",
						"label",
						"lastUsed",
						"provider",
					]);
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
					const via = new Map(listed.rows.map(({ id, via }) => [id, via]));
					assert.deepEqual(
						[via.get(owner.id), via.get(gone.id)],
						[{ namespace: "sign-in", key: "owner", params: [] }, undefined],
					);
				},
				context,
				{ principal: { kind: "person", id: ada, name: "Ada", signIn: owner.id } },
			);
		} finally {
			await w.close(context);
		}
	});

	it("lists them by their last use, the latest first, made in another order", async () => {
		const w = await signInWorld(context);
		try {
			const store = await w.host.get(ThingsStore, {}, context);
			const ada = await store.createPerson({ name: "Ada", madeBy: { kind: "plugin", plugin: "test" } }, context);
			const signIns = await w.host.get(SignIns, {}, context);
			const issue = (label: string) =>
				signIns.issue(
					{ person: { id: ada, name: "Ada" }, provider: "test", subject: ada, label, kind: "browser" },
					context,
				);
			const first = await issue("first");
			const second = await issue("second");
			const third = await issue("third");
			// The first used two minutes on, the third four: last use third, first, second.
			const now = Date.now;
			const start = now();
			try {
				Date.now = () => start + 2 * 60_000;
				await signIns.verify(first.token, context);
				Date.now = () => start + 4 * 60_000;
				await signIns.verify(third.token, context);
			} finally {
				Date.now = now;
			}
			const principal: P4Principal = { kind: "person", id: ada, name: "Ada", signIn: second.id };
			await w.host.root(
				async (ctx) => {
					const mine = await ctx.get(MySignIns, {});
					const listed = await until(mine.list, ({ rows }) => rows.length === 3, ctx);
					assert.deepEqual(
						listed.rows.map(({ label }) => label),
						["third", "first", "second"],
						"the caller's own among them in its place",
					);
				},
				context,
				{ principal },
			);
		} finally {
			await w.close(context);
		}
	});

	// Astra, ERNDL-1271 polish round 1: 52 sign-ins, the one the caller is on outside the first page.
	it("pages them 50 at a time, the latest used first, the caller's own on whichever page it falls", async () => {
		const w = await signInWorld(context);
		try {
			const store = await w.host.get(ThingsStore, {}, context);
			const ada = await store.createPerson({ name: "Ada", madeBy: { kind: "plugin", plugin: "test" } }, context);
			const signIns = await w.host.get(SignIns, {}, context);
			const now = Date.now;
			const start = now();
			const issued: { readonly id: string }[] = [];
			try {
				for (let i = 0; i < 52; i++) {
					Date.now = () => start + i;
					issued.push(
						await signIns.issue(
							{
								person: { id: ada, name: "Ada" },
								provider: "test",
								subject: ada,
								label: `b${i}`,
								kind: "browser",
							},
							context,
						),
					);
				}
			} finally {
				Date.now = now;
			}
			// The oldest, used least recently: the last of the order.
			const principal: P4Principal = { kind: "person", id: ada, name: "Ada", signIn: issued[0]!.id };
			await w.host.root(
				async (ctx) => {
					const mine = await ctx.get(MySignIns, {});
					// Followed, as `/me` follows it (a list has a value, and keeps its pages, only while followed).
					(await mine.list.watch(ctx)).start(async () => {});
					const page = await until(mine.list, ({ rows }) => rows.length > 0, ctx);
					assert.deepEqual(
						[page.rows.length, page.rows[0]?.label, page.rows.at(-1)?.label, page.moreAfter],
						[50, "b51", "b2", true],
					);
					await mine.more(ctx);
					const all = await until(mine.list, ({ moreAfter }) => !moreAfter, ctx);
					assert.deepEqual(
						all.rows.map(({ label }) => label),
						Array.from({ length: 52 }, (_, i) => `b${51 - i}`),
						"every row, the caller's last; no More once all are there",
					);
				},
				context,
				{ principal },
			);
		} finally {
			await w.close(context);
		}
	});

	// Astra, ERNDL-1271 polish round 2: one object per person, so a device's own sign-in can't be in it.
	it("is the same for two of the person's devices: nothing in it is one device's", async () => {
		const w = await signInWorld(context);
		try {
			const store = await w.host.get(ThingsStore, {}, context);
			const ada = await store.createPerson({ name: "Ada", madeBy: { kind: "plugin", plugin: "test" } }, context);
			const signIns = await w.host.get(SignIns, {}, context);
			const issue = (label: string) =>
				signIns.issue(
					{ person: { id: ada, name: "Ada" }, provider: "test", subject: ada, label, kind: "browser" },
					context,
				);
			const phone = await issue("phone");
			const desktop = await issue("desktop");
			const seen = async (on: string) =>
				w.host.root(
					async (ctx) => {
						const mine = await ctx.get(MySignIns, {});
						const listed = await until(mine.list, ({ rows }) => rows.length === 2, ctx);
						return listed.rows.map(({ id }) => id).sort();
					},
					context,
					{ principal: { kind: "person", id: ada, name: "Ada", signIn: on } },
				);
			const [onPhone, onDesktop] = [await seen(phone.id), await seen(desktop.id)];
			assert.deepEqual(onPhone, onDesktop);
			assert.deepEqual(onPhone, [desktop.id, phone.id].sort());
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
