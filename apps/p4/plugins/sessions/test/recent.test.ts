// A person's recent folders (`recent.ts`, `RecentFolders { machine }`, the folder picker's Recent): the folders of the
// sessions the person made on a machine, newest first, live while held (a new make shows at once), theirs only (another
// person's makes never show), per machine; for a person only, never an agent or the server; a reload of the plugin
// keeps a held object. The store's rules (five kept, a move counts) are `store.test.ts`'s.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type MachineId,
	MachineV1,
	type P4Principal,
	type Reference,
	SessionWorkspace,
	ThisDevice,
	until,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { type Person, refused } from "../../things/test/kind-server.ts";
import { RecentFolders } from "../contract.ts";
import { type SessionsServer, sessionsServer, WITH_MACHINES } from "./sessions.ts";

let s: SessionsServer;
let device: MachineId;

beforeEach(async () => {
	s = await sessionsServer(context, WITH_MACHINES);
	const one = await s.n.host.get(OneThing, { kind: ThisDevice.name }, context);
	device = ids.thing(await until(one.thing, (id) => id !== "", within("This device", context)), MachineV1);
	one.release();
});

afterEach(() => s.close());

/** Makes a session in Pi as `person` at folder `folder` on This device. */
const make = (person: Person, folder: string) =>
	s.n.things.makeWorkspace(
		{
			kind: SessionWorkspace.name,
			workspace: s.n.pi,
			name: folder,
			input: { location: { machine: device, folder: ids.folder(folder) } },
			by: { kind: "person", person: person.person },
		},
		context,
	);

/** A refusal's message key (`forbidden` only), else what failed. */
function refusalKey(error: unknown): string {
	if (!isChordError(error) || error.code !== "forbidden") return String(error);
	// The details are the refusal's own: `{ message }` as the plugin built it (a message as data).
	return String((error.details as { readonly message?: { readonly key?: string } } | undefined)?.message?.key);
}

/** Runs `fn` with `principal` holding `RecentFolders { machine }`. */
function recent<T>(
	principal: P4Principal,
	machine: MachineId,
	fn: (held: Reference<typeof RecentFolders>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return s.n.host.root(async (ctx) => fn(await ctx.get(RecentFolders, { machine }), ctx), context, { principal });
}

describe("a person's recent folders", () => {
	it("are their own makes' folders on the machine, newest first, live", async () => {
		const ann = await s.n.person("Ann");
		const bob = await s.n.person("Bob");
		await make(ann, "/a");
		await make(bob, "/b");
		await recent(ann, device, async (held, ctx) => {
			assert.deepEqual(held.folders.value, ["/a"]);
			await make(ann, "/c");
			await until(held.folders, (folders) => folders.length === 2, within("the new make", ctx));
			assert.deepEqual(held.folders.value, ["/c", "/a"]);
		});
		await recent(ann, ids.thing("box", MachineV1), async (held) => assert.deepEqual(held.folders.value, []));
	});

	it("are a person's only: never an agent's or the server's", async () => {
		const agent = recent({ kind: "worker", session: ids.session("s1") }, device, async (held) => held.folders.value);
		assert.equal(await agent.then(() => "held", refusalKey), "noRecent", "an agent has no recent folders");
		await refused(
			recent({ kind: "server" }, device, async () => undefined),
			"forbidden",
			"noRecent",
		);
	});

	it("keep a held object across a reload of the plugin", async () => {
		const ann = await s.n.person("Ann");
		await make(ann, "/a");
		await recent(ann, device, async (held, ctx) => {
			await s.n.reload();
			await until(held.state, (state) => state.kind === "live", within("bound again", ctx));
			assert.deepEqual(held.folders.value, ["/a"]);
		});
		assert.deepEqual(s.n.world.errors, []);
	});
});
