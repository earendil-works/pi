// The public address on a test server (one server for the file: each case uses host names of its own and asserts only
// those): one seeded in Pi; a Viewer of Pi reads its host names and can't change them, its Admin (the owner) does; a
// change removes, then adds at the end, the others kept, and two changes at once both hold; a name no browser sends in
// `Host` (`:443`, a port past 65535) and more than `HOSTS_MAX` names are refused with nothing written; the HTTP server answers a request for a name only while it is listed;
// `others` names what another plugin allows; and the first name listed is the Pi's public address (`PublicAddresses`,
// as https), none while none is listed.

import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	isChordError,
	type PiRoamPrincipal,
	until,
	type WithTicks,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Http, OneThing, PublicAddresses } from "@earendil-works/pi-roam/v1/server";
import { owner, person, type TestServer, testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { HOSTS_MAX, type PublicAddressId, PublicAddressKind } from "../contract.ts";

/** A test plugin allowing `other.example`. */
const OTHER_HOST = fileURLToPath(new URL("../../../test/plugins/other-host/", import.meta.url));

let t: TestServer;
let pi: WorkspaceId;
let address: PublicAddressId;
let admin: PiRoamPrincipal;

before(async () => {
	t = await testServer({ plugins: [OTHER_HOST] }, context);
	pi = (await thingsStore(t.host, context)).pi;
	admin = await owner(t, context);
	const one = await t.host.get(OneThing, { kind: PublicAddressKind.name }, context);
	try {
		const thing = await until(one.thing, (made) => made !== "", within("the public address", context));
		address = idOf(PublicAddressKind, { thing, kind: PublicAddressKind.name })!;
	} finally {
		one.release();
	}
});

after(() => t?.close(context));

/** The public address held as `principal`, with Edit, for `fn`; rejects without it. */
function editing<T>(
	principal: PiRoamPrincipal,
	fn: (edit: WithTicks<typeof PublicAddressKind.contract, ["edit"]>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return t.host.root(
		async (ctx) => {
			const held = await ctx.get(PublicAddressKind.contract, { workspace: pi, thing: address });
			const edit = withTicks(held, "edit");
			if (edit === undefined) throw new Error("server test: the public address held without Edit");
			return fn(edit, ctx);
		},
		context,
		{ principal },
	);
}

/** The status of a request for `/` with `Host: host`. */
function statusFor(host: string): Promise<number> {
	return new Promise((resolve, reject) => {
		const sent = request({ host: "127.0.0.1", port: t.port, path: "/", headers: { host } }, (answer) => {
			answer.resume();
			resolve(answer.statusCode ?? 0);
		});
		sent.on("error", reject);
		sent.end();
	});
}

describe("who reads and changes it", () => {
	it("lets a Viewer of Pi read the host names, and only its Admin change them", async () => {
		const vera = await person(t, { name: "Vera", in: [pi], role: "viewer" }, context);
		const hosts = await t.host.root(
			async (ctx) => {
				const held = await ctx.get(PublicAddressKind.contract, { workspace: pi, thing: address });
				assert.equal(withTicks(held, "edit"), undefined, "no Edit for a Viewer");
				return withTicks(held, "read")?.hosts.value;
			},
			context,
			{ principal: vera },
		);
		assert.ok(Array.isArray(hosts), "a Viewer reads the host names");
		const changed = await editing(admin, (edit, ctx) => edit.change({ add: ["who.example"] }, ctx));
		assert.ok(changed.includes("who.example"), "the owner changes them");
	});
});

describe("a change", () => {
	it("removes, then adds at the end, the others kept; two changes at once both hold", async () => {
		await editing(admin, (edit, ctx) => edit.change({ add: ["a.example", "b.example"] }, ctx));
		const after = await editing(admin, (edit, ctx) =>
			Promise.all([
				edit.change({ remove: ["a.example"], add: ["c.example"] }, ctx),
				edit.change({ add: ["d.example", "b.example"] }, ctx),
			]).then(() => edit.hosts.value),
		);
		const mine = after.filter((host) => /^[a-d]\.example$/.test(host));
		assert.deepEqual(mine.sort(), ["b.example", "c.example", "d.example"]);
		assert.equal(after.filter((host) => host === "b.example").length, 1, "a name added twice is listed once");
	});

	it("refuses a name no browser sends in `Host` (https's own port, a port past 65535), writing nothing", async () => {
		for (const named of ["port.example:443", "port.example:99999"]) {
			await assert.rejects(
				editing(admin, (edit, ctx) => edit.change({ add: [named] }, ctx)),
				(error) => isChordError(error, "invalid"),
				named,
			);
		}
		const hosts = await editing(admin, (edit, ctx) => edit.change({ add: ["port.example:8443"] }, ctx));
		assert.ok(hosts.includes("port.example:8443"), "another port taken");
		assert.ok(!hosts.some((host) => host === "port.example:443" || host === "port.example:99999"), "nothing written");
	});

	it(`refuses more than ${HOSTS_MAX} host names, writing nothing`, async () => {
		const many = Array.from({ length: HOSTS_MAX + 1 }, (_, at) => `many-${at}.example`);
		await assert.rejects(
			editing(admin, (edit, ctx) => edit.change({ add: many }, ctx)),
			(error) => isChordError(error, "invalid"),
		);
		const hosts = await editing(admin, async (edit) => edit.hosts.value);
		assert.ok(!hosts.some((host) => host.startsWith("many-")), "nothing written");
	});
});

describe("the HTTP admission", () => {
	it("answers a request for a host name only while it is listed", async () => {
		assert.equal(await statusFor("in.example"), 403, "refused before it is added");
		const router = await t.host.registry(Http, context);
		await editing(admin, (edit, ctx) => edit.change({ add: ["in.example"] }, ctx));
		await until(router, (now) => now.hosts.has("in.example"), within("in.example allowed", context));
		assert.notEqual(await statusFor("in.example"), 403, "answered once added");
		await editing(admin, (edit, ctx) => edit.change({ remove: ["in.example"] }, ctx));
		await until(router, (now) => !now.hosts.has("in.example"), within("in.example refused", context));
		assert.equal(await statusFor("in.example"), 403, "refused once removed");
	});

	it("lists what another plugin allows as `others`, never its own", async () => {
		const others = await editing(admin, (edit, ctx) =>
			edit
				.change({ add: ["own.example"] }, ctx)
				.then(() => until(edit.others, (now) => now.includes("other.example"), within("others", ctx))),
		);
		assert.ok(!others.includes("own.example"));
	});
});

describe("the Pi's public address", () => {
	it("is the first host name listed, as https, and none while none is listed", async () => {
		const addresses = await t.host.registry(PublicAddresses, context);
		const listed = await editing(admin, async (edit) => edit.hosts.value);
		await editing(admin, (edit, ctx) =>
			edit.change({ remove: [...listed], add: ["first.example", "next.example"] }, ctx),
		);
		await until(
			addresses,
			(now) => now[0]?.kind === "host" && now[0].origin === "https://first.example",
			within("first.example the address", context),
		);
		assert.deepEqual(addresses.value, [{ kind: "host", origin: "https://first.example" }]);
		await editing(admin, (edit, ctx) => edit.change({ remove: ["first.example"] }, ctx));
		await until(
			addresses,
			(now) => now[0]?.kind === "host" && now[0].origin === "https://next.example",
			within("then next.example", context),
		);
		await editing(admin, (edit, ctx) => edit.change({ remove: ["next.example"] }, ctx));
		await until(addresses, (now) => now.length === 0, within("no address with no name", context));
	});
});
