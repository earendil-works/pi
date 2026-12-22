// The sync of the owner's machines at Radius into Pi (`sync.ts`), on a real server against a stand-in Radius, signed in
// through the real plugin: a machine Radius lists is made in Pi once signed in (named as Radius names it, by the
// owner); one removed at Radius goes, and made again once listed again has the same id; one whose make answered nothing
// is known from the kind's `made`; a rename at Radius follows unless the thing was renamed in Pi since; signed out, or
// with the sync off, nothing in Pi changes (the things made stay); a machine deleted by hand isn't made again until an
// owner adds it back, under the same id; an enrollment syncs at once; a sign-in to another organization deletes none of
// the first one's; the switch and adding back are an owner's, the machines Manage's only; and what the sync knows
// survives a reload of the plugin. Unwoken, the next pass comes once the interval the sync was built with passed, not
// sooner, making a machine added at Radius meanwhile (the server's is `PASS_MS`; the case hands in a short one).
// The switch's store-only write (`writeSwitch`, a `pi.json` push's) answers before the pass it wakes; `setOn` still waits
// for it. While a lock on the account can't be applied (held closed) Pi follows no listing; once it is in force the sync
// makes what is listed; a pass under way when the effects close (or the sync turns off) stops before its next change,
// after any wait (a removal's entry put back while it still says its going: a hand deletion told meanwhile stands), and
// never resumes. This device's own agent (a stand-in daemon) is never a Radius machine: its row says This device, and
// a thing made of it before it was known goes; an owner adds This device to Radius through the Radius thing (an Admin
// who is no owner is refused), the listing then marking it, and removes it again. On a server the macOS app started
// (`PI_ROAM_APP_ID`) it is added as the app's, and an owner can hand it to the app; a holder of the Radius thing's
// version 1 reads the agent as it was then.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	sourceKey,
	type ThingId,
	until,
	Workspace,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, OneThing, ServerCommands, Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { ids, owner as machineOwner, person, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { heldClosedOn, lockedOn } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccess, type RadiusAccessValue } from "../contract.server.ts";
import { type Listing, RadiusAccount, RadiusAccountV1, RadiusMachine, type RadiusMachineRow } from "../contract.ts";
import { Queue } from "../queue.ts";
import { MachineSync, RadiusSync, type SyncParts } from "../sync.ts";
import { NOT_ENROLLED, type PiEnvStandIn, piEnvStandIn } from "./pi-env-stand-in.ts";
import { type StandInRadius, startRadius } from "./radius.ts";
import { machinesIn, RADIUS_BUILT_INS, type RadiusWorld, radiusWorld, syncNow } from "./radius-world.ts";

// Each case changes the Pi's single Radius account or its sync. Keep only the plugins they use, also on reload.
const leaveOut = onlyBuiltIns(...RADIUS_BUILT_INS);
let w: RadiusWorld;

/** A server and the stand-in per case; the case's own errors (not closing's) must be none. */
function eachCase(): void {
	beforeEach(async () => {
		w = await radiusWorld({ leaveOut });
	});
	afterEach(async () => {
		const errors = [...(w?.t.errors ?? [])];
		await w?.close();
		assert.deepEqual(errors, []);
	});
}

/** The Radius machines in Pi as `[name, server]`, by name. */
async function names(): Promise<[string, string][]> {
	return (await w.inPi()).map(({ name, server }) => [name, server]);
}

/** Waits until the Radius thing's listing state, as the owner sees it, passes `done`. */
function listingUntil(done: (listing: Listing) => boolean, what: string): Promise<Listing> {
	return w.managing((account, ctx) => until(account.listing, done, within(what, ctx)));
}

/** Waits until the Radius thing's machines, as the owner sees them, pass `done`. */
function rowsUntil(
	done: (rows: readonly RadiusMachineRow[]) => boolean,
	what: string,
): Promise<readonly RadiusMachineRow[]> {
	return w.managing(
		async (account, ctx) => (await until(account.machines, (now) => done(now.rows), within(what, ctx))).rows,
	);
}

/** Where machine `server` is in Pi as the Radius thing shows it, once listed. */
async function inPiOf(server: string): Promise<string | undefined> {
	const rows = await rowsUntil((now) => now.some((one) => one.server === server), "the machine listed");
	return rows.find((one) => one.server === server)?.inPi;
}

