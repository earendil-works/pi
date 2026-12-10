// A transfer's start (`transfer.ts`), on p4's real server with a stand-in keeper of connections: Use withdrawn while
// the machine is being reached answers 403 (the loss read before the transfer's own release), and a machine that can't
// be reached answers 404, as every file's failure, never a 500.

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
import { person, type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { NO_PARENT } from "../../../src/things/tables.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import { type Started, startTransfer } from "../transfer.ts";

let server: TestServer;
/** Pi's workspace. */
let pi: WorkspaceId;
/** This device's thing. */
let device: MachineId;

beforeEach(async () => {
	server = await testServer({}, context);
	await server.host.root(async (ctx) => {
		const things = await ctx.get(ThingsStore, {});
		pi = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!.workspace;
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

/** A transfer of `/tmp/a.txt` on This device in Pi started as `who` with `keep`. */
function started(who: P4Principal, keep: MachineKeep): Promise<Started> {
	return server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const params = { workspace: pi, machine: device, "*": "tmp/a.txt" };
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
			const things = await ctx.get(ThingsStore, {});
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
});
