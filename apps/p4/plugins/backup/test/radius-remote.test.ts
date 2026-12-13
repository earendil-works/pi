// Chord's session-sync remote over Radius (`radius-remote.ts`), against a stand-in fetch: the body streams (a piece
// taken only as the request reads it), a slot's upload names the server and the archive in its path and carries the
// bearer and the protocol header; Radius's conflicts map to Chord's results (a taken slot, another head, an integrity
// conflict as another head) and an unknown one is an error; reads and description writes carry the protocol too; a
// missing session lists empty and a missing description is none; the listing's descriptions reach a restore's list
// (`backupsAt`: when each Pi last backed up, newest first); a session is deleted with DELETE; a malformed answer fails.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { SYNC_PROTOCOL } from "@earendil-works/p4/v1/server";
import { RadiusSyncRemote } from "../radius-remote.ts";
import { backupsAt } from "../restore.ts";

const SERVER = "01234567-89ab-4def-8123-456789abcdef";
const SESSION = "6f1c2b0e-3d4a-4b5c-8d6e-7f8091a2b3c4";

/** A three-byte body. */
async function* body() {
	yield new Uint8Array([1, 2, 3]);
}

/** A remote whose every request answers `response`, the requests kept in `requests`. */
function remote(response: Response, requests: Request[] = []): RadiusSyncRemote {
	return new RadiusSyncRemote(
		async () => ({ gateway: "https://radius.example", serverId: SERVER, token: "radius-token" }),
		async (input, init) => {
			requests.push(new Request(input, init));
			return response;
		},
	);
}

/** Radius's answer to a conflict `code` with `details`. */
function conflict(code: string, details: Record<string, unknown>): Response {
	return Response.json({ error: { message: code, code, details } }, { status: 409 });
}

describe("uploading a slot", () => {
	it("streams the body: a piece is taken only as the request reads, never the whole body first", async () => {
		let produced = 0;
		async function* pieces() {
			for (let index = 0; index < 8; index++) {
				produced++;
				yield new Uint8Array([index]);
			}
		}
		const producedAtRead: number[] = [];
		const result = await new RadiusSyncRemote(
			async () => ({ gateway: "https://radius.example", serverId: SERVER, token: "radius-token" }),
			async (input, init) => {
				const reader = new Request(input, init).body!.getReader();
				for (let read = await reader.read(); !read.done; read = await reader.read()) producedAtRead.push(produced);
				return Response.json({ created: true }, { status: 201 });
			},
		).putBatch(SESSION, 0, 8, SERVER, pieces(), context);
		assert.deepEqual(result, { type: "created" });
		assert.equal(producedAtRead.length, 8);
		assert.ok(
			producedAtRead.every((count, read) => count <= read + 2),
			`the producer at most one piece ahead: ${producedAtRead.join(", ")}`,
		);
	});

	it("names the server and the archive in the path, with the bearer and the protocol", async () => {
		const requests: Request[] = [];
		const result = await remote(Response.json({ created: true }, { status: 201 }), requests).putBatch(
			SESSION,
			0,
			4,
			"ignored-device",
			body(),
			context,
			{ archive: true },
		);
		assert.deepEqual(result, { type: "created" });
		const request = requests[0]!;
		assert.equal(
			request.url,
			`https://radius.example/v1/servers/${SERVER}/sync/sessions/${SESSION}/batches/0?to=4&archive=1`,
		);
		assert.equal(request.headers.get("authorization"), "Bearer radius-token");
		assert.equal(request.headers.get("pi-sync-protocol"), String(SYNC_PROTOCOL));
		assert.deepEqual(new Uint8Array(await request.arrayBuffer()), new Uint8Array([1, 2, 3]));
	});

	it("answers Chord's results for a taken slot, another head and an integrity conflict", async () => {
		assert.deepEqual(
			await remote(conflict("slot_taken", { to: 4, device: SERVER })).putBatch(
				SESSION,
				0,
				4,
				SERVER,
				body(),
				context,
			),
			{ type: "exists", to: 4, device: SERVER },
		);
		assert.deepEqual(
			await remote(conflict("not_head", { head: 7 })).putBatch(SESSION, 4, 5, SERVER, body(), context),
			{ type: "not_head", head: 7 },
		);
		for (const [code, details] of [
			["slot_content_mismatch", { to: 4, device: SERVER }],
			["next_id_regression", { head: 4, nextId: 9 }],
		] as const) {
			assert.deepEqual(
				await remote(conflict(code, details)).putBatch(SESSION, 0, 4, SERVER, body(), context),
				{ type: "not_head", head: 4 },
				code,
			);
		}
	});

	it("rejects a conflict it does not know", async () => {
		await assert.rejects(
			remote(conflict("unknown_conflict", {})).putBatch(SESSION, 0, 1, SERVER, body(), context),
			/Radius sync could not upload a batch: 409 unknown_conflict/,
		);
	});
});

