// Shared Auth lifecycle through two independent persisted account stores, without the Providers plugin.
// The only synthetic boundary is the external service: Chord transactions, reloads and Secrets are real.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it, type TestContext } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	FileVaultKind,
	flowOf,
	type KindName,
	type P4Principal,
	type PluginFacet,
	type ThingId,
	until,
	withCancel,
} from "@earendil-works/p4/v1";
import { CredentialSignIns, OneThing, Secrets, ServerRuntime, withSecret } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import secretsServer from "../../secrets/server.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { Board } from "../../things/test/kinds.ts";
import { type World, world } from "../../things/test/world.ts";
import authServer from "../server.ts";
import { GoogleAccounts, type GoogleGrant, GoogleKind, googleAccount } from "./google-account.ts";
import { MicrosoftAccounts, type MicrosoftGrant, MicrosoftKind, microsoftAccount } from "./microsoft-account.ts";

const GOOGLE: GoogleGrant = {
	email: "first@example.test",
	access_token: "google-before",
	refresh_token: "google-refresh-before",
	expiry_date: 1,
	scope: "synthetic.calendar.read",
};
const MICROSOFT: MicrosoftGrant = {
	email: "first@example.test",
	accountId: "stable-account",
	clientId: "synthetic-client",
	tenant: "synthetic-tenant",
	accessToken: "microsoft-before",
	refreshToken: "microsoft-refresh-before",
	expiresAt: 1,
};

function freshGoogle(grant: GoogleGrant): GoogleGrant {
	return {
		...grant,
		access_token: grant.email === GOOGLE.email ? "google-after" : "google-second-after",
		refresh_token: grant.email === GOOGLE.email ? "google-refresh-after" : "google-second-refresh-after",
		expiry_date: Date.now() + 3600_000,
	};
}

function freshMicrosoft(grant: MicrosoftGrant): MicrosoftGrant {
	return {
		...grant,
		accessToken: "microsoft-after",
		refreshToken: "microsoft-refresh-after",
		expiresAt: Date.now() + 3600_000,
	};
}

async function setup(
	t: TestContext,
	refreshGoogle: (grant: GoogleGrant, signal: AbortSignal) => Promise<GoogleGrant> = async (grant) =>
		freshGoogle(grant),
	refreshMicrosoft: (grant: MicrosoftGrant, signal: AbortSignal) => Promise<MicrosoftGrant> = async (grant) =>
		freshMicrosoft(grant),
) {
	const root = await mkdtemp(join(tmpdir(), "p4-auth-accounts-"));
	const dataDir = join(root, "data");
	await mkdir(dataDir, { mode: 0o700 });
	let w: World;
	const facets: PluginFacet<P4Principal>[] = [
		{
			name: "pi.server",
			facet: defineFacet((host) =>
				host.serve(ServerRuntime, {
					compose: () =>
						({
							dataDir,
							machine: { user: "ann", hostname: "test" },
							get host() {
								return w.host;
							},
						}) as unknown as ServerRuntime,
				}),
			),
		},
		{ name: "pi.secrets", facet: secretsServer },
		{ name: "pi.auth", facet: authServer },
		{ name: "test-google-account", facet: googleAccount(refreshGoogle) },
		{ name: "test-microsoft-account", facet: microsoftAccount(refreshMicrosoft) },
	];
	const opened: World[] = [];
	t.after(async () => {
		for (const instance of opened.reverse()) await instance.close(context);
		await rm(root, { force: true, recursive: true });
	});
	const open = async () => {
		w = await world(context, facets, { at: join(dataDir, "store.sqlite") });
		opened.push(w);
		const vault = await w.host.get(OneThing, { kind: FileVaultKind.name }, context);
		await until(vault.thing, (thing) => thing !== "", within("file vault", context));
		vault.release();
		return w;
	};
	const running = await open();
	const things = await running.host.get(ThingsStore, {}, context);
	const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
	const person = await things.createPerson({ name: "Account owner", madeBy: by }, context);
	const pi = await things.pi({}, context);
	await things.setRole({ workspace: pi, party: { kind: "person", person }, role: "editor", source: by, by }, context);
	const makeAccount = async (kind: { name: KindName }, grant: GoogleGrant | MicrosoftGrant, caller: Context) => {
		const signIns = await w.host.get(CredentialSignIns, { person }, context);
		const attempt = await signIns.hold({ flow: flowOf(kind), credential: grant }, context);
		const current = await w.host.get(ThingsStore, {}, context);
		return current.make(
			{
				kind: kind.name,
				workspace: pi,
				name: "Synthetic account",
				input: { attempt },
				by: { kind: "person", person },
			},
			caller,
		);
	};
	return {
		get w() {
			return w;
		},
		google: () => w.host.get(GoogleAccounts, {}, context),
		microsoft: () => w.host.get(MicrosoftAccounts, {}, context),
		secrets: () => w.host.get(Secrets, {}, context),
		makeGoogle: (grant = GOOGLE, caller = context) => makeAccount(GoogleKind, grant, caller),
		makeMicrosoft: (grant = MICROSOFT, caller = context) => makeAccount(MicrosoftKind, grant, caller),
		make: async (kind: KindName) => {
			const things = await w.host.get(ThingsStore, {}, context);
			return things.make(
				{
					kind,
					name: "Synthetic account",
					workspace: await things.pi({}, context),
					input: {},
					by: { kind: "plugin", plugin: ids.plugin("test.maker") },
				},
				context,
			);
		},
		bindings: (thing: ThingId) =>
			w.rows("secrets").filter((row) => row.thing === thing && row.committed === 1).length,
		restart: async () => {
			await w.stop(context);
			await open();
		},
	};
}

