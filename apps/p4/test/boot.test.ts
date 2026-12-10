// The boot smoke: a Pi launched as `p4` launches it, on a fresh data directory. `p4` prints the owner link; the link's
// page posts its fragment's token to the owner provider, which answers a sign-in token (no cookie set); a client links
// with that token as its link's second subprotocol, as the page does; `Me` answers the owner's person; a notebook made
// by server code in Pi (the boot plugin's command) is readable and writable by the owner.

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
	NotesKind,
	type P4Principal,
	webSocketLink,
	withTicks,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { Me } from "../plugins/things/me.ts";
import { LINK_PROTOCOL, TOKEN_PROTOCOL } from "../src/app.ts";
import { piDirsOn } from "../src/files.ts";
import { COMMAND } from "../src/install.ts";
import { exchange, serverSocket } from "../src/local-socket.ts";
import { envWithHome, temporaryHome } from "./support.ts";

const run = promisify(execFile);

/** The boot plugin (`test/plugins/boot/`): its command makes a notebook in Pi by server code. */
const BOOT = fileURLToPath(new URL("./plugins/boot/", import.meta.url));

it("signs the owner in through the owner link of a fresh Pi, who reads and writes a notebook server code made in Pi", async (t) => {
	const home = await temporaryHome("p4-boot-");
	const env = envWithHome(home);
	const p4 = async (...args: string[]) =>
		(await run(process.execPath, [...COMMAND, ...args], { env, timeout: 60_000 })).stdout;
	const { data: dataDir, config: configDir } = piDirsOn(process.platform, {}, home, "default");
	t.after(async () => {
		await p4("stop", "--wait", "5").catch(() => undefined);
		await rm(home, { recursive: true, force: true });
	});
	await mkdir(configDir, { recursive: true, mode: 0o700 });
	await cp(BOOT, join(configDir, "plugins", "boot"), { recursive: true });

	// `p4` starts the Pi and prints its owner link.
	const started = await p4("--port", "0");
	const printed = /port (\d+)\. Open (http:\/\/127\.0\.0\.1:\d+(\/_p4\/sign-in\/owner\/)#(\S+))$/m.exec(started);
	assert.ok(printed !== null, started);
	const [, port, , path, fragment] = printed;
	const origin = `http://127.0.0.1:${port}`;

	// The link's page (signed out), then its script's post of the fragment's token: a sign-in token, no cookie.
	const page = await fetch(`${origin}${path}`);
	assert.equal(page.status, 200);
	assert.match(await page.text(), /<script nonce=/);
	const posted = await fetch(`${origin}${path}`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ token: fragment }),
	});
	assert.equal(posted.status, 200);
	assert.equal(posted.headers.get("set-cookie"), null);
	const { token } = (await posted.json()) as { token: string };
	// The link is used up.
	const again = await fetch(`${origin}${path}`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ token: fragment }),
	});
	assert.equal(again.status, 403);

	// A notebook made by server code in Pi (Pi's id read from the launched store, see the boot plugin).
	const store = new DatabaseSync(join(dataDir, "server", "store.sqlite"), { readOnly: true });
	const pi = (
		store.prepare(`SELECT workspace FROM "pi.things.store:pi.things.workspaces" WHERE parent = ''`).get() as {
			workspace: string;
		}
	).workspace;
	store.close();
	await writeFile(join(dataDir, "boot-pi"), pi);
	const made = await exchange(serverSocket(dataDir), { kind: "command", name: "boot.notebook" }, 30_000);
	assert.equal(made.kind, "answered", JSON.stringify(made));
	const { notebook } = (made as { answer: { value: { notebook: string } } }).answer.value;

	// The owner links as the page does: the token as the link's second subprotocol.
	const socket = new WebSocket(`ws://127.0.0.1:${port}/chord`, [LINK_PROTOCOL, `${TOKEN_PROTOCOL}${token}`]);
	const client = createHost<P4Principal>({ readyTimeout: 30_000, onError: (error) => console.error("boot:", error) });
	t.after(() => client.close(context));
	client.connect(webSocketLink(socket), { principal: { kind: "server" } }, context);
	await client.load([], context);
	const me = await client.get(Me, {}, context);
	const person = me.me.value;
	assert.equal(person.kind, "person");
	assert.equal(person.kind === "person" && person.owner, true);
	const notes = await client.get(
		NotesKind.contract,
		{ workspace: ids.workspace(pi), thing: ids.thing(notebook) },
		context,
	);
	const write = withTicks(notes, "write");
	const read = withTicks(notes, "read");
	assert.ok(write !== undefined && read !== undefined, JSON.stringify([...notes.granted]));
	await write.add({ text: "booted" }, context);
	assert.deepEqual(
		(await read.page({}, context)).rows.map((note) => note.text),
		["booted"],
	);
});