describe("the sync of the owner's machines into Pi", () => {
	eachCase();

	it("makes a machine Radius lists in Pi once signed in, named as Radius names it, by the owner", async () => {
		const box = w.radius.add("Build box");
		await w.sync();
		assert.deepEqual(await names(), [], "nothing while signed out");
		await w.signIn();
		await w.sync();
		assert.deepEqual(await names(), [["Build box", box]], "the machine in Pi");
		const [made] = await w.inPi();
		const row = await w.t.host.root(async (ctx) => {
			const store = await thingsStore(w.t.host, ctx);
			return await store.thing(made!.thing, ctx);
		}, context);
		assert.equal(sourceKey(row!.madeBy), sourceKey({ kind: "person", person: w.owner.person }), "made by the owner");
		assert.equal(await inPiOf(box), "made");
	});

	it("deletes the thing of a machine removed at Radius", async () => {
		const box = w.radius.add("Build box");
		await w.signIn();
		const thing = await w.machineOf(box);
		w.radius.machines.splice(0, 1);
		await w.sync();
		assert.deepEqual(await names(), [], "the thing went with the machine");
		await assertGone(thing);
	});

	it("makes a machine back in Radius's listing again under the same id", async () => {
		const box = w.radius.add("Build box");
		await w.signIn();
		const thing = await w.machineOf(box);
		assert.equal(thing, thingIdFor(w.pi, RadiusMachine, box), "its id derives from its Radius server id");
		const [listed] = w.radius.machines.splice(0, 1);
		await w.sync();
		await assertGone(thing);
		w.radius.machines.push(listed!);
		// Made again by the first pass after its deletion's word reached the sync (its `deleted` forgets it).
		assert.equal(await eventually(() => w.machineOf(box)), thing, "made again under the same id");
	});

	it("keeps a machine whose make answered nothing (a crash right after its commit): its `made` tells the sync", async () => {
		const box = w.radius.add("Build box");
		await w.managing((account, ctx) => account.setSync({ on: false }, ctx));
		await w.signIn();
		const organization = (await w.t.host.registry(RadiusAccess, context)).value!.organization;
		// Made as the sync makes it, its answer never reaching the sync.
		const thing = await w.t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const input = { server: box, organization, name: "Build box" };
			const by = { kind: "person", person: w.owner.person } as const;
			return (
				await makeThing(things, RadiusMachine, { workspace: w.pi, name: "Build box", input, by, key: box }, ctx)
			).thing;
		}, context);
		assert.equal(await eventually(() => inPiOf(box)), "made", "the sync knows the machine from its `made`");
		w.radius.machines.splice(0, 1);
		await w.managing((account, ctx) => account.setSync({ on: true }, ctx));
		await w.sync();
		await assertGone(thing);
	});

	it("follows a rename at Radius, unless the thing was renamed in Pi since", async () => {
		const laptop = w.radius.add("Laptop");
		const desk = w.radius.add("Desk");
		await w.signIn();
		const named = await w.machineOf(desk);
		await w.ownerAtPi((pi, ctx) => withTicks(pi, "rename")!.renameThing({ thing: named, name: "My desk" }, ctx));
		w.radius.machines[0]!.name = "Old laptop";
		w.radius.machines[1]!.name = "Office desk";
		await w.sync();
		assert.deepEqual(
			await names(),
			[
				["My desk", desk],
				["Old laptop", laptop],
			],
			"a rename at Radius follows unless renamed in Pi",
		);
		w.radius.machines[1]!.name = "Office desk 2";
		await w.sync();
		assert.equal((await names()).find(([, server]) => server === desk)?.[0], "My desk", "renamed in Pi stays");
	});

	it("changes nothing in Pi while signed out: the things stay, Radius isn't asked", async () => {
		const box = w.radius.add("Build box");
		await w.signIn();
		await w.machineOf(box);
		await w.managing((account, ctx) => account.signOut({}, ctx));
		await until(
			await w.t.host.registry(RadiusAccess, context),
			(now) => now === undefined,
			within("signed out", context),
		);
		await w.sync();
		const asked = w.radius.listings();
		w.radius.machines.splice(0, 1);
		w.radius.add("New box");
		await w.sync();
		assert.deepEqual(await names(), [["Build box", box]], "nothing synced while signed out");
		assert.equal(w.radius.listings(), asked, "Radius not asked while signed out");
		assert.deepEqual(await listingUntil(() => true, "the listing"), { kind: "none" });
		assert.deepEqual(await rowsUntil(() => true, "the rows"), [], "no rows while signed out");
	});

	it("changes nothing in Pi with the sync off, keeping what it made; on again, it syncs at once", async () => {
		const box = w.radius.add("Build box");
		await w.signIn();
		await w.machineOf(box);
		await w.managing((account, ctx) => account.setSync({ on: false }, ctx));
		w.radius.machines.splice(0, 1);
		const next = w.radius.add("New box");
		await w.sync();
		assert.deepEqual(await names(), [["Build box", box]], "nothing synced with the sync off");
		assert.equal(await inPiOf(next), "none", "listed, not in Pi");
		await w.managing((account, ctx) => account.setSync({ on: true }, ctx));
		assert.deepEqual(await names(), [["New box", next]], "synced once on");
	});

	it("remembers a machine deleted by hand: not made again until an owner adds it back", async () => {
		const box = w.radius.add("Build box");
		await w.signIn();
		const thing = await w.machineOf(box);
		await w.ownerAtPi((pi, ctx) => withTicks(pi, "move")!.removeThing({ thing }, ctx));
		await rowsUntil((now) => now[0]?.inPi === "deleted", "shown as deleted in Pi");
		await w.sync();
		assert.deepEqual(await names(), [], "a machine deleted by hand stays deleted");
		await w.managing((account, ctx) => account.addMachine({ server: box }, ctx));
		assert.deepEqual(await names(), [["Build box", box]], "added back");
		assert.equal((await w.inPi())[0]?.thing, thing, "added back under the same id");
		assert.equal(await inPiOf(box), "made");
		await assert.rejects(
			w.managing((account, ctx) => account.addMachine({ server: "00000000-0000-4000-8000-000000000000" }, ctx)),
			(error: { details?: { message?: { key?: string } } }) => error.details?.message?.key === "notListed",
			"only a machine Radius lists now is added",
		);
	});

	it("writes its switch without waiting for the pass it wakes (writeSwitch); setOn waits for it", async () => {
		const box = w.radius.add("Build box");
		await w.signIn();
		await w.machineOf(box);
		const sync = await w.t.host.get(RadiusSync, {}, context);
		await sync.writeSwitch({ on: false }, context);
		assert.equal(sync.on.value, false);
		const next = w.radius.add("New box");
		// The pass the switch wakes hangs on its listing: the write answers all the same.
		const release = w.radius.holdListing();
		const asked = w.radius.listings();
		await sync.writeSwitch({ on: true }, context);
		assert.equal(sync.on.value, true, "written");
		await eventually(async () => assert.equal(w.radius.listings(), asked + 1, "the woken pass asked"));
		let answered = false;
		const waited = sync.setOn({ on: true }, context).then(() => {
			answered = true;
		});
		// Another store-only write answers while setOn still waits behind the held pass.
		await sync.writeSwitch({ on: true }, context);
		assert.equal(answered, false, "setOn waits for a pass");
		release();
		await waited;
		assert.deepEqual(
			await names(),
			[
				["Build box", box],
				["New box", next],
			],
			"both passes ran",
		);
	});

	it("syncs right after an enrollment", async () => {
		await w.signIn();
		await w.sync();
		const box = w.radius.add("Enrolled box");
		await w.managing((account, ctx) => account.enroll({}, ctx));
		assert.deepEqual(await names(), [["Enrolled box", box]], "made by the enrollment's sync");
	});

	it("deletes none of the machines of the organization signed in before", async () => {
		const box = w.radius.add("Build box");
		await w.signIn();
		await w.machineOf(box);
		const first = (await w.t.host.registry(RadiusAccess, context)).value;
		w.radius.oauth.organization = "org-2";
		w.radius.machines.splice(0, 1);
		const commands = (await w.t.host.registry(ServerCommands, context)).value;
		await commands.get("radius-login")?.run(context);
		await until(
			await w.t.host.registry(RadiusAccess, context),
			(now) => now !== undefined && now !== first,
			within("signed in to org-2", context),
		);
		await w.sync();
		assert.deepEqual(await names(), [["Build box", box]], "another organization's machine stays");
	});

	it("shows none of the account before's machines once signed in again, not even when its listing answers late", async () => {
		w.radius.add("Build box");
		await w.signIn();
		await rowsUntil((now) => now.length === 1, "the first account's machine shown");
		const first = (await w.t.host.registry(RadiusAccess, context)).value;
		// A pass whose listing is still out when the Pi signs in again, to another organization that lists none.
		const release = w.radius.holdListing();
		const asked = w.radius.listings();
		const passing = w.sync();
		await eventually(async () => assert.equal(w.radius.listings(), asked + 1, "the held listing asked"));
		w.radius.machines.splice(0, 1);
		w.radius.oauth.organization = "org-2";
		const commands = (await w.t.host.registry(ServerCommands, context)).value;
		await commands.get("radius-login")?.run(context);
		await until(
			await w.t.host.registry(RadiusAccess, context),
			(now) => now !== undefined && now !== first,
			within("signed in to org-2", context),
		);
		assert.deepEqual(
			await listingUntil((now) => now.kind === "none", "the listing before gone"),
			{ kind: "none" },
			"the first account's listing goes with its access",
		);
		assert.deepEqual(await rowsUntil(() => true, "the rows now"), [], "no machine of the first account");
		// Its late answer is the first account's: kept nowhere.
		release();
		await passing;
		assert.deepEqual(await rowsUntil(() => true, "the rows after the late answer"), [], "the late answer not shown");
		await w.sync();
		assert.deepEqual(await listingUntil((now) => now.kind === "listed", "listed again"), { kind: "listed" });
		assert.deepEqual(await rowsUntil(() => true, "the second account's rows"), []);
	});
});

