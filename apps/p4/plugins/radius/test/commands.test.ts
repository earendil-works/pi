// The Radius plugin's commands for the desktop apps (`commands.ts`, `radius-api.ts`) on p4's real server signed in
// through the real plugin to a stand-in Radius (`radius-world.ts`): `radius-pis` lists the owner's own Pis in the
// sign-in's organization (never another person's shared one, a machine or a Pi of another organization), each with its
// name, status and whether its page speaks the host bridge; it says when Radius doesn't offer Pi to the person, and an
// answer of another shape fails without showing the bearer. `radius-open` gives the grant Radius mints for an address
// of the owner's Pi, `notFound` for any other Pi, and refuses arguments that name no Pi or no address of its page
// before asking Radius. Both answer `signedOut` while the Pi isn't signed in. `radius-status` names the address of the
// Radius thing's Settings face (its server id and name are `remote.test.ts`'s).
//
// One server for the file: each case signs in or out itself and sets the stand-in's Pis, its feature and its grants
// anew, which is all the cases share.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonValue, uuidv7 } from "@earendil-works/p4/v1";
import { OneThing, ServerCommands } from "@earendil-works/p4/v1/server";
import { ORGANIZATION } from "../../../test/radius-stand-in.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import { RadiusAccess } from "../contract.server.ts";
import { RadiusAccount } from "../contract.ts";
import { BEARER } from "./radius.ts";
import { RADIUS_BUILT_INS, type RadiusWorld, radiusWorld } from "./radius-world.ts";

let w: RadiusWorld;

before(async () => {
	w = await radiusWorld({ leaveOut: onlyBuiltIns(...RADIUS_BUILT_INS) });
});

after(() => w?.close());

beforeEach(async () => {
	w.radius.pis.splice(0);
	w.radius.opens.splice(0);
	w.radius.piShell = true;
	if ((await w.t.host.registry(RadiusAccess, context)).value === undefined) await w.signIn();
});

/** Runs the owner's command `name` with `args`: its answer. */
async function run(name: string, args?: JsonValue): Promise<unknown> {
	return (await w.t.host.registry(ServerCommands, context)).value.get(name)!.run(context, args);
}

/** Signs the Pi out of Radius. */
async function signOut(): Promise<void> {
	await run("radius-logout");
}

describe("radius-pis", () => {
	it("lists the owner's own Pis in the sign-in's organization, with name, status and the host bridge", async () => {
		const online = uuidv7();
		const offline = uuidv7();
		w.radius.pis.push(
			{ serverId: online, name: "Ann's Mac", status: "online", bridge: "pi-host" },
			{ serverId: offline, status: "offline" },
			{ serverId: uuidv7(), name: "Bob's Pi", status: "online", shared: true, bridge: "pi-host" },
			{ serverId: uuidv7(), name: "Other org", status: "online", organization: "org-2" },
			{ serverId: "not-a-server-id", name: "Broken", status: "online" },
		);
		assert.deepEqual(await run("radius-pis"), {
			kind: "pis",
			gateway: w.radius.gateway,
			organization: { id: ORGANIZATION, name: "Acme" },
			pis: [
				{ server: online, name: "Ann's Mac", status: "online", hostBridge: true },
				{ server: offline, status: "offline", hostBridge: false },
			],
		});
	});

	it("says when Radius doesn't offer Pi to the person", async () => {
		w.radius.piShell = false;
		assert.deepEqual(await run("radius-pis"), { kind: "notEnabled" });
	});

	it("fails on an answer of another shape, without showing the bearer", async () => {
		w.radius.breakListing({ servers: [{ serverId: uuidv7(), kind: "pi", status: "sleeping", echo: BEARER }] });
		await assert.rejects(run("radius-pis"), (error: Error) => {
			assert.equal(String(error).includes(BEARER), false, "the bearer is in no failure");
			return true;
		});
	});

	it("answers signedOut while the Pi isn't signed in", async () => {
		await signOut();
		assert.deepEqual(await run("radius-pis"), { kind: "signedOut" });
	});
});

describe("radius-open", () => {
	it("gives the grant Radius mints for an address of the owner's Pi", async () => {
		const server = uuidv7();
		w.radius.pis.push({ serverId: server, status: "online", bridge: "pi-host" });
		assert.deepEqual(await run("radius-open", { server, path: "/_pi-roam/signed-in" }), {
			kind: "grant",
			url: `${w.radius.gateway}/__grant?token=grant-1&path=/_pi-roam/signed-in`,
		});
		assert.deepEqual(w.radius.opens, [{ organization: ORGANIZATION, server, path: "/_pi-roam/signed-in" }]);
	});

	it("answers notFound for a Pi that isn't the owner's", async () => {
		const shared = uuidv7();
		w.radius.pis.push({ serverId: shared, status: "online", shared: true });
		assert.deepEqual(await run("radius-open", { server: shared, path: "/" }), { kind: "notFound" });
		assert.deepEqual(await run("radius-open", { server: uuidv7(), path: "/" }), { kind: "notFound" });
	});

	it("says when Radius doesn't offer Pi to the person", async () => {
		w.radius.piShell = false;
		assert.deepEqual(await run("radius-open", { server: uuidv7(), path: "/" }), { kind: "notEnabled" });
	});

	it("refuses arguments that name no Pi or no address of its page, before asking Radius", async () => {
		const server = uuidv7();
		const refused: (JsonValue | undefined)[] = [
			undefined,
			{ server: "not-a-server-id", path: "/" },
			{ server, path: "//elsewhere.example/" },
			{ server, path: "relative" },
			{ server },
		];
		for (const args of refused) {
			await assert.rejects(run("radius-open", args), { code: "invalid" }, JSON.stringify(args));
		}
		assert.deepEqual(w.radius.opens, [], "Radius was asked nothing");
	});

	it("answers signedOut while the Pi isn't signed in", async () => {
		await signOut();
		assert.deepEqual(await run("radius-open", { server: uuidv7(), path: "/" }), { kind: "signedOut" });
	});
});

describe("radius-status", () => {
	it("names the address of the Radius thing's Settings face", async () => {
		const thing = await w.t.host.root(
			async (ctx) => (await ctx.get(OneThing, { kind: RadiusAccount.name })).thing.value,
			context,
		);
		const status = (await run("radius-status")) as { status: string; settings: string };
		assert.equal(status.status, "signedIn");
		assert.equal(status.settings, `/at/w/${w.pi}/t/${thing}/settings`);
	});
});
