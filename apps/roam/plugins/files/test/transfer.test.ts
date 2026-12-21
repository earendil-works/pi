// A transfer's start (`transfer.ts`), on Pi Roam's real server with a stand-in keeper of connections: Use withdrawn
// while the machine is being reached answers 403 (the loss read before the transfer's own release), and a machine that
// can't be reached answers 404, as every file's failure, never a 500. The address names the path as `pathSegments`
// spells it: none is the root, a Windows path's root its first segment (`C:`), a share's and a name holding `\` escaped
// so Chord's router takes them (download, upload, page and a pasted Files link, through the real server); a malformed
// one answers 400 before any reach.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import type { MachineKeep } from "@earendil-works/pi-roam/v1/server/environments";
import { person, type TestServer, testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { downloadPath, pagePath, uploadPath } from "../own.ts";
import { filesRoute } from "../spot.ts";
import { type Started, startTransfer } from "../transfer.ts";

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

/** A keeper whose `reach` is `reach`. */
function keeper(reach: MachineKeep["reach"]): MachineKeep {
	return { reach, status: () => "ready" };
}

/** A transfer of `names` (`undefined`: no `*`) on This device in Pi started as `who` with `keep`. */
function started(who: PiRoamPrincipal, keep: MachineKeep, names: string | undefined): Promise<Started> {
	return server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const params = { workspace: pi, machine: device, ...(names === undefined ? {} : { "*": names }) };
		return server.host.root((mine) => startTransfer(params, things, keep, mine), ctx, { principal: who });
	}, context);
}

/** The address's `*` of `/tmp/a.txt`. */
const TMP_A = "tmp/a.txt";

/** The status `start` refused with; `started` when it started (its hold then released), `rejected` when it threw. */
async function statusOf(start: Promise<Started>): Promise<number | "started" | "rejected"> {
	let answer: Started;
	try {
		answer = await start;
	} catch {
		return "rejected";
	}
	if (answer.kind === "started") {
		answer.transfer.release();
		return "started";
	}
	return answer.response.kind === "error" ? answer.response.status : "started";
}

describe("a transfer's start", () => {
	it("answers 403 when Use is withdrawn while the machine is reached", async () => {
		const ann = await person(server, { name: "Ann", in: [pi] }, context);
		let reaching: (() => void) | undefined;
		const reached = new Promise<void>((resolve) => {
			reaching = resolve;
		});
		// Reaches the machine until the transfer's context ends.
		const keep = keeper(
			(_machine, _kind, ctx: Context) =>
				new Promise((_resolve, reject) => {
					reaching?.();
					ctx.abortSignal?.addEventListener("abort", () => reject(ctx.abortSignal?.reason), { once: true });
				}),
		);
		const start = started(ann, keep, TMP_A);
		await reached;
		await server.host.root(async (ctx) => {
			const things = await thingsStore(server.host, ctx);
			const party = { kind: "person", person: ann.person } as const;
			await things.setRole({ workspace: pi, thing: device, party, role: "viewer", source: BY, by: BY }, ctx);
		}, context);
		assert.equal(await statusOf(start), 403, "Use lost while connecting is refused, not a failure");
	});

	it("answers 404 for a machine that can't be reached", async () => {
		const ann = await person(server, { name: "Ann", in: [pi] }, context);
		const keep = keeper(async () => {
			throw new Error("no route to host");
		});
		assert.equal(await statusOf(started(ann, keep, TMP_A)), 404, "an unreachable machine is not found");
	});

	it("reads the address's path as its segments: none the root, a Windows root first; a malformed one is 400", async () => {
		const ann = await person(server, { name: "Ann", in: [pi] }, context);
		// Reaching fails, so a path the address names gets as far as the machine: 404.
		const keep = keeper(async () => {
			throw new Error("no route to host");
		});
		// As Chord's router hands the `*` on: decoded once, a segment's own escapes (`%5C`, `%25`) kept.
		for (const names of [undefined, "", "C:/Users/a.txt", "C:", "%5C%5Cserver%5Cshare/docs", "home/my%5Cfile"])
			assert.equal(await statusOf(started(ann, keep, names)), 404, `${names}`);
		for (const names of ["tmp/../a.txt", "C:/Users/a%5Cb", "home/100%"])
			assert.equal(await statusOf(started(ann, keep, names)), 400, names);
	});

	it("routes a share's root and a name holding `\\` to Files: download, upload, page, and a pasted Files link", async () => {
		// Astra B, round 1: Chord's router refused each of them (`bad_path`, 400) before Files ran.
		for (const path of ["\\\\server\\share\\データ\\文書 100%23%2f+ #.html", "/home/anna/my\\file:1"]) {
			for (const [method, address] of [
				["GET", downloadPath(pi, device, path)],
				["PUT", uploadPath(pi, device, path)],
				["GET", pagePath(pi, device, path)],
			] as const) {
				const response = await fetch(`http://127.0.0.1:${server.port}${address}`, {
					method,
					signal: AbortSignal.timeout(30_000),
				});
				// Unsigned: Files' own answer, past the router (a 400 is the router's refusal, a 404 no route).
				assert.equal(response.status, 401, `${method} ${address}: routed to Files`);
			}
			// The pane's piece as the page writes it into the address (each segment encoded, `:` kept).
			const piece = filesRoute
				.format({ machine: device, path })
				.map((segment) => encodeURIComponent(segment).replaceAll("%3A", ":"))
				.join("/");
			const page = await fetch(`http://127.0.0.1:${server.port}/w/${pi}/-/~side/pi.files.pane/${piece}`, {
				signal: AbortSignal.timeout(30_000),
			});
			assert.equal(page.status, 200, `${path}: a pasted Files link loads`);
		}
	});
});