describe("a lock on the Radius account", () => {
	let admin: string;
	beforeEach(async () => {
		admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-radius-admin-")));
		w = await radiusWorld({ leaveOut, admin: { folder: admin } });
	});
	afterEach(async () => {
		await w?.close();
		await rm(admin, { recursive: true, force: true });
	});

	it("keeps Pi from following the listing while it can't be applied; once in force, the sync makes what is listed", async () => {
		await w.signIn();
		await w.sync();
		const lock = (value: object) =>
			writeFile(join(admin, "pi.json"), JSON.stringify({ kinds: { [RadiusAccount.name]: { value, lock: true } } }), {
				mode: 0o600,
			});
		await lock({ sync: "yes" });
		await heldClosedOn(w.t.host, RadiusAccount.name, "held closed");
		const box = w.radius.add("New box");
		await w.sync();
		assert.deepEqual(await names(), [], "nothing synced while the lock is held closed");
		await lock({ sync: true });
		await lockedOn(w.t.host, RadiusAccount.name, "in force");
		await eventually(names, (now) => now.length === 1);
		assert.deepEqual(await names(), [["New box", box]]);
	});
});

describe("a pass a lock closes the effects of", () => {
	// Where a case holds the pass: a read before the second make, the removal's going, the first make's check.
	for (const pause of [
		"the second make's owner",
		"the removal's going",
		"the first make's check, reopened off",
	] as const) {
		it(`stops at ${pause}: no change after the effects closed, none resumed once they open with the sync off`, async () => {
			const open = { value: true };
			const changed: string[] = [];
			const arrived = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const ended = new AbortController();
			const old = "00000000-0000-4000-8000-000000000003";
			const removing = pause === "the removal's going";
			const existing = {
				organization: "org-1",
				name: "Old",
				place: { kind: "made" as const, thing: ids.thing("old", RadiusMachine) },
			};
			const value: { on: boolean; machines: Record<string, typeof existing | { place: { kind: string } }> } = {
				on: true,
				machines: removing ? { [old]: existing } : {},
			};
			const hold = async () => {
				arrived.resolve();
				await release.promise;
			};
			let owners = 0;
			// Stand-ins for just the members a pass uses.
			const parts = {
				open,
				passMs: 60_000,
				thisDevice: async () => null,
				access: { value: { organization: "org-1" } },
				api: {
					list: async () =>
						(removing ? ["First"] : ["First", "Second"]).map((name, i) => ({
							name,
							server: `00000000-0000-4000-8000-00000000000${i + 1}`,
							status: "online",
							lastSeenAt: "",
						})),
				},
				listing: { set() {} },
				synced: {
					value,
					change: async (change: (draft: typeof value) => void) => {
						change(value);
						if (removing && value.machines[old]?.place.kind === "going") await hold();
					},
				},
				things: {
					pi: async () => ids.workspace("pi"),
					owner: async () => {
						if (pause === "the second make's owner" && ++owners === 2) await hold();
						return ids.person("owner");
					},
					make: async ({ name }: { name: string }) => {
						changed.push(`make ${name}`);
						return { thing: ids.thing(name, RadiusMachine) };
					},
					remove: async () => void changed.push("remove Old"),
					nameOf: async () => {
						if (pause === "the first make's check, reopened off") await hold();
						return "machine";
					},
				},
			} as unknown as SyncParts;
			const sync = new MachineSync(parts);
			// The sync reads only the context's abort signal and hands it to its parts.
			const running = sync.run(withAbortSignal(ended.signal, context) as Ctx<PiRoamPrincipal>);
			try {
				await arrived.promise;
				open.value = false;
				if (pause === "the first make's check, reopened off") {
					value.on = false;
					open.value = true;
				}
				const done = sync.wake();
				release.resolve();
				await done;
				assert.deepEqual(changed, ["make First"], "nothing changed after the effects closed");
				if (removing) assert.equal(value.machines[old]?.place.kind, "made", "the removal's entry put back");
			} finally {
				release.resolve();
				ended.abort();
				await running.catch(() => {});
			}
		});
	}
});

