// The Radius plugin's commands for the desktop apps (`commands.ts`, `radius-api.ts`) on Pi Roam's real server signed in
// through the real plugin to a stand-in Radius (`radius-world.ts`): `radius-pis` lists the owner's own Pis in the
// sign-in's organization (never a machine or an own Pi of another organization) and the Pis other people share with
// the owner in any organization, each with its name, status and whether its page speaks the host bridge, a shared one
// with `shared` and its organization; a person without Pi of their own gets the shared ones alone, and `notEnabled`
// while none is shared with them; an answer of another shape fails without showing the bearer. `radius-open` gives
// the grant Radius mints for an address of the owner's Pi, and of a Pi shared with them in the organization the
// arguments name (the sign-in's own when they name none), `notFound` for any other Pi (an own one too, for a person
// without Pi of their own), and refuses arguments that name no Pi, no address of its page or no organization before
// asking Radius. Both answer `signedOut` while the Pi isn't signed in. `radius-status` names the address of the
// Radius thing's Settings face (its server id and name are `remote.test.ts`'s).
//
// One server for the file: each case signs in or out itself and sets the stand-in's Pis, its feature and its grants
// anew, which is all the cases share.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonValue, uuidv7 } from "@earendil-works/pi-roam/v1";
import { OneThing, ServerCommands } from "@earendil-works/pi-roam/v1/server";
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
	it("lists the owner's own Pis in the sign-in's organization and the Pis shared with them in any, with name, status and the host bridge", async () => {
		const online = uuidv7();
		const offline = uuidv7();
		const bobs = uuidv7();
		const betas = uuidv7();
		w.radius.pis.push(
			{ serverId: online, name: "Ann's Mac", status: "online", bridge: "pi-host" },
			{ serverId: offline, status: "offline" },
			{ serverId: bobs, name: "Bob's Pi", status: "online", shared: true, bridge: "pi-host" },
			{ serverId: uuidv7(), name: "Other org", status: "online", organization: "org-2" },
			{ serverId: betas, status: "offline", shared: true, organization: "org-2", organizationName: "Beta" },
			{ serverId: "not-a-server-id", name: "Broken", status: "online" },
		);
		assert.deepEqual(await run("radius-pis"), {
			kind: "pis",
			gateway: w.radius.gateway,
			organization: { id: ORGANIZATION, name: "Acme" },
			pis: [
				{ server: online, name: "Ann's Mac", status: "online", hostBridge: true },
				{ server: offline, status: "offline", hostBridge: false },
				{
					server: bobs,
					name: "Bob's Pi",
					status: "online",
					hostBridge: true,
					shared: true,
					organization: { id: ORGANIZATION, name: "Org" },
				},
				{
					server: betas,
					status: "offline",
					hostBridge: false,
					shared: true,
					organization: { id: "org-2", name: "Beta" },
				},
			],
		});
	});

	it("lists a person without Pi of their own the Pis shared with them alone, and says notEnabled while none is", async () => {
		w.radius.piShell = false;
		w.radius.pis.push({ serverId: uuidv7(), name: "Ann's Mac", status: "online", bridge: "pi-host" });
		assert.deepEqual(await run("radius-pis"), { kind: "notEnabled" });
		const bobs = uuidv7();
		w.radius.pis.push({ serverId: bobs, name: "Bob's Pi", status: "offline", shared: true });
		assert.deepEqual(await run("radius-pis"), {
			kind: "pis",
			gateway: w.radius.gateway,
			organization: { id: ORGANIZATION, name: "Acme" },
			pis: [
				{
					server: bobs,
					name: "Bob's Pi",
					status: "offline",
					hostBridge: false,
					shared: true,
					organization: { id: ORGANIZATION, name: "Org" },
				},
			],
		});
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

	it("gives the grant for a Pi shared with the owner in the organization the arguments name", async () => {
		const shared = uuidv7();
		w.radius.pis.push({ serverId: shared, status: "online", shared: true, organization: "org-2" });
		assert.deepEqual(await run("radius-open", { server: shared, path: "/", organization: "org-2" }), {
			kind: "grant",
			url: `${w.radius.gateway}/__grant?token=grant-1&path=/`,
		});
		assert.deepEqual(await run("radius-open", { server: shared, path: "/" }), { kind: "notFound" });
		assert.deepEqual(
			w.radius.opens.map(({ organization }) => organization),
			["org-2", ORGANIZATION],
			"named, else the sign-in's own",
		);
	});

	it("answers notFound for a Pi the owner may not open", async () => {
		const elsewhere = uuidv7();
		w.radius.pis.push({ serverId: elsewhere, status: "online", organization: "org-2" });
		assert.deepEqual(await run("radius-open", { server: elsewhere, path: "/" }), { kind: "notFound" });
		assert.deepEqual(await run("radius-open", { server: uuidv7(), path: "/" }), { kind: "notFound" });
	});

	it("opens only the Pis shared with a person without Pi of their own", async () => {
		w.radius.piShell = false;
		const own = uuidv7();
		const shared = uuidv7();
		w.radius.pis.push({ serverId: own, status: "online" }, { serverId: shared, status: "online", shared: true });
		assert.deepEqual(await run("radius-open", { server: own, path: "/" }), { kind: "notFound" });
		assert.equal(
			((await run("radius-open", { server: shared, path: "/", organization: ORGANIZATION })) as { kind: string })
				.kind,
			"grant",
		);
	});

	it("refuses arguments that name no Pi or no address of its page, before asking Radius", async () => {
		const server = uuidv7();
		const refused: (JsonValue | undefined)[] = [
			undefined,
			{ server: "not-a-server-id", path: "/" },
			{ server, path: "//elsewhere.example/" },
			{ server, path: "relative" },
			{ server },
			{ server, path: "/", organization: "" },
			{ server, path: "/", organization: 5 },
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
