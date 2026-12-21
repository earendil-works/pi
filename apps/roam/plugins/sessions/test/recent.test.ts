// A person's recent folders (`recent.ts`, `RecentFolders { machine }`, the folder picker's Recent): the folders of the
// sessions the person made on a machine, newest first, live while held (a new make shows once its commit stands, a
// refused one never; each make its own use, at its own time, whatever moved the session before its `made` ran or ran it
// again), theirs only (another person's makes never show), per machine; a make in a scratch folder never shows; for a person only, never an agent or the
// server; a reload of the plugin keeps a held object. The store's rules (five kept, a move counts) are
// `store.test.ts`'s.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	sessionOf,
	until,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { ModelProviderV2 } from "@earendil-works/pi-roam/v1/providers";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ids, refused, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { kindHooks } from "../../../test/things/kind-hooks.ts";
import { type Person, refusalKey } from "../../../test/things/kind-server.ts";
import { AgentKind, SessionWorkspace } from "../contract.ts";
import { RecentFolders } from "../own.ts";
import { type SessionsServer, sessionsServer, withMachines, withModels } from "./sessions.ts";

let s: SessionsServer;
let device: MachineId;
/** Where `s.folder` makes the test's folders: what their full paths start with. */
let root: string;

beforeEach(async () => {
	s = await sessionsServer(context, [...(await withMachines(context)), ...(await withModels(context))]);
	const one = await s.n.host.get(OneThing, { kind: ThisDevice.name }, context);
	device = ids.thing(await until(one.thing, (id) => id !== "", within("This device", context)), MachineV1);
	one.release();
	root = await s.folder("");
});

afterEach(() => s.close());

/** Makes a session in Pi as `person` at folder `folder` (a real one, `s.folder`) on This device, with `more` input. */
const make = async (person: Person, folder: string, more: object = {}) =>
	s.n.things.makeWorkspace(
		{
			kind: SessionWorkspace.name,
			workspace: s.n.pi,
			name: folder,
			input: {
				location: { kind: "folder", location: { machine: device, folder: await s.folder(folder) } },
				...more,
			},
			by: { kind: "person", person: person.person },
		},
		context,
	);

/** Recent folders by the names `s.folder` made them from (`/a`). */
const names = (folders: readonly string[]) => folders.map((folder) => folder.slice(root.length));

/** Waits until `held`'s folders are `count` long (the session kind's `made` writes them after the make's commit). */
const counted = (held: Reference<typeof RecentFolders>, count: number, ctx: Ctx<PiRoamPrincipal>) =>
	until(held.folders, (folders) => folders.rows.length === count, within(`${count} recent folders`, ctx));

/** `held`'s folders now: a list has its rows only while followed (`until` follows it for the read). */
const shown = async (held: Reference<typeof RecentFolders>, ctx: Ctx<PiRoamPrincipal>) =>
	(await until(held.folders, () => true, within("the folders", ctx))).rows;