function pausedRefresh<G>(refresh: (grant: G) => G) {
	const entered = Promise.withResolvers<G>();
	const release = Promise.withResolvers<void>();
	let calls = 0;
	return {
		get calls() {
			return calls;
		},
		started: entered.promise,
		release: release.resolve,
		refresh: async (grant: G, signal: AbortSignal) => {
			calls++;
			entered.resolve(grant);
			await release.promise;
			signal.throwIfAborted();
			return refresh(grant);
		},
	};
}

describe("Auth lifecycle with document-backed accounts", () => {
	it("keeps Google's email-bound sign-in and independently rotates two accounts", async (t) => {
		let refreshes = 0;
		const s = await setup(t, async (grant) => {
			refreshes++;
			return freshGoogle(grant);
		});
		const store = await s.google();
		const first = await s.makeGoogle();
		const before = (await store.records.get(first, context))!;
		const other = { ...GOOGLE, email: "second@example.test", refresh_token: "second-refresh" };
		const second = await s.makeGoogle(other);
		await assert.rejects(store.save({ thing: first, grant: other, mode: "reconnect" }, context), {
			message: "google: sign in to the existing email",
		});
		assert.ok((await store.records.get(first, context))?.token === before.token);
		assert.equal(s.bindings(first), 1);
		await store.save({ thing: first, grant: GOOGLE, mode: "reconnect" }, context);
		const selected = (await store.records.get(first, context))!;
		assert.ok(selected.token !== before.token);
		assert.deepEqual(await Promise.all([first, first, second].map((thing) => store.authorize({ thing }, context))), [
			"google-after",
			"google-after",
			"google-second-after",
		]);
		assert.equal(refreshes, 2);
		assert.ok((await store.records.get(first, context))?.token === selected.token);
		assert.equal((await store.records.get(second, context))?.email, other.email);
		assert.equal(s.bindings(first), 1);
		assert.equal(s.bindings(second), 1);
	});

	it("keeps Microsoft's stable account ID when its email changes, not another ID with the same email", async (t) => {
		const s = await setup(t);
		const thing = await s.makeMicrosoft();
		const store = await s.microsoft();
		const before = (await store.records.get(thing, context))!;
		const renamed = { ...MICROSOFT, email: "renamed@example.test" };
		await store.save({ thing, grant: renamed, mode: "reconnect" }, context);
		const selected = (await store.records.get(thing, context))!;
		assert.ok(selected.token !== before.token);
		assert.equal(selected.email, renamed.email);
		assert.equal(selected.accountId, MICROSOFT.accountId);
		await assert.rejects(
			store.save({ thing, grant: { ...renamed, accountId: "another-account" }, mode: "reconnect" }, context),
			{
				message: "microsoft: sign in to the existing account ID",
			},
		);
		assert.ok((await store.records.get(thing, context))?.token === selected.token);
		assert.equal(await store.authorize({ thing }, context), "microsoft-after");
		const secrets = await s.secrets();
		await withSecret(
			secrets,
			{ thing, token: selected.token },
			(value) => {
				const grant = JSON.parse(new TextDecoder().decode(value)) as MicrosoftGrant;
				assert.equal(grant.refreshToken, "microsoft-refresh-after");
				assert.equal(grant.clientId, MICROSOFT.clientId);
				assert.equal(grant.tenant, MICROSOFT.tenant);
				assert.equal(grant.email, renamed.email);
			},
			context,
		);
		assert.equal(s.bindings(thing), 1);
	});

	it("persists Google's rotation after cancellation and reload, with no second refresh", async (t) => {
		const pause = pausedRefresh(freshGoogle);
		const s = await setup(t, pause.refresh);
		const thing = await s.makeGoogle();
		const store = await s.google();
		const selected = (await store.records.get(thing, context))!;
		const caller = withCancel(context);
		const first = assert.rejects(store.authorize({ thing }, caller.context));
		try {
			await pause.started;
			caller.cancel(new Error("synthetic caller left"));
			await first;
			await s.w.reload("test-google-account", context);
			const next = await s.google();
			const second = next.authorize({ thing }, context);
			pause.release();
			assert.equal(await second, "google-after");
			assert.equal(pause.calls, 1);
			const row = (await next.records.get(thing, context))!;
			assert.ok(row.token === selected.token);
			assert.equal(row.holder, "");
			const secrets = await s.secrets();
			await withSecret(
				secrets,
				{ thing, token: row.token },
				(value) => {
					const grant = JSON.parse(new TextDecoder().decode(value)) as GoogleGrant;
					assert.equal(grant.refresh_token, "google-refresh-after");
					assert.equal(grant.scope, GOOGLE.scope);
					assert.equal(grant.email, GOOGLE.email);
				},
				context,
			);
		} finally {
			pause.release();
			await first;
		}
	});

	it("persists Microsoft's rotation and account metadata through its successor store", async (t) => {
		const pause = pausedRefresh((grant: MicrosoftGrant) =>
			freshMicrosoft({ ...grant, email: "renamed@example.test" }),
		);
		const s = await setup(t, undefined, pause.refresh);
		const thing = await s.makeMicrosoft();
		const store = await s.microsoft();
		const first = store.authorize({ thing }, context).catch(() => undefined);
		try {
			await pause.started;
			await s.w.reload("test-microsoft-account", context);
			await first;
			const next = await s.microsoft();
			const second = next.authorize({ thing }, context);
			pause.release();
			assert.equal(await second, "microsoft-after");
			assert.equal(pause.calls, 1);
			const row = (await next.records.get(thing, context))!;
			assert.equal(row.email, "renamed@example.test");
			assert.equal(row.accountId, MICROSOFT.accountId);
			assert.equal(row.holder, "");
		} finally {
			pause.release();
			await first;
		}
	});

	it("a reconnect wins over a Microsoft refresh that finishes late", async (t) => {
		const pause = pausedRefresh(freshMicrosoft);
		const s = await setup(t, undefined, pause.refresh);
		const thing = await s.makeMicrosoft();
		const store = await s.microsoft();
		const first = assert.rejects(store.authorize({ thing }, context));
		try {
			await pause.started;
			const newer = {
				...MICROSOFT,
				email: "newer@example.test",
				accessToken: "newer-sign-in",
				expiresAt: Date.now() + 3600_000,
			};
			await store.save({ thing, grant: newer, mode: "reconnect" }, context);
			pause.release();
			await first;
			assert.equal(await store.authorize({ thing }, context), "newer-sign-in");
			const row = (await store.records.get(thing, context))!;
			assert.equal(row.email, newer.email);
			assert.equal(row.failedAt, 0);
			assert.equal(s.bindings(thing), 1);
		} finally {
			pause.release();
			await first;
		}
	});

	it("retiring a Google account wins over its in-flight rotation", async (t) => {
		const pause = pausedRefresh(freshGoogle);
		const s = await setup(t, pause.refresh);
		const thing = await s.makeGoogle();
		const store = await s.google();
		const first = assert.rejects(store.authorize({ thing }, context));
		try {
			await pause.started;
			const things = await s.w.host.get(ThingsStore, {}, context);
			await things.remove({ thing, workspace: await things.pi({}, context) }, context);
			await eventually(
				() => s.w.runs("pi.things.retire"),
				(count) => count === 0,
			);
			assert.equal(await store.records.get(thing, context), undefined);
			assert.equal(s.bindings(thing), 0);
			pause.release();
			await first;
			assert.equal(await store.records.get(thing, context), undefined);
			assert.equal(s.bindings(thing), 0);
		} finally {
			pause.release();
			await first;
		}
	});

	it("retires the secret of an interrupted first sign-in before its account document commits", async (t) => {
		const s = await setup(t);
		const store = await s.google();
		const caller = withCancel(context);
		let thing: ThingId | undefined;
		const exec = DatabaseSync.prototype.exec;
		const gate = t.mock.method(DatabaseSync.prototype, "exec", function (this: DatabaseSync, sql: string) {
			exec.call(this, sql);
			if (sql !== "COMMIT") return;
			const binding = s.w.rows("secrets").find((row) => row.committed === 1);
			if (binding === undefined) return;
			// All bindings in this fresh world belong to this pending make.
			thing = binding.thing as ThingId;
			gate.mock.restore();
			caller.cancel(new Error("make interrupted after secret commit"));
		});
		await assert.rejects(s.makeGoogle(GOOGLE, caller.context));
		assert.ok(thing !== undefined);
		await eventually(
			() => s.bindings(thing!),
			(count) => count === 0,
		);
		assert.equal(await store.records.get(thing, context), undefined);
	});

	it("recovers invalid stored grants and reconciles unused secrets on restart, retaining unrelated bindings", async (t) => {
		const s = await setup(t);
		const google = await s.makeGoogle();
		const microsoft = await s.makeMicrosoft();
		const unrelated = await s.make(Board.name);
		const g = await s.google();
		const m = await s.microsoft();
		const gRow = (await g.records.get(google, context))!;
		const mRow = (await m.records.get(microsoft, context))!;
		// A refresh holder of an earlier host must not prevent its successor from retrying.
		assert.ok(
			await m.settle({ thing: microsoft, token: mRow.token, change: { holder: s.w.host.incarnation } }, context),
		);
		const secrets = await s.secrets();
		await secrets.replace(
			{ thing: google, token: gRow.token, value: Buffer.from("invalid synthetic JSON") },
			context,
		);
		await assert.rejects(g.authorize({ thing: google }, context), { message: "google: sign in again" });
		assert.ok((await g.records.get(google, context))!.failedAt > 0);
		await g.save({ thing: google, grant: GOOGLE, mode: "reconnect" }, context);
		assert.equal((await g.records.get(google, context))?.failedAt, 0);
		assert.ok((await g.records.get(google, context))?.token !== gRow.token);
		for (const thing of [google, microsoft, unrelated])
			await secrets.put({ thing, value: Buffer.from("synthetic unused value") }, context);
		await s.restart();
		const nextG = await s.google();
		const nextM = await s.microsoft();
		assert.equal(s.bindings(google), 1);
		assert.equal(s.bindings(microsoft), 1);
		assert.equal(s.bindings(unrelated), 1);
		assert.ok((await nextM.records.get(microsoft, context))?.token === mRow.token);
		assert.equal(await nextG.authorize({ thing: google }, context), "google-after");
		assert.equal(await nextM.authorize({ thing: microsoft }, context), "microsoft-after");
		assert.equal((await nextM.records.get(microsoft, context))?.holder, "");
	});
});
