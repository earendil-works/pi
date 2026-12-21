// A person's own sign-ins (`mine.ts`, `MySignIns`): the caller's rows only, without their subject or principal, each
// with its provider's title (none for a provider not there), the latest used first (made in another order), 50 a page,
// the caller's own among them wherever it falls; the same for two of the person's devices (nothing in it is one
// device's); ending one of theirs ends it (and closes its links), an id that isn't theirs ends nothing; new code of the
// plugin is taken while a person holds it; a worker and the server are refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PersonId,
	type PiRoamPrincipal,
	type SignInId,
	until,
} from "@earendil-works/pi-roam/v1";
import { ids, person } from "@earendil-works/pi-roam/v1/testing";
import { SignIns } from "../contract.server.ts";
import { MySignIns } from "../contract.ts";
import { signInWorld } from "./support.ts";

describe("a person's own sign-ins", () => {
	it("lists only the caller's, ends one of theirs and none of another's", async () => {
		const w = await signInWorld(context);
		try {
			const ada = (await person(w, { name: "Ada" }, context)).person;
			const bo = (await person(w, { name: "Bo" }, context)).person;
			const signIns = await w.host.get(SignIns, {}, context);
			const issue = (person: PersonId, name: string, label: string) =>
				signIns.issue({ person: person, name, provider: "test", subject: person, label, kind: "browser" }, context);
			const laptop = await issue(ada, "Ada", "laptop");
			const phone = await issue(ada, "Ada", "phone");
			const bos = await issue(bo, "Bo", "desk");
			const principal: PiRoamPrincipal = { kind: "person", person: ada, name: "Ada", signIn: laptop.signIn };
			await w.host.root(
				async (ctx) => {
					const mine = await ctx.get(MySignIns, {});
					const listed = await until(mine.list, ({ rows }) => rows.length === 2, ctx);
					// Made in one millisecond or two: compared as a set (the order has its own case below).
					assert.deepEqual(
						listed.rows.map(({ signIn, label }) => [signIn, label]).sort(),
						[
							[laptop.signIn, "laptop"],
							[phone.signIn, "phone"],
						].sort(),
						"the caller's sign-in among them, as every other of theirs",
					);
					assert.deepEqual(Object.keys(listed.rows[0]!).sort(), [
						"createdAt",
						"kind",
						"label",
						"lastUsedAt",
						"provider",
						"signIn",
					]);
					assert.equal(await mine.revoke({ signIn: bos.signIn }, ctx), false, "another person's sign-in");
					assert.equal(await mine.revoke({ signIn: phone.signIn }, ctx), true);
					assert.deepEqual(w.closed, [phone.signIn]);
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
			const ada = (await person(w, { name: "Ada" }, context)).person;
			const signIns = await w.host.get(SignIns, {}, context);
			const issue = (provider: string) =>
				signIns.issue(
					{ person: ada, name: "Ada", provider, subject: ada, label: "Chrome · Android", kind: "browser" },
					context,
				);
			const owner = await issue("owner");
			const gone = await issue("a-provider-since-removed");
			await w.host.root(
				async (ctx) => {
					const mine = await ctx.get(MySignIns, {});
					const listed = await until(mine.list, ({ rows }) => rows.length === 2, ctx);
					const via = new Map(listed.rows.map(({ signIn, via }) => [signIn, via]));
					assert.deepEqual(
						[via.get(owner.signIn), via.get(gone.signIn)],
						[{ namespace: "pi.sign-in", key: "owner", params: [] }, undefined],
					);
				},
				context,
				{ principal: { kind: "person", person: ada, name: "Ada", signIn: owner.signIn } },
			);
		} finally {
			await w.close(context);
		}
	});

	it("lists them by their last use, the latest first, made in another order", async () => {
		const w = await signInWorld(context);
		try {
			const ada = (await person(w, { name: "Ada" }, context)).person;
			const signIns = await w.host.get(SignIns, {}, context);
			const issue = (label: string) =>
				signIns.issue(
					{ person: ada, name: "Ada", provider: "test", subject: ada, label, kind: "browser" },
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
			const principal: PiRoamPrincipal = { kind: "person", person: ada, name: "Ada", signIn: second.signIn };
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
			const ada = (await person(w, { name: "Ada" }, context)).person;
			const signIns = await w.host.get(SignIns, {}, context);
			const now = Date.now;
			const start = now();
			const issued: { readonly signIn: SignInId }[] = [];
			try {
				for (let i = 0; i < 52; i++) {
					Date.now = () => start + i;
					issued.push(
						await signIns.issue(
							{
								person: ada,
								name: "Ada",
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
			const principal: PiRoamPrincipal = { kind: "person", person: ada, name: "Ada", signIn: issued[0]!.signIn };
			await w.host.root(
				async (ctx) => {
					const mine = await ctx.get(MySignIns, {});
					// Followed, as the person's own modal route follows it (a list has a value, and keeps its pages, only while
					// followed).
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
			const ada = (await person(w, { name: "Ada" }, context)).person;
			const signIns = await w.host.get(SignIns, {}, context);
			const issue = (label: string) =>
				signIns.issue(
					{ person: ada, name: "Ada", provider: "test", subject: ada, label, kind: "browser" },
					context,
				);
			const phone = await issue("phone");
			const desktop = await issue("desktop");
			const seen = async (on: SignInId) =>
				w.host.root(
					async (ctx) => {
						const mine = await ctx.get(MySignIns, {});
						const listed = await until(mine.list, ({ rows }) => rows.length === 2, ctx);
						return listed.rows.map(({ signIn }) => signIn).sort();
					},
					context,
					{ principal: { kind: "person", person: ada, name: "Ada", signIn: on } },
				);
			const [onPhone, onDesktop] = [await seen(phone.signIn), await seen(desktop.signIn)];
			assert.deepEqual(onPhone, onDesktop);
			assert.deepEqual(onPhone, [desktop.signIn, phone.signIn].sort());
		} finally {
			await w.close(context);
		}
	});

	// ERNDL-1854: a reload's staging refused the list over `SignIns`' named query, so an apply of the plugin failed.
	it("takes new code of the plugin while a person holds it: the list keeps listing", async () => {
		const w = await signInWorld(context);
		try {
			const ada = (await person(w, { name: "Ada" }, context)).person;
			const signIns = await w.host.get(SignIns, {}, context);
			const issue = (label: string) =>
				signIns.issue(
					{ person: ada, name: "Ada", provider: "test", subject: ada, label, kind: "browser" },
					context,
				);
			const laptop = await issue("laptop");
			const principal: PiRoamPrincipal = { kind: "person", person: ada, name: "Ada", signIn: laptop.signIn };
			await w.host.root(
				async (ctx) => {
					const mine = await ctx.get(MySignIns, {});
					await until(mine.list, ({ rows }) => rows.length === 1, ctx);
					// Staging rehearses the held object's new factory; a failed reload throws.
					await w.reload("pi.sign-in", context);
					await issue("phone");
					const listed = await until(mine.list, ({ rows }) => rows.length === 2, ctx);
					assert.deepEqual(listed.rows.map(({ label }) => label).sort(), ["laptop", "phone"]);
				},
				context,
				{ principal },
			);
		} finally {
			await w.close(context);
		}
	});

	it("refuses a worker and the server", async () => {
		const w = await signInWorld(context);
		try {
			for (const principal of [{ kind: "worker", session: ids.session("s1") }, { kind: "server" }] as const) {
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