describe("a removal a lock stops", () => {
	it("puts back only its own going: a hand deletion told while the going was written stands", async () => {
		const open = { value: true };
		const arrived = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const ended = new AbortController();
		const server = "00000000-0000-4000-8000-000000000003";
		const thing = ids.thing("old", RadiusMachine);
		const value: { on: boolean; machines: Record<string, { organization: string; name: string; place: object }> } = {
			on: true,
			machines: { [server]: { organization: "org-1", name: "Old", place: { kind: "made", thing } } },
		};
		// The document's writes one after another, each held until the case lets them go.
		const writes = new Queue();
		const kinds: string[] = [];
		// Stand-ins for just the members a pass uses: the machine is gone from Radius's listing.
		const parts = {
			open,
			passMs: 60_000,
			thisDevice: async () => null,
			access: { value: { organization: "org-1" } },
			api: { list: async () => [] },
			listing: { set() {} },
			synced: {
				value,
				change: (change: (draft: typeof value) => void) =>
					writes.run(async () => {
						arrived.resolve();
						await release.promise;
						change(value);
						kinds.push((value.machines[server]?.place as { kind?: string } | undefined)?.kind ?? "none");
					}),
			},
			things: { remove: async () => void kinds.push("removed by the sync") },
		} as unknown as SyncParts;
		const sync = new MachineSync(parts);
		// The sync reads only the context's abort signal and hands it to its parts.
		const ctx = withAbortSignal(ended.signal, context) as Ctx<PiRoamPrincipal>;
		const running = sync.run(ctx);
		try {
			await arrived.promise;
			// Deleted by hand meanwhile: its kind's `deleted` tells the sync outside the pass.
			const deleted = sync.gone(thing, server, ctx);
			open.value = false;
			const done = sync.wake();
			release.resolve();
			await Promise.all([deleted, done]);
			assert.equal(
				(value.machines[server]?.place as { kind?: string } | undefined)?.kind,
				"deleted",
				"the hand deletion stands",
			);
			assert.ok(!kinds.includes("removed by the sync"), "nothing removed after the effects closed");
		} finally {
			release.resolve();
			ended.abort();
			await running.catch(() => {});
		}
	});
});