/** Runs `fn` with `principal` holding `RecentFolders { machine }`. */
function recent<T>(
	principal: PiRoamPrincipal,
	machine: MachineId,
	fn: (held: Reference<typeof RecentFolders>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return s.n.host.root(async (ctx) => fn(await ctx.get(RecentFolders, { machine }), ctx), context, { principal });
}

describe("a person's recent folders", () => {
	it("are their own makes' folders on the machine, newest first, live", async () => {
		const ann = await s.n.person("Ann");
		const bob = await s.n.person("Bob");
		await make(ann, "/a");
		await make(bob, "/b");
		await recent(bob, device, (held, ctx) => counted(held, 1, ctx));
		await recent(ann, device, async (held, ctx) => {
			await counted(held, 1, ctx);
			assert.deepEqual(names(await shown(held, ctx)), ["/a"], "Ann's own makes only");
			await make(ann, "/c");
			await counted(held, 2, ctx);
			assert.deepEqual(names(await shown(held, ctx)), ["/c", "/a"]);
		});
		await recent(ann, ids.thing("box", MachineV1), async (held, ctx) =>
			assert.deepEqual(names(await shown(held, ctx)), []),
		);
	});

	it("leave a make in a scratch folder out: it serves that session alone", async () => {
		const ann = await s.n.person("Ann");
		await make(ann, "/a");
		const scratch = sessionOf(await make(ann, "/scratch", { location: { kind: "scratch", machine: device } }));
		const agent = await s.agentOf(scratch);
		await until(
			s.n.things.madePending,
			(pending) => !pending.some(({ thing }) => thing === agent),
			within("the scratch make's made", context),
		);
		await make(ann, "/b");
		await recent(ann, device, async (held, ctx) => {
			await until(held.folders, (folders) => names(folders.rows)[0] === "/b", within("the last make", ctx));
			assert.deepEqual(names(await shown(held, ctx)), ["/b", "/a"], "no scratch folder among them");
		});
	});

	// Astra, round 1: a refused make wrote its folder in the make's preparation, evicting a real one.
	it("leave a refused make out: the maker's folders stay as they were", async () => {
		const ann = await s.n.person("Ann");
		const provider = ids.thing(
			await testModelProvider({ host: s.n.host }, { workspace: s.n.pi, by: ann }, context),
			ModelProviderV2,
		);
		for (const folder of ["/a", "/b", "/c", "/d", "/e"]) await make(ann, folder);
		await refused(
			make(ann, "/never-used", { model: { provider, model: ids.model("no-such-model"), thinking: "off" } }),
			"forbidden",
			"modelNotOfferedHere",
		);
		await make(ann, "/f");
		await recent(ann, device, async (held, ctx) => {
			await until(held.folders, (folders) => names(folders.rows)[0] === "/f", within("the last make", ctx));
			assert.deepEqual(
				names(await shown(held, ctx)),
				["/f", "/e", "/d", "/c", "/b"],
				"the refused make's folder never kept",
			);
		});
	});

	// Astra, round 2: a move between the make's commit and its `made` put the moved folder in for the one made in.
	it("keep the make's own folder when the session moved before its `made` ran", async (t) => {
		const hooks = await kindHooks(s.n.host, AgentKind.name, context);
		const original = hooks.made!;
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		// The registry's hooks are readonly to plugins; the test replaces the agent kind's `made` around the real one.
		t.mock.method(hooks as { made: typeof original }, "made", async (...args: Parameters<typeof original>) => {
			entered.resolve();
			await gate.promise;
			return original(...args);
		});
		const ann = await s.n.person("Ann");
		try {
			const session = sessionOf(await make(ann, "/original"));
			await entered.promise;
			const moved = await s.folder("/moved");
			await s.n.holding(ann, session, await s.agentOf(session), (agent, ctx) =>
				agent.moveLocation!({ location: { machine: device, folder: moved } }, ctx),
			);
			const agent = await s.agentOf(session);
			gate.resolve();
			await until(
				s.n.things.madePending,
				(pending) => !pending.some(({ thing }) => thing === agent),
				within("the make's made", context),
			);
			await recent(ann, device, async (held, ctx) =>
				assert.deepEqual(
					names(await shown(held, ctx)),
					["/moved", "/original"],
					"the move and the make, each its own use",
				),
			);
		} finally {
			gate.resolve();
		}
	});

	// Astra, round 2: a `made` whose write stood but whose answer was lost ran again later, promoting an older make.
	it("keep their order when a make's `made` runs again after a newer make", async (t) => {
		const hooks = await kindHooks(s.n.host, AgentKind.name, context);
		const original = hooks.made!;
		const firstDone = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		let first: string | undefined;
		let retried = false;
		// The registry's hooks are readonly to plugins; the test replaces the agent kind's `made` around the real one.
		t.mock.method(hooks as { made: typeof original }, "made", async (...args: Parameters<typeof original>) => {
			const id = args[0].workspace;
			first ??= id;
			if (id === first && !retried) {
				retried = true;
				await original(...args);
				firstDone.resolve();
				throw new Error("test: the write stood, its answer was lost");
			}
			if (id === first) await gate.promise;
			return original(...args);
		});
		const ann = await s.n.person("Ann");
		try {
			const old = sessionOf(await make(ann, "/a"));
			await firstDone.promise;
			const latest = await s.agentOf(sessionOf(await make(ann, "/b")));
			await until(
				s.n.things.madePending,
				(pending) => !pending.some(({ thing }) => thing === latest),
				within("the newer make's made", context),
			);
			const older = await s.agentOf(old);
			gate.resolve();
			await until(
				s.n.things.madePending,
				(pending) => !pending.some(({ thing }) => thing === older),
				within("the retried made", context),
			);
			await recent(ann, device, async (held, ctx) =>
				assert.deepEqual(names(await shown(held, ctx)), ["/b", "/a"], "a retried make keeps its place"),
			);
		} finally {
			gate.resolve();
		}
	});

	it("are a person's only: never an agent's or the server's", async () => {
		const agent = recent(
			{ kind: "worker", session: ids.session("s1") },
			device,
			async (held, ctx) => await shown(held, ctx),
		);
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
			await counted(held, 1, ctx);
			await s.n.reload();
			await until(held.state, (state) => state.kind === "live", within("bound again", ctx));
			assert.deepEqual(names(await shown(held, ctx)), ["/a"]);
		});
		assert.deepEqual(s.n.world.errors, []);
	});
});
