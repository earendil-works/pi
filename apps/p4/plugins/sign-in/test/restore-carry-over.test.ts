// The owner's sign-ins' part of a restore's carry-over (`sign-ins.ts`), on p4's real servers: a new Pi (its
// owner signed in by the owner link and through Radius, another person signed in too) and a restored Pi, whose owner is
// another person:
// - the new Pi exports its owner's sign-ins only, each without its token; with none it exports nothing;
// - applied on the restored Pi, the browser's token signs in as the restored owner, under their name; the owner link's
//   identity is the restored owner's, Radius's stays; another person's sign-in is not carried;
// - applying again changes nothing; an id another person's sign-in holds on the restored Pi stays theirs;
// - the carry-over applies first (stage `browser`); a record that is no list of sign-ins fails its schema (the backup
//   plugin drops it);
// - the browser's reconnect right after the restart (`/_p4/signed-in`, with its token from before the restore) signs in
//   as the restored owner, however it races the carry-over's apply; while the record waits in the carry-over file, a
//   request with an unknown token waits for it to apply instead of being refused.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { checkValue, BACKGROUND_CONTEXT as context, type PersonId, until } from "@earendil-works/p4/v1";
import { FileVaultKind } from "@earendil-works/p4/v1/secrets";
import { OneThing, People } from "@earendil-works/p4/v1/server";
import { CARRY_OVER_FILE, RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { Secrets } from "@earendil-works/p4/v1/server/secrets";
import { person, type TestServer, testServer, within } from "@earendil-works/p4/v1/testing";
import { SignIns } from "../contract.server.ts";
import { OWNER } from "../owner.ts";
import { signInPlugin } from "../plugin.ts";

/** The carry-over's name. */
const NAME = signInPlugin.id("owner-sign-ins");

/** Server `t`'s owner: their person and name. */
const ownerOf = (t: TestServer) => t.host.root(async (ctx) => (await ctx.get(People, {})).owner({}, ctx), context);

/** Exports the carry-over's record on `t`. */
async function exported(t: TestServer): Promise<unknown> {
	const entry = (await t.host.registry(RestoreCarryOvers, context)).value.get(NAME)?.value;
	assert.ok(entry !== undefined, "the sign-in plugin contributes its carry-over");
	return t.host.root((ctx) => entry.exported(ctx), context);
}

/** Applies `record` on `t`. */
async function apply(t: TestServer, record: unknown): Promise<void> {
	const entry = (await t.host.registry(RestoreCarryOvers, context)).value.get(NAME)?.value;
	assert.ok(entry !== undefined, "the sign-in plugin contributes its carry-over");
	await t.host.root((ctx) => entry.apply(record, ctx), context);
}

/**
 * Writes `record` into `t`'s data directory as a restore leaves it: the carry-over file, its one record sealed with
 * `t`'s vault key (which lives outside the data directory, so a restore keeps it).
 */
async function carry(t: TestServer, record: unknown): Promise<void> {
	// Sealing needs Pi's vault, made as the server starts.
	const vault = await t.host.get(OneThing, { kind: FileVaultKind.name }, context);
	await until(vault.thing, (thing) => thing !== "", within("the server's vault", context));
	const sealed = await t.host.root(async (ctx) => {
		const secrets = await ctx.get(Secrets, {});
		return secrets.seal({ value: new TextEncoder().encode(JSON.stringify(record)) }, ctx);
	}, context);
	const file = { version: 1, records: [{ name: NAME, stage: "browser", sealed: [sealed] }] };
	await writeFile(join(t.dataDir, CARRY_OVER_FILE), JSON.stringify(file), { mode: 0o600 });
}

/** The status of the browser's check of `token` on `t` before it reconnects (401: it forgets the token). */
async function signedIn(t: TestServer, token: string): Promise<number> {
	const response = await fetch(`http://127.0.0.1:${t.port}/_p4/signed-in`, {
		headers: { Authorization: `Bearer ${token}` },
	});
	await response.body?.cancel();
	return response.status;
}

/** Issues a sign-in on `t` for `who` (named `name`) as identity (`provider`, `subject`). */
async function issue(t: TestServer, who: PersonId, name: string, provider: string, subject: string) {
	const signIns = await t.host.get(SignIns, {}, context);
	return signIns.issue({ person: who, name, provider, subject, label: "a browser", kind: "browser" }, context);
}

/** Runs `test` on a new Pi and a restored one, both closed after. */
async function withPis(test: (fresh: TestServer, restored: TestServer) => Promise<void>): Promise<void> {
	const fresh = await testServer({}, context);
	try {
		const restored = await testServer({}, context);
		try {
			await test(fresh, restored);
		} finally {
			await restored.close(context);
		}
	} finally {
		await fresh.close(context);
	}
}

describe("the owner's sign-ins carried over a restore", () => {
	it("are exported without their tokens, only the owner's, and nothing with none", async () => {
		await withPis(async (fresh) => {
			assert.equal(await exported(fresh), null, "no sign-in: nothing to carry");
			const owner = await ownerOf(fresh);
			const browser = await issue(fresh, owner.person, owner.name, OWNER, owner.person);
			const other = await person(fresh, { name: "Bea" }, context);
			await issue(fresh, other.person, "Bea", "invite", "bea");
			const record = await exported(fresh);
			assert.ok(Array.isArray(record));
			assert.deepEqual(
				record.map((row) => (row as { signIn: string }).signIn),
				[browser.signIn],
				"the owner's sign-in only",
			);
			assert.ok(!JSON.stringify(record).includes(browser.token.slice(browser.signIn.length + 1)), "no token");
		});
	});

	it("sign the browser in as the restored owner, again with the same result, never over another's", async () => {
		await withPis(async (fresh, restored) => {
			const owner = await ownerOf(fresh);
			const browser = await issue(fresh, owner.person, owner.name, OWNER, owner.person);
			const radius = await issue(fresh, owner.person, owner.name, "radius", "principal-1");
			const record = await exported(fresh);
			assert.ok(record !== null);
			const signIns = await restored.host.get(SignIns, {}, context);
			assert.equal(await signIns.verify(browser.token, context), null, "unknown on the restored Pi before");
			await apply(restored, record);
			await apply(restored, record);
			const restoredOwner = await ownerOf(restored);
			assert.notEqual(restoredOwner.person, owner.person, "the two Pis' owners are two persons");
			assert.deepEqual(await signIns.verify(browser.token, context), {
				kind: "person",
				person: restoredOwner.person,
				name: restoredOwner.name,
				signIn: browser.signIn,
			});
			const rows = await signIns.rows.ofPersonByLastUse.page({ person: restoredOwner.person }, 10, context);
			assert.deepEqual(
				rows.items
					.map(({ signIn, provider, subject }) => ({ signIn, provider, subject }))
					.sort((a, b) => a.provider.localeCompare(b.provider)),
				[
					{ signIn: browser.signIn, provider: OWNER, subject: restoredOwner.person },
					{ signIn: radius.signIn, provider: "radius", subject: "principal-1" },
				],
				"applied twice, each once; the owner link's identity the restored owner's, Radius's kept",
			);
		});
	});

	it("leave an id another person's sign-in holds on the restored Pi to them", async () => {
		await withPis(async (fresh, restored) => {
			const other = await person(restored, { name: "Bea" }, context);
			const theirs = await issue(restored, other.person, "Bea", "invite", "bea");
			const owner = await ownerOf(fresh);
			const record = [
				{
					signIn: theirs.signIn,
					hash: "0".repeat(64),
					provider: OWNER,
					subject: owner.person,
					label: "a browser",
					kind: "browser",
					createdAt: 1,
					lastUsedAt: 1,
				},
			];
			await apply(restored, record);
			const signIns = await restored.host.get(SignIns, {}, context);
			const verified = await signIns.verify(theirs.token, context);
			assert.equal(verified?.kind === "person" ? verified.person : undefined, other.person, "still Bea's");
		});
	});

	it("apply first, and refuse a record that is no list of sign-ins: their schema, checked before any apply", async () => {
		await withPis(async (_fresh, restored) => {
			const entry = (await restored.host.registry(RestoreCarryOvers, context)).value.get(NAME)?.value;
			assert.ok(entry !== undefined);
			assert.equal(entry.stage, "browser", "the owner's browser signed in again first");
			assert.notEqual(checkValue(entry.schema, { signIn: "x" }), undefined);
		});
	});

	it("sign the browser's reconnect right after the restart in as the restored owner", async () => {
		const fresh = await testServer({}, context);
		let restored = await testServer({}, context);
		try {
			const owner = await ownerOf(fresh);
			const browser = await issue(fresh, owner.person, owner.name, OWNER, owner.person);
			await carry(restored, await exported(fresh));
			restored = await restored.restart(context);
			// The page's first request after the restart: its check before it reconnects.
			assert.equal(await signedIn(restored, browser.token), 200, "the token from before the restore still signs in");
			const signIns = await restored.host.get(SignIns, {}, context);
			const verified = await signIns.verify(browser.token, context);
			const restoredOwner = await ownerOf(restored);
			assert.equal(verified?.kind === "person" ? verified.person : undefined, restoredOwner.person);
		} finally {
			await restored.close(context);
			await fresh.close(context);
		}
	});

	it("keep a request with an unknown token waiting while the record waits, then sign it in", async () => {
		await withPis(async (fresh, restored) => {
			const owner = await ownerOf(fresh);
			const browser = await issue(fresh, owner.person, owner.name, OWNER, owner.person);
			const record = await exported(fresh);
			// Live first: the carry-overs are contributed, so no pass of the backup plugin reads the file written next.
			await restored.host.get(SignIns, {}, context);
			await carry(restored, record);
			let status: number | undefined;
			const checking = signedIn(restored, browser.token).then((answered) => {
				status = answered;
			});
			await new Promise((resolve) => setTimeout(resolve, 300));
			assert.equal(status, undefined, "not refused while the record waits");
			await apply(restored, record);
			await checking;
			assert.equal(status, 200, "signed in once the record applied");
		});
	});
});
