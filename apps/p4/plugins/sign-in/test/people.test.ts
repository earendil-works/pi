// Every person's sign-ins counted for the owners (`people.ts`, `PeopleSignIns`): one row per person with sign-ins, how
// many and the latest last use, live as sign-ins are issued and end; a person with none has no row; an owner ends a
// person's sign-ins, never an owner's; anyone but an owner is denied.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type P4Principal,
	type PersonId,
	until,
} from "@earendil-works/p4/v1";
import { owner, person } from "@earendil-works/p4/v1/testing";
import { SignIns } from "../contract.server.ts";
import { PeopleSignIns } from "../contract.ts";
import { signInWorld } from "./support.ts";

describe("every person's sign-ins, for the owners", () => {
	it("counts each person's sign-ins with their latest use, live; a person with none has no row", async () => {
		const w = await signInWorld(context);
		try {
			const me = await owner(w, context);
			const ada = (await person(w, { name: "Ada" }, context)).person;
			const bo = (await person(w, { name: "Bo" }, context)).person;
			await person(w, { name: "Cy" }, context);
			const signIns = await w.host.get(SignIns, {}, context);
			const issue = (who: PersonId, name: string) =>
				signIns.issue({ person: who, name, provider: "test", subject: who, label: "", kind: "browser" }, context);
			await issue(ada, "Ada");
			const second = await issue(ada, "Ada");
			await issue(bo, "Bo");
			const principal: P4Principal = { kind: "person", person: me.person, name: me.name };
			await w.host.root(
				async (ctx) => {
					const people = (await ctx.get(PeopleSignIns, {})).people;
					const counted = await until(people, (rows) => rows.length === 2, ctx);
					assert.deepEqual(
						counted.map(({ person: who, count }) => [who, count]).sort(),
						[
							[ada, 2],
							[bo, 1],
						].sort(),
						"each person's sign-ins counted",
					);
					const adas = counted.find((row) => row.person === ada)!;
					assert.ok(adas.lastUsedAt > 0, "the latest use of theirs");
					await signIns.revoke({ person: ada, signIn: second.signIn }, ctx);
					await until(people, (rows) => rows.find((row) => row.person === ada)?.count === 1, ctx);
					await signIns.revokeOf({ persons: [bo] }, ctx);
					await until(people, (rows) => rows.length === 1, ctx);
				},
				context,
				{ principal },
			);
		} finally {
			await w.close(context);
		}
	});

	it("ends a person's sign-ins for an owner, and refuses an owner's", async () => {
		const w = await signInWorld(context);
		try {
			const me = await owner(w, context);
			const ada = (await person(w, { name: "Ada" }, context)).person;
			const signIns = await w.host.get(SignIns, {}, context);
			for (const [who, name] of [
				[ada, "Ada"],
				[me.person, me.name],
			] as const)
				await signIns.issue(
					{ person: who, name, provider: "test", subject: who, label: "", kind: "browser" },
					context,
				);
			const principal: P4Principal = { kind: "person", person: me.person, name: me.name };
			await w.host.root(
				async (ctx) => {
					const people = await ctx.get(PeopleSignIns, {});
					await until(people.people, (rows) => rows.length === 2, ctx);
					await assert.rejects(
						people.endSignIns({ person: me.person }, ctx),
						(error: unknown) => isChordError(error) && error.code === "invalid",
					);
					await people.endSignIns({ person: ada }, ctx);
					const left = await until(people.people, (rows) => rows.length === 1, ctx);
					assert.equal(left[0]!.person, me.person, "the owner's sign-in stays");
				},
				context,
				{ principal },
			);
		} finally {
			await w.close(context);
		}
	});

	it("denies a person who is no owner", async () => {
		const w = await signInWorld(context);
		try {
			const ada = await person(w, { name: "Ada" }, context);
			const principal: P4Principal = { kind: "person", person: ada.person, name: ada.name };
			await assert.rejects(
				w.host.root(async (ctx) => (await ctx.get(PeopleSignIns, {})).people.value, context, { principal }),
				(error: unknown) => isChordError(error) && error.code === "forbidden",
			);
		} finally {
			await w.close(context);
		}
	});
});
