// The boot smoke: a Pi launched as `pi-roam` launches it, on a fresh data directory. `pi-roam` prints the owner link;
// the link's page posts its fragment's token to the owner provider, which answers a sign-in token (no cookie set); a
// client links with that token as its link's second subprotocol, as the page does; `Me` answers the owner's person; a
// document made by server code in Pi (the boot plugin's command) is readable and writable by the owner. The base's
// routes answer under `/_pi-roam/`, under the old prefix `/_p4/` only its sign-in routes (Radius's shell opens
// `/_p4/sign-in/radius/`), and a sign-out ends the sign-in.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	type PiRoamPrincipal,
	TOKEN_PROTOCOL,
	webSocketLink,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { LINK_PROTOCOL } from "../src/app.ts";
import { COMMAND } from "../src/install.ts";
import { exchange, serverSocket } from "../src/local-socket.ts";
import { Me } from "../src/things/me.ts";
import { envWithHome, piDirsIn, temporaryHome } from "./support.ts";

const run = promisify(execFile);

/** The owner link's route, where the owner link points. */
const OWNER_PATH = "/_pi-roam/sign-in/owner/";

/** The owner link's route under the old prefix, served as every sign-in provider's route is there. */
const OLD_OWNER_PATH = "/_p4/sign-in/owner/";

/** The boot plugin (`test/plugins/boot/`): its command makes a document in Pi by server code. */
const BOOT = fileURLToPath(new URL("./plugins/boot/", import.meta.url));

it("signs the owner in through the owner link of a fresh Pi, who reads and writes a document server code made in Pi", async (t) => {
	const home = await temporaryHome("pi-roam-boot-");
	const env = envWithHome(home);
	const roam = async (...args: string[]) =>
		(await run(process.execPath, [...COMMAND, ...args], { env, timeout: 60_000 })).stdout;
	const { data: dataDir, config: configDir } = piDirsIn(home);
	t.after(async () => {
		await roam("stop", "--wait", "5").catch(() => undefined);
		await rm(home, { recursive: true, force: true });
	});
	await mkdir(configDir, { recursive: true, mode: 0o700 });
	await cp(BOOT, join(configDir, "plugins", "boot"), { recursive: true });

	// `pi-roam` starts the Pi and prints its owner link.
	const started = await roam("--port", "0");
	const printed = /port (\d+)\. Open http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#(\S+)$/m.exec(started);
	assert.ok(printed !== null, started);
	const [, port, fragment] = printed;
	const origin = `http://127.0.0.1:${port}`;

	// The link's page (signed out), also under the old prefix of the sign-in routes; then the post of the fragment's
	// token to the link's address, as the desktop apps post it: a sign-in token, no cookie.
	for (const at of [OWNER_PATH, OLD_OWNER_PATH]) {
		const page = await fetch(`${origin}${at}`);
		assert.equal(page.status, 200, at);
		assert.match(await page.text(), /<script nonce=/);
	}
	const posted = await fetch(`${origin}${OWNER_PATH}`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ token: fragment }),
	});
	assert.equal(posted.status, 200);
	assert.equal(posted.headers.get("set-cookie"), null);
	const { token } = (await posted.json()) as { token: string };
	// The link is used up, under the old prefix too.
	const again = await fetch(`${origin}${OLD_OWNER_PATH}`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ token: fragment }),
	});
	assert.equal(again.status, 403);
	// The base's other routes under `/_pi-roam/` only: the sign-in check, the invite page and its files. Under `/_p4/`
	// a GET gets the page, as any path no route serves (the sign-in check refuses no token there), and a post nothing.
	for (const at of ["signed-in", "invite/", "invite/link.css", "invite/tokens.css"]) {
		const headers = { authorization: `Bearer ${token}` };
		assert.equal((await fetch(`${origin}/_pi-roam/${at}`, { headers })).status, 200, at);
	}
	const refused = { authorization: "Bearer never-given" };
	assert.equal((await fetch(`${origin}/_pi-roam/signed-in`, { headers: refused })).status, 401);
	const old = await fetch(`${origin}/_p4/signed-in`, { headers: refused });
	assert.deepEqual([old.status, old.headers.get("content-type")?.startsWith("text/html")], [200, true], "the page");
	for (const at of ["sign-out", "invite/"]) {
		assert.equal((await fetch(`${origin}/_p4/${at}`, { method: "POST", headers: refused })).status, 404, at);
	}

	// A document made by server code in Pi (Pi's id read from the launched store, see the boot plugin).
	const store = new DatabaseSync(join(dataDir, "server", "store.sqlite"), { readOnly: true });
	const pi = (
		store.prepare(`SELECT workspace FROM "pi.things.store:pi.things.workspaces" WHERE parent = ''`).get() as {
			workspace: string;
		}
	).workspace;
	store.close();
	await writeFile(join(dataDir, "boot-pi"), pi);
	const made = await exchange(serverSocket(dataDir), { kind: "command", name: "boot.document" }, 30_000);
	assert.equal(made.kind, "answered", JSON.stringify(made));
	const { document } = (made as { answer: { value: { document: string } } }).answer.value;

	// The owner links as the page does: the token as the link's second subprotocol.
	const socket = new WebSocket(`ws://127.0.0.1:${port}/chord`, [LINK_PROTOCOL, `${TOKEN_PROTOCOL}${token}`]);
	const client = createHost<PiRoamPrincipal>({
		readyTimeout: 30_000,
		onError: (error) => console.error("boot:", error),
	});
	t.after(() => client.close(context));
	client.connect(webSocketLink(socket), { principal: { kind: "server" } }, context);
	await client.load([], context);
	const me = await client.get(Me, {}, context);
	const person = me.me.value;
	assert.equal(person.kind, "person");
	assert.equal(person.kind === "person" && person.owner, true);
	const doc = await client.get(
		DocumentKind.contract,
		{ workspace: ids.workspace(pi), thing: ids.thing(document) },
		context,
	);
	const write = withTicks(doc, "write");
	const read = withTicks(doc, "read");
	assert.ok(write !== undefined && read !== undefined, JSON.stringify([...doc.granted]));
	// A make with no Markdown starts with an empty text: the owner's whole write makes it theirs.
	assert.equal((await read.readText({}, context)).markdown, "");
	await write.writeText({ markdown: "booted" }, context);
	assert.equal((await read.readText({}, context)).markdown, "booted");

	// A sign-out ends the sign-in (the client closed first: the sign-out closes its link).
	await client.close(context);
	const out = await fetch(`${origin}/_pi-roam/sign-out`, {
		method: "POST",
		headers: { authorization: `Bearer ${token}` },
	});
	assert.equal(out.status, 204);
	const ended = await fetch(`${origin}/_pi-roam/signed-in`, { headers: { authorization: `Bearer ${token}` } });
	assert.equal(ended.status, 401);
});