describe("the wait between passes", () => {
	const SHORT_PASS_MS = 50;

	it("passes again once its interval passed, unwoken, not sooner", async () => {
		const account: RadiusAccessValue = {
			gateway: "https://radius.test",
			principal: "owner",
			organization: "org-1",
			token: async () => "token",
		};
		const server = "00000000-0000-4000-8000-000000000001";
		const name = "Build box";
		const pi = ids.workspace("pi");
		const owner = ids.person("owner");
		const thing = ids.thing("box", RadiusMachine);
		const value = { on: true, machines: {} };
		const lists: number[] = [];
		const makes: unknown[] = [];
		const written = Promise.withResolvers<void>();
		const ended = new AbortController();
		// Stand-ins for just the members a pass uses. The real sync follows the list, makes the thing and keeps it.
		const parts = {
			passMs: SHORT_PASS_MS,
			thisDevice: async () => null,
			access: { value: account },
			open: { value: true },
			api: {
				list: async () => {
					lists.push(performance.now());
					return lists.length === 1 ? [] : [{ server, name, status: "online", lastSeenAt: "" }];
				},
			},
			listing: { set() {} },
			synced: {
				value,
				change: async (change: (draft: typeof value) => void) => {
					change(value);
					written.resolve();
				},
			},
			things: {
				pi: async () => pi,
				owner: async () => owner,
				make: async (args: unknown) => {
					makes.push(args);
					return { thing };
				},
				nameOf: async () => name,
			},
		} as unknown as SyncParts;
		// The sync reads only the context's abort signal and hands it to its parts.
		const running = new MachineSync(parts).run(withAbortSignal(ended.signal, context) as Ctx<PiRoamPrincipal>);
		try {
			await written.promise;
		} finally {
			ended.abort();
			await running.catch(() => {});
		}
		assert.equal(lists.length, 2, "made by the second pass");
		const input = { server, name, organization: account.organization };
		const by = { kind: "person", person: owner };
		assert.deepEqual(makes, [{ kind: RadiusMachine.name, key: server, workspace: pi, name, input, by }]);
		assert.deepEqual(value.machines, {
			[server]: { organization: account.organization, name, place: { kind: "made", thing } },
		});
		assert.ok(lists[1] - lists[0] >= SHORT_PASS_MS - 1, `the second pass ${lists[1] - lists[0]} ms after the first`);
	});
});

