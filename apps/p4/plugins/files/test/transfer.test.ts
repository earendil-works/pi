// A transfer's start (`transfer.ts`), on p4's real server with a stand-in keeper of connections: Use withdrawn while
// the machine is being reached answers 403 (the loss read before the transfer's own release), and a machine that can't
// be reached answers 404, as every file's failure, never a 500. The address names the path as `pathSegments` spells it:
// none is the root, a Windows path's root its first segment (`C:`); a malformed one answers 400 before any reach.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing, Things } from "@earendil-works/p4/v1/server";
import type { MachineKeep } from "@earendil-works/p4/v1/server/environments";
import { person, type TestServer, testServer, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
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

/** A transfer of `names` (`/tmp/a.txt` unless given; none: no `*`) on This device in Pi started as `who` with `keep`. */
function started(who: P4Principal, keep: MachineKeep, names: string | undefined = "tmp/a.txt"): Promise<Started> {
	return server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const params = { workspace: pi, machine: device, ...(names === undefined ? {} : { "*": names }) };
		return server.host.root((mine) => startTransfer(params, things, keep, mine), ctx, { principal: who });
	}, context);
}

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
		const start = started(ann, keep);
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
		assert.equal(await statusOf(started(ann, keep)), 404, "an unreachable machine is not found");
	});

	it("reads the address's path as its segments: none the root, a Windows root first; a malformed one is 400", async () => {
		const ann = await person(server, { name: "Ann", in: [pi] }, context);
		// Reaching fails, so a path the address names gets as far as the machine: 404.
		const keep = keeper(async () => {
			throw new Error("no route to host");
		});
		for (const names of [undefined, "", "C:/Users/a.txt", "C:", "\\\\server\\share/docs"])
			assert.equal(await statusOf(started(ann, keep, names)), 404, `${names}`);
		for (const names of ["tmp/../a.txt", "C:/Users/a\\b"])
			assert.equal(await statusOf(started(ann, keep, names)), 400, names);
	});
});
