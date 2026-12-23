// The Radius the restore's component tests' servers have for their gateway (`// roam-test: server
// plugins/backup/test/radius-backups.ts`): the stand-in's sign-in side (`test/radius-stand-in.ts`) with an account's
// backups beside it, as `radius-remote.ts` reads them, which a case puts there (`restore-case.node.ts`). Each case has a
// server of its own, run under a supervisor as `pi-roam start` does, or a restore is refused: how a restore stands is the
// server's memory, which nothing takes back.

import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { ComponentServer } from "../../../test/component-server.ts";
import { oauthStandIn } from "../../../test/radius-stand-in.ts";

/** A store at Radius: its last commit, its description, the server and time of its last slot, its slots' bodies. */
export type StoreAtRadius = {
	readonly head: number;
	readonly name?: string;
	readonly device: string;
	readonly at?: number;
	/** Its slots, each the commits it holds and its body; none: one its listing shows without what it holds. */
	readonly slots?: readonly { readonly after: number; readonly to: number; readonly body: Uint8Array }[];
	/** Its own listing is never answered: a restore looking at it waits. */
	readonly held?: boolean;
};

/** The account's stores by name, as the case running put them there. */
let stores: ReadonlyMap<string, StoreAtRadius> = new Map();

/** Has the account hold `next` and nothing else. */
export function holds(next: ReadonlyMap<string, StoreAtRadius>): void {
	stores = next;
}

/** What Radius answers a request for `path` below an account's sessions; none: never. */
function answerTo(path: string): { readonly status: number; readonly body: Uint8Array | object } | undefined {
	if (path === "") {
		const sessions = [...stores].map(([id, { head, name, device, at }]) => ({
			id,
			head,
			meta: name === undefined ? null : { name },
			headDevice: device,
			...(at === undefined ? {} : { headAt: at }),
		}));
		return { status: 200, body: { sessions, cursor: 0, more: false } };
	}
	const [, name, kind, after] = path.split("/").map(decodeURIComponent);
	const store = stores.get(name!);
	if (store === undefined) return NOT_THERE;
	const { slots = [], held = false, device } = store;
	if (kind === undefined) {
		if (held) return undefined;
		return { status: 200, body: { batches: slots.map(({ after, to }) => ({ after, to, device })), snapshots: [] } };
	}
	const slot = kind === "batches" ? slots.find((each) => String(each.after) === after) : undefined;
	return slot === undefined ? NOT_THERE : { status: 200, body: slot.body };
}

const NOT_THERE = { status: 404, body: { error: { message: "not there" } } };

/** Sends `answer`; none: the request stays open. */
function send(response: ServerResponse, answer: ReturnType<typeof answerTo>): void {
	if (answer === undefined) return;
	const { status, body } = answer;
	const bytes = body instanceof Uint8Array;
	response.writeHead(status, { "content-type": bytes ? "application/gzip" : "application/json" });
	response.end(bytes ? body : JSON.stringify(body));
}

export async function server(): Promise<ComponentServer> {
	stores = new Map();
	let gateway = "";
	const oauth = oauthStandIn(() => gateway);
	const http = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk: Buffer) => {
			body += chunk.toString("utf8");
		});
		request.on("end", () => {
			const { pathname } = new URL(request.url ?? "/", "http://stand-in");
			const path = /^\/v1\/servers\/[^/]+\/sync\/sessions(.*)$/.exec(pathname)?.[1];
			if (path !== undefined) send(response, answerTo(path));
			else if (!oauth.handle(request, body, response)) send(response, NOT_THERE);
		});
	});
	await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
	gateway = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
	return {
		options: { supervised: () => {} },
		env: { PI_ROAM_RADIUS_GATEWAY: gateway },
		close: () =>
			new Promise<void>((resolve) => {
				http.closeAllConnections();
				http.close(() => resolve());
			}),
	};
}
