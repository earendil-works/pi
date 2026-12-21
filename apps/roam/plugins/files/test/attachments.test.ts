// A file attached to a message (`attachments.ts`, `Files.attach`), on Pi Roam's real server with This device in the
// mode the process's `PI_ROAM_LOCAL_PI_ENV` picks. Pins: the workspace's uploads folder is made in the machine's home
// when missing, and the file lands there through the address `attach` answers; two attachments of one name land as two
// files, each keeping the name after its random prefix; a name too long for the machine is cut, its extension kept;
// Read alone on the machine lands an attachment, a person let in on none of it is refused.

import assert from "node:assert/strict";
import { readdir, readFile, realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { envPathsOn, OneThing } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { person, refused, type TestServer, testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { attachedName } from "../attachments.ts";
import { Files } from "../contract.ts";

let server: TestServer;
/** Pi's workspace. */
let pi: WorkspaceId;
/** This device's thing. */
let device: MachineId;

beforeEach(async () => {
	server = await testServer({}, context);
	await server.host.root(async (ctx) => {
		const things = await thingsStore(server.host, ctx);
		pi = things.pi;
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		device = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
	}, context);
});

afterEach(() => server.close(context));

/** A person put into Pi, with Use on This device there. */
const someone = () => person(server, { name: "Ann", in: [pi] }, context);

/** `who`'s `Files.attach` answer for `name`, called as a real sign-in of theirs (the address uses it). */
async function attached(
	who: PiRoamPrincipal & { kind: "person" },
	name: string,
): Promise<{ url: string; path: string }> {
	return server.host.root(async (ctx) => {
		const issued = await (await ctx.get(SignIns, {})).issue(
			{ person: who.person, name: who.name, provider: "test", subject: who.person, label: "test", kind: "browser" },
			ctx,
		);
		return server.host.root(
			async (mine) => (await mine.get(Files, { workspace: pi, machine: device })).attach({ name }, mine),
			ctx,
			{ principal: { ...who, signIn: issued.signIn } },
		);
	}, context);
}

/** A PUT of `body` to `path`; its status. */
async function put(path: string, body: string): Promise<number> {
	const response = await fetch(`http://127.0.0.1:${server.port}${path}`, { method: "PUT", body });
	await response.arrayBuffer();
	return response.status;
}

/** The workspace's folder in This device's uploads folder, as the server's home places it. */
const uploads = async () => join(envPathsOn(process.platform, {}, await realpath(server.home)).uploads, pi);

describe("an attachment", () => {
	it("lands in the workspace's uploads folder, made when missing", async () => {
		const { url, path } = await attached(await someone(), "shot.png");
		assert.equal(dirname(path), await uploads(), "the uploads folder of the workspace, in the machine's home");
		assert.match(basename(path), /^[0-9a-f]{8}-shot\.png$/, "a random prefix before the person's name");
		assert.equal(await put(url, "png bytes"), 200);
		assert.equal(await readFile(path, "utf8"), "png bytes", "the file landed whole there");
	});

	it("of one name twice lands as two files", async () => {
		const ann = await someone();
		const first = await attached(ann, "image.png");
		const second = await attached(ann, "image.png");
		assert.notEqual(first.path, second.path);
		assert.equal(await put(first.url, "one"), 200);
		assert.equal(await put(second.url, "two"), 200);
		const names = await readdir(await uploads());
		assert.equal(names.length, 2, "both landed");
		assert.ok(names.every((name) => name.endsWith("-image.png")));
		assert.equal(await readFile(first.path, "utf8"), "one");
		assert.equal(await readFile(second.path, "utf8"), "two");
	});

	it("lands for a person with Read alone on the machine, and is refused one let in on none of it", async () => {
		const ann = await someone();
		const onMachine = (role: "viewer" | "none") =>
			server.host.root(async (ctx) => {
				const things = await thingsStore(server.host, ctx);
				const party = { kind: "person", person: ann.person } as const;
				await things.setRole({ workspace: pi, thing: device, party, role, source: BY, by: BY }, ctx);
			}, context);
		await onMachine("viewer");
		assert.match((await attached(ann, "a.txt")).path, /a\.txt$/, "a message's attachment lands with Read");
		await onMachine("none");
		await refused(attached(ann, "b.txt"));
	});
});

describe("an attachment's name", () => {
	it("is the prefix and the person's name", () => {
		assert.equal(attachedName("crash.log", "3fa9c21b"), "3fa9c21b-crash.log");
	});

	it("is cut to the machine's longest, its extension kept, never inside a character", () => {
		const long = `${"ü".repeat(200)}.png`;
		const name = attachedName(long, "3fa9c21b");
		assert.ok(new TextEncoder().encode(name).length <= 255, "at most 255 bytes");
		assert.ok(name.startsWith("3fa9c21b-ü"));
		assert.ok(name.endsWith("ü.png"), "the extension kept after whole characters");
	});

	it("is cut from its end when its extension alone is too long", () => {
		const name = attachedName(`a.${"x".repeat(300)}`, "3fa9c21b");
		assert.equal(new TextEncoder().encode(name).length, 255);
		assert.ok(name.startsWith("3fa9c21b-a.xxx"));
	});
});