describe("reading", () => {
	it("sends the protocol on reads and description writes too", async () => {
		const requests: Request[] = [];
		await remote(Response.json({ batches: [], snapshots: [] }), requests).list(SESSION, context);
		await remote(new Response(null, { status: 204 }), requests).putMeta(SESSION, { title: "t" }, context);
		assert.deepEqual(
			requests.map((request) => request.headers.get("pi-sync-protocol")),
			[String(SYNC_PROTOCOL), String(SYNC_PROTOCOL)],
		);
	});

	it("lists a missing session empty and has no description for one without", async () => {
		const missing = () => Response.json({ error: { message: "not synced" } }, { status: 404 });
		assert.deepEqual(await remote(missing()).list(SESSION, context), { batches: [], snapshots: [] });
		assert.equal(await remote(missing()).getMeta(SESSION, context), undefined);
	});

	it("pages the sessions with their descriptions, none for `null`", async () => {
		const page = { sessions: [{ id: SESSION, head: 3, meta: null }], cursor: 9, more: false };
		assert.deepEqual(await remote(Response.json(page)).sessions(undefined, context), {
			sessions: [{ id: SESSION, head: 3, meta: undefined }],
			cursor: "9",
			more: false,
		});
	});

	it("hands each store's description through to a restore's list, its time and count", async () => {
		const day = 86_400_000;
		const page = {
			sessions: [
				{ id: "server-a", head: 4, meta: { name: "laptop", backedUpAt: 2 * day, sessions: 3 } },
				{ id: "server-b", head: 9, meta: { name: "laptop", backedUpAt: 5 * day, sessions: 7 } },
				{ id: SESSION, head: 3, meta: null },
			],
			cursor: 9,
			more: false,
		};
		assert.deepEqual(await backupsAt(remote(Response.json(page)), context), [
			{ device: "b", name: "laptop", backedUpAt: 5 * day, sessions: 7 },
			{ device: "a", name: "laptop", backedUpAt: 2 * day, sessions: 3 },
		]);
	});

	it("deletes a session with DELETE on its path, and fails when Radius refuses", async () => {
		const requests: Request[] = [];
		await remote(new Response(null, { status: 204 }), requests).deleteSession(SESSION, context);
		assert.equal(requests[0]?.method, "DELETE");
		assert.equal(requests[0]?.url, `https://radius.example/v1/servers/${SERVER}/sync/sessions/${SESSION}`);
		await assert.rejects(
			remote(conflict("protocol_too_old", { minProtocol: 9 })).deleteSession(SESSION, context),
			/Radius sync could not delete a session: 409/,
		);
	});

	it("fails on a malformed answer", async () => {
		await assert.rejects(
			remote(Response.json({ batches: [{ after: -1 }], snapshots: [] })).list(SESSION, context),
			/a malformed answer/,
		);
	});
});