describe("who may change the machines in Pi", () => {
	eachCase();

	it("is an owner: an Admin who is no owner is refused the switch, adding back and enrolling", async () => {
		const box = w.radius.add("Build box");
		await w.signIn();
		await w.machineOf(box);
		const admin = await person(w.t, { name: "Ada", in: [w.pi], role: "admin" }, context);
		const refused = (error: { code?: string; details?: { message?: { key?: string } } }) =>
			error.code === "forbidden" && error.details?.message?.key === "ownerOnlyMachines";
		await assert.rejects(
			w.managing((account, ctx) => account.setSync({ on: false }, ctx), admin),
			refused,
			"the switch is an owner's",
		);
		await assert.rejects(
			w.managing((account, ctx) => account.addMachine({ server: box }, ctx), admin),
			refused,
			"adding back is an owner's",
		);
		await assert.rejects(
			w.managing((account, ctx) => account.enroll({}, ctx), admin),
			refused,
			"enrolling a machine at Radius is an owner's",
		);
		assert.equal(await w.managing(async (account) => account.sync.value, admin), true, "an Admin reads the switch");
	});

	it("shows the machines to Manage only: an Editor and a session's agents are denied, an Admin's taken away while held", async () => {
		await w.signIn();
		const ed = await person(w.t, { name: "Ed", in: [w.pi] }, context);
		const session = ids.session("s1");
		await w.workspace(session);
		for (const principal of [ed, { kind: "worker", session } as const]) {
			await assert.rejects(
				w.managing(async (account) => account.machines.value, principal),
				`${principal.kind} has no Manage on the Radius thing`,
			);
		}
		const admin = await person(w.t, { name: "Ada", in: [w.pi], role: "admin" }, context);
		await w.managing(async (account, ctx) => {
			await w.role(w.pi, { kind: "person", person: admin.person }, "editor");
			await until(
				account.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("Manage taken away", ctx),
			);
		}, admin);
	});
});

let standIn: PiEnvStandIn;

/** A Radius world on a fresh stand-in daemon, its server started by app `app` (none: the command line). */
async function agentWorld(app: { readonly id: string; readonly name: string } | undefined): Promise<void> {
	standIn = await piEnvStandIn({
		status: NOT_ENROLLED,
		version: "1.9.0",
		notes: [],
		unregisterFails: false,
		enrollAs: null,
	});
	// The device agent reads both at the server's start.
	process.env.PI_ROAM_PI_ENV_DAEMONS = standIn.bin;
	if (app !== undefined) {
		process.env.PI_ROAM_APP_ID = app.id;
		process.env.PI_ROAM_APP_NAME = app.name;
	}
	w = await radiusWorld({ leaveOut });
}

/** Closes `agentWorld`'s world; the server reported no error. */
async function closeAgentWorld(): Promise<void> {
	const errors = [...(w?.t.errors ?? [])];
	try {
		await w?.close();
	} finally {
		delete process.env.PI_ROAM_PI_ENV_DAEMONS;
		delete process.env.PI_ROAM_APP_ID;
		delete process.env.PI_ROAM_APP_NAME;
		await standIn.close();
	}
	assert.deepEqual(errors, []);
}

const NO_AGENT = process.platform === "win32" ? "no agent on Windows" : false;

