// A real Pi Roam server from the checkout it lies in, for the acceptance run: each chat asked for is a session of its own with the bench's
// chat in it (`chat.ts`, entry by entry the same), and the bench's own script writes on in it (`fake-server.ts`).
// `accept.mjs` copies it into the candidate's `apps/roam/list-bench-accept` and starts it there; `PORT` is where it takes orders:
//   POST /chat {seed, chat, answer, rate, mid, stream, mix, speed}  → { id, path, other }
//   POST /do { id, what: "start" | "stop" | "longer" | "speed", by? } → what the chat is at: { entries, busy }

import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, SIGN_IN_STORAGE, sessionOf } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, TEST_MODEL_PROVIDER, TEST_PLACES, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { homeFolder } from "../test/home-folder.ts";
import { pathTo } from "../test/page-tools.ts";
import { starterOpensWith } from "../test/starter-coding.ts";
import { BY } from "../test/things/kind-server.ts";
import type { Entry } from "./chat.ts";
import { FakeServer } from "./fake-server.ts";
import { BenchChat } from "./plugin/contract.ts";

const PLUGIN = fileURLToPath(new URL("./plugin/", import.meta.url));
const server = await testServer({ plugins: [TEST_MODEL_PROVIDER, TEST_PLACES, PLUGIN], idleMs: 120_000 }, context);

/** The place the sessions are made in, the person the page is signed in as, and their token. */
const made = await server.host.root(async (ctx) => {
	const store = await thingsStore(server.host, ctx);
	await starterOpensWith(store, store.pi, ctx);
	const folder = await homeFolder(server, "bench");
	const project = await store.makeWorkspace({ kind: Project.name, workspace: store.pi, name: "bench", input: { folder }, by: BY } as never, ctx);
	const { person, name } = await owner(server, ctx);
	const { token } = await (await ctx.get(SignIns, {})).issue(
		{ person, name, provider: "test", subject: person, label: "accept", kind: "browser" } as never,
		ctx,
	);
	return { pi: store.pi, project, person, name, token };
}, context);

type Asked = ConstructorParameters<typeof FakeServer>[0] & { readonly speed?: number };
const chats = new Map<string, FakeServer>();
let count = 0;

async function session(name: string): Promise<SessionId> {
	return server.host.root(async (ctx) => {
		const store = await thingsStore(server.host, ctx);
		return sessionOf(await store.makeWorkspace({ kind: SessionWorkspace.name, workspace: made.project, name, input: {}, by: BY } as never, ctx));
	}, context);
}

async function write(to: SessionId, entries: readonly Entry[], live: unknown): Promise<void> {
	const plain = entries.map(({ kind, data, model }) => ({ kind, data, model }));
	await server.host.root(async (ctx) => (await ctx.get(BenchChat, { session: to })).write({ json: JSON.stringify({ entries: plain, live }) }, ctx), context);
}

async function open(asked: Asked): Promise<object> {
	count += 1;
	const id = await session(`Bench ${count}`);
	const chat = new FakeServer(
		{ ...asked, all: true, person: { kind: "person", person: made.person, name: made.name } as never },
		() => {},
	);
	chat.speed = asked.speed ?? 1;
	const first = (await chat.feed.view.watch()).value as { readonly entries: readonly Entry[]; readonly docs: Record<string, unknown> };
	for (let at = 0; at < first.entries.length; at += 200) await write(id, first.entries.slice(at, at + 200), undefined);
	await write(id, [], first.docs["pi.live"]);
	// From here on each beat of the script is a commit, one after the other; a slow one takes what came meanwhile along.
	let sent = first.entries.length;
	let next: unknown;
	let busy = false;
	const pass = async () => {
		if (busy) return;
		busy = true;
		while (next !== undefined) {
			const live = next;
			next = undefined;
			const entries = chat.chat.entries.slice(sent);
			sent += entries.length;
			await write(id, entries, live).catch((error) => console.error("bench chat:", error));
		}
		busy = false;
	};
	(await chat.feed.view.watch()).start(async ({ value }) => {
		next = (value as typeof first).docs["pi.live"] ?? {};
		void pass();
	});
	chats.set(id, chat);
	return { id, path: pathTo([made.pi, made.project, id] as never) };
}

const other = await session("Another chat");
await write(other, new FakeServer({ seed: 9, chat: 60, repeat: false, mix: "ordinary", answer: 800, rate: 150, mid: undefined, stream: false, after: 0, older: 0, all: true, person: { kind: "person", person: made.person, name: made.name } as never }, () => {}).chat.entries, {});

createServer(async (request, response) => {
	const parts: Buffer[] = [];
	for await (const part of request) parts.push(part as Buffer);
	try {
		const body = JSON.parse(Buffer.concat(parts).toString() || "{}");
		let answer: object;
		if (request.url === "/chat") answer = await open(body);
		else if (request.url === "/do") {
			const chat = chats.get(body.id)!;
			if (body.what === "start") chat.start();
			else if (body.what === "stop") chat.stop();
			else if (body.what === "longer") chat.longer(body.by);
			else if (body.what === "speed") chat.speed = body.by;
			else if (body.what === "gone") {
				chat.stop();
				chats.delete(body.id);
			}
			answer = { entries: chat.chat.entries.length, busy: chat.busy, turns: chat.turns, written: chat.written };
		} else throw new Error(`nothing at ${request.url}`);
		response.end(JSON.stringify(answer));
	} catch (error) {
		response.writeHead(500).end(String((error as Error).stack ?? error));
	}
}).listen(Number(process.env.PORT), "127.0.0.1", () => {
	console.log(
		`READY ${JSON.stringify({ address: `http://127.0.0.1:${server.port}`, storage: SIGN_IN_STORAGE, token: made.token, other: pathTo([made.pi, made.project, other] as never) })}`,
	);
});
process.on("SIGTERM", () => void server.close(context).finally(() => process.exit(0)));