describe("This device's own agent", { skip: NO_AGENT }, () => {
	beforeEach(() => agentWorld(undefined));
	afterEach(closeAgentWorld);

	/** The stand-in's agent enrolled as Radius machine `server` with the Pi's sign-in `access`, installed by hand. */
	async function enrolled(server: string, access: RadiusAccessValue): Promise<void> {
		const state = await standIn.state();
		await standIn.set({
			...state,
			status: {
				...NOT_ENROLLED,
				enrolled: true,
				serverId: server,
				organizationId: access.organization,
				principalId: access.principal,
				gateway: access.gateway,
				name: "studio",
				service: { kind: "launchd", name: "dev.pi.env", state: "running" },
				relay: { relay: "connected", pid: 1, serverId: server, updatedAt: "2026-12-18T10:00:00Z" },
			},
		});
	}

	it("makes no Radius machine of it and lists it as This device", async () => {
		const studio = w.radius.add("studio");
		const box = w.radius.add("Build box");
		await enrolled(studio, await w.signIn());
		await w.sync();
		assert.deepEqual(await names(), [["Build box", box]], "only the other machine in Pi");
		assert.equal(await inPiOf(studio), "thisDevice");
		assert.equal((await w.managing(async (account) => account.device.value)).kind, "on", "adopted: shown on");
	});

	it("deletes the Radius machine made of it before the agent was known, forgetting it", async () => {
		const studio = w.radius.add("studio");
		const access = await w.signIn();
		const thing = await w.machineOf(studio);
		await enrolled(studio, access);
		await w.sync();
		await assertGone(thing);
		assert.deepEqual(await names(), []);
		assert.equal(await inPiOf(studio), "thisDevice");
		await standIn.set({ ...(await standIn.state()), status: NOT_ENROLLED });
		await w.sync();
		assert.equal(
			await eventually(() => w.machineOf(studio)),
			thing,
			"a machine again once no agent is This device's",
		);
	});

	it("is added to Radius by an owner through the Radius thing, and the listing then marks it", async () => {
		const access = await w.signIn();
		const studio = w.radius.add("studio");
		await standIn.set({
			...(await standIn.state()),
			enrollAs: { serverId: studio, organizationId: access.organization, principalId: access.principal },
		});
		const admin = await person(w.t, { name: "Ada", in: [w.pi], role: "admin" }, context);
		await assert.rejects(
			w.managing((account, ctx) => account.setDevice({ on: true }, ctx), admin),
			(error: { code?: string; details?: { message?: { key?: string } } }) =>
				error.code === "forbidden" && error.details?.message?.key === "ownerOnlyDevice",
			"an Admin who is no owner is refused",
		);
		await w.managing((account, ctx) => account.setDevice({ on: true }, ctx));
		assert.equal(w.radius.enrollments.length, 1, "a fresh code of the Pi's account");
		const install = (await standIn.calls()).find((call) => call.args[0] === "install");
		assert.equal(install?.stdin, "code-1", "the code on stdin");
		assert.ok(install?.args.includes(access.gateway), "the Pi's gateway");
		assert.equal((await w.managing(async (account) => account.device.value)).kind, "on");
		assert.equal(await inPiOf(studio), "thisDevice");
		assert.deepEqual(await names(), []);
		await w.managing((account, ctx) => account.setDevice({ on: false }, ctx));
		assert.equal((await standIn.state()).status.enrolled, false, "uninstalled");
		assert.equal((await w.managing(async (account) => account.device.value)).kind, "off");
	});
});

describe("the app that started the server", () => {
	it("is a plain error at the start when only its id or only its name is given", async () => {
		for (const [variable, value] of [
			["PI_ROAM_APP_ID", "com.earendil.pi-roam.dev"],
			["PI_ROAM_APP_NAME", "Pi Roam Dev"],
		] as const) {
			process.env[variable] = value;
			const world = await radiusWorld({ leaveOut });
			try {
				assert.deepEqual(
					world.t.errors.flatMap((error) => (error.kind === "plugin_failed" ? error.lines : [])),
					['plugin "radius": radius: a server an app starts needs both PI_ROAM_APP_ID and PI_ROAM_APP_NAME'],
					variable,
				);
			} finally {
				await world.close();
				delete process.env[variable];
			}
		}
	});
});

describe("This device's own agent on a server an app started", { skip: NO_AGENT }, () => {
	const APP = "com.earendil.pi-roam.dev";
	const MANAGED = ["--managed-by", `app:${APP}`, "--service-name", `${APP}.pi-env-agent`];
	beforeEach(() => agentWorld({ id: APP, name: "Pi Roam Dev" }));
	afterEach(closeAgentWorld);

	it("is added as the app's, and one the pi-roam command manages is handed to the app on an owner's word", async () => {
		const access = await w.signIn();
		const studio = w.radius.add("studio");
		await standIn.set({
			...(await standIn.state()),
			enrollAs: { serverId: studio, organizationId: access.organization, principalId: access.principal },
		});
		await w.managing((account, ctx) => account.setDevice({ on: true }, ctx));
		const enrolling = (await standIn.calls()).find((call) => call.args[0] === "install");
		assert.deepEqual(enrolling?.args.slice(4, 8), MANAGED, "enrolled as the app's");
		// The pi-roam command took it back meanwhile.
		const state = await standIn.state();
		await standIn.set({ ...state, status: { ...state.status, managedBy: "pi-roam" } });
		await w.sync();
		const device = await w.managing(async (account) => account.device.value);
		assert.deepEqual(device.kind === "on" ? device.manager : device.kind, {
			kind: "other",
			by: { kind: "command" },
			handOver: { name: "Pi Roam Dev" },
		});
		const admin = await person(w.t, { name: "Ada", in: [w.pi], role: "admin" }, context);
		await assert.rejects(
			w.managing((account, ctx) => account.manageDevice({}, ctx), admin),
			(error: { code?: string }) => error.code === "forbidden",
			"an Admin who is no owner is refused",
		);
		await w.managing((account, ctx) => account.manageDevice({}, ctx));
		const installs = (await standIn.calls()).filter((call) => call.args[0] === "install");
		assert.deepEqual(
			installs.at(-1),
			{ args: ["install", ...MANAGED, "--take-over"], stdin: "" },
			"taken over, no code",
		);
		assert.equal(w.radius.enrollments.length, 1, "no new code");
	});

	it("serves a holder of the Radius thing's version 1 the agent without its judgement", async () => {
		const access = await w.signIn();
		const studio = w.radius.add("studio");
		await standIn.set({
			...(await standIn.state()),
			enrollAs: { serverId: studio, organizationId: access.organization, principalId: access.principal },
		});
		await w.managing((account, ctx) => account.setDevice({ on: true }, ctx));
		const device = await w.t.host.root(
			async (ctx) => {
				const one = await ctx.get(OneThing, { kind: RadiusAccount.name });
				const thing = await until(one.thing, (id) => id !== "", within("the Radius thing", ctx));
				const v1 = withTicks(await ctx.get(RadiusAccountV1.contract, { workspace: w.pi, thing }), "manage");
				return v1?.device.value;
			},
			context,
			{ principal: w.owner },
		);
		assert.equal(device?.kind, "on");
		assert.equal(device !== undefined && Object.hasOwn(device, "manager"), false);
	});
});

describe("a reload of the Radius plugin", () => {
	let radius: StandInRadius;

	beforeEach(async () => {
		radius = await startRadius();
		process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
	});

	afterEach(async () => {
		await radius?.close();
		delete process.env.PI_ROAM_RADIUS_GATEWAY;
	});

	it("keeps what the sync knows: a machine deleted by hand stays deleted, a new one is made", async () => {
		const e = await kindE2E(["radius"], context, [], { leaveOut, bases: "installed" });
		try {
			radius.add("Build box");
			await signInRadius(e.t.host, context);
			await syncNow(e.t.host);
			const [made] = await machinesIn(e.t.host, e.pi);
			assert.equal(made?.name, "Build box");
			const { person: owner, name } = await machineOwner(e.t, context);
			await e.t.host.root(
				async (ctx) => {
					const pi = withTicks(await ctx.get(Workspace, { workspace: e.pi }), "move")!;
					await pi.removeThing({ thing: made!.thing }, ctx);
				},
				context,
				{ principal: { kind: "person", person: owner, name } },
			);
			const reloaded = await e.reload("radius");
			assert.equal(reloaded.stopped, undefined, "the reload applied");
			radius.add("New box");
			await syncNow(e.t.host);
			assert.deepEqual(
				(await machinesIn(e.t.host, e.pi)).map((one) => one.name),
				["New box"],
				"the deleted one stays deleted after the reload, the new one is made",
			);
			assert.deepEqual(e.t.errors, []);
		} finally {
			await e.close();
		}
	});
});

/** Asserts thing `thing` is gone from the things layer. */
async function assertGone(thing: ThingId): Promise<void> {
	const row = await w.t.host.root(async (ctx) => {
		const store = await thingsStore(w.t.host, ctx);
		return await store.thing(thing, ctx);
	}, context);
	assert.equal(row, undefined, "the thing is gone");
}
