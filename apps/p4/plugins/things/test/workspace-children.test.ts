// A workspace's children and inert ancestors (`workspace-object.ts`, `presence-paths.ts`, `line-infos.ts`, the World's
// children view; target §8): `Workspace.children` is the workspaces right below that the holder is present in or that
// lead toward where they are present, whole and live (made, renamed, made private, archived and restored, removed: a row
// diff each in its commit), followed only while watched; `info` is tagged by presence (its row's facts follow
// `setFacts`; `parent` an id, `null` for Pi); `useWorkspace()`'s `""` is Pi. A workspace on a path to the holder's
// presence where they aren't present is held inert: `info` without facts, children toward their presence, no `makes`,
// no method; taken out, the holds above are denied in that commit unless another presence keeps them on a path; off
// every path, denied as a missing workspace is. The paths follow a put-in, a take-out, a group membership, a
// `showsPeople` switch and a removal, each built at a cost counted (`things.world.paths`). A session's agent holds
// children as a person does. Every attachment's `detach` works unbound (Chord calls it so).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type ChildRow,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import { collected, within } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { Workspace, type WorkspaceInfo } from "../workspace.ts";
import type { World as Engine } from "../world.ts";
import { refused } from "./kind-server.ts";
import { TestLeaf } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let engine: Engine;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	({ w, engine } = await worldWithEngine(context));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const workspace = (parent: string, name: string, kind = "things.plain") =>
	store.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, context);

/** A person put into each of `where`: their principal, party and id. */
async function person(name: string, ...where: readonly string[]) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	for (const at of where) await store.putParty({ workspace: at, party, source: BY }, context);
	const principal: P4Principal = { kind: "person", id, name };
	return { principal, party, id };
}

/** A hold of `Workspace`, its children followed (the level expanded). */
type Held = { readonly ref: Reference<typeof Workspace>; info(): WorkspaceInfo; children(): readonly ChildRow[] };

/** Runs `fn` as `principal` holding workspace `at` (`""`: Pi), its `info` and `children` followed. */
function holding(
	principal: P4Principal,
	at: string,
	fn: (held: Held, ctx: Ctx<P4Principal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(Workspace, { workspace: at }, { readyTimeout: 500 });
			(await ref.children.watch(ctx)).start(async () => {});
			await until(ref.children, (list) => list !== undefined, within("the children", ctx));
			await fn({ ref, info: () => ref.info.value, children: () => ref.children.value.rows }, ctx);
		},
		context,
		{ principal },
	);
}

/** The names of `rows`, sorted (a whole list comes by key). */
const names = (rows: readonly ChildRow[]) => rows.map(({ name }) => name).sort();

/** The names of `rows` with how the holder stands there. */
const stands = (rows: readonly ChildRow[]) => rows.map(({ name, presence }) => `${name}:${presence.kind}`).sort();

/** Waits until `held`'s children are named `expected` (sorted). */
const shows = (held: Held, expected: readonly string[], ctx: Ctx<P4Principal>) =>
	until(
		held.ref.children,
		(list) => list !== undefined && names(list.rows).join() === [...expected].sort().join(),
		within(expected.join() || "none", ctx),
	);

describe("a workspace's children", () => {
	it("lists the children the holder is present in, whole and live, each change in its commit", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		await workspace(team, "zoo");
		const apple = await workspace(team, "Apple");
		await workspace(team, "Äpfel", TestLeaf.name);
		const secret = await workspace(team, "Secret");
		await store.setDefaults({ workspace: secret, showsPeople: false }, context);
		await holding(ann.principal, team, async (held, ctx) => {
			assert.deepEqual(names(held.children()), ["Apple", "zoo", "Äpfel"]);
			const row = held.children().find(({ id }) => id === apple)!;
			assert.equal(row.kind, "things.plain");
			assert.equal(row.presence.kind, "present");
			// Each change is in the list once its write answers: told in its commit.
			await store.rename({ thing: apple, name: "Banana" }, context);
			assert.deepEqual(names(held.children()), ["Banana", "zoo", "Äpfel"]);
			const made = await workspace(team, "Made");
			assert.deepEqual(names(held.children()), ["Banana", "Made", "zoo", "Äpfel"]);
			// Made private: Ann isn't present there any more, nor on a path below it; put in: she is.
			await store.setDefaults({ workspace: apple, showsPeople: false }, context);
			await shows(held, ["Made", "zoo", "Äpfel"], ctx);
			await store.putParty({ workspace: secret, party: ann.party, source: BY }, context);
			await shows(held, ["Made", "Secret", "zoo", "Äpfel"], ctx);
			await store.setArchived({ parent: team, thing: made, archived: true }, context);
			assert.deepEqual(names(held.children()), ["Secret", "zoo", "Äpfel"]);
			await store.setArchived({ parent: team, thing: made, archived: false }, context);
			assert.deepEqual(names(held.children()), ["Made", "Secret", "zoo", "Äpfel"]);
			await store.removeWorkspace({ workspace: made }, context);
			assert.deepEqual(names(held.children()), ["Secret", "zoo", "Äpfel"]);
		});
	});

	it("follows a child's facts and marks no list but a watched one: unwatched, nothing is attached", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const kid = await workspace(team, "Kid");
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace: team }, { readyTimeout: 500 });
				await until(ref.info, (info) => info.present, within("the info", ctx));
				// Held, not watched: no children view attached.
				const before = engine.views.held().views;
				const watch = await ref.children.watch(ctx);
				watch.start(async () => {});
				await until(ref.children, (list) => list !== undefined, within("the children", ctx));
				assert.equal(engine.views.held().views, before + 1);
				await store.setFacts({ row: kid, kind: "things.plain", touchedAt: 1234, attention: "working" }, context);
				const presence = ref.children.value.rows[0]!.presence;
				assert.deepEqual(presence.kind === "present" ? [presence.touchedAt, presence.attention] : [], [
					1234,
					"working",
				]);
				await watch.stop();
				await until(ref.state, () => engine.views.held().views === before, within("the view let go", ctx));
			},
			context,
			{ principal: ann.principal },
		);
	});

	it("tells the holder its own info: present with its row's facts, its parent an id, Pi's null", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", pi);
		await holding(ann.principal, team, async (held, ctx) => {
			const info = held.info();
			assert.equal(info.present && info.parent, pi);
			await store.setFacts({ row: team, kind: "things.plain", touchedAt: 77, attention: "needs-you" }, context);
			await until(held.ref.info, (now) => now.present && now.touchedAt === 77, within("the facts", ctx));
			const now = held.info();
			assert.equal(now.present ? now.attention : undefined, "needs-you");
		});
		await holding(ann.principal, pi, async (held) => assert.equal(held.info().parent, null));
	});

	it('holds Pi for `""` (`useWorkspace()`), its info Pi\'s real id', async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		await holding(ann.principal, "", async (held) => {
			assert.deepEqual([held.info().id, held.info().present], [pi, false]);
			assert.deepEqual(stands(held.children()), ["Team:present"]);
		});
	});

	it("lets go of a hold and its children view (GC)", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const weak = await (async () => {
			let ref: WeakRef<object> | undefined;
			await holding(ann.principal, team, async (held) => {
				ref = new WeakRef(held.ref);
			});
			return ref!;
		})();
		assert.ok(await collected([weak]));
		assert.equal(engine.views.held().views, 0);
	});

	it("detaches each attachment unbound, as Chord's ordered source calls it", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const observer = { advance() {}, end() {} };
		const viewer = { kind: "person", person: ann.id } as const;
		const { detach: children } = (await engine.attachChildren({ workspace: team, viewer }, observer))!;
		const { detach: onPath } = (await engine.attachOnPath(team, viewer, observer))!;
		const { detach: line } = (await engine.attachLine(team, observer))!;
		// The whole lists' sources (things, people, the picker), the archived fold's, a Selection's view.
		const asker = viewer;
		const lists = await Promise.all([
			engine.attachList({ list: "things", workspace: team, asker, of: "", from: "" }, observer),
			engine.attachList({ list: "people", workspace: team, asker }, observer),
			engine.attachList({ list: "picker", workspace: team, asker, purpose: "people" }, observer),
		]);
		const { detach: archived } = (await engine.attachArchived({ workspace: team, person: ann.id }, observer))!;
		const { detach: selection } = (await engine.attachView(
			{ selection: "test.none", person: ann.id, scope: team, since: 0 },
			observer,
		))!;
		const detaches = [children, onPath, line, archived, selection, ...lists.map((list) => list!.detach)];
		for (const detach of detaches) detach();
		assert.deepEqual([engine.views.held().views, engine.held().paths, engine.held().views], [0, 0, 0]);
	});
});

describe("inert ancestors", () => {
	/** Kim's tree: Pi › Coding › p3 › Deploy fix, and Pi › Family › Gran's chat; Leo present in Coding. */
	async function tree() {
		const coding = await workspace(pi, "Coding");
		const p3 = await workspace(coding, "p3");
		const deploy = await workspace(p3, "Deploy fix", TestLeaf.name);
		const family = await workspace(pi, "Family");
		const gran = await workspace(family, "Gran's chat", TestLeaf.name);
		const quiet = await workspace(pi, "Quiet");
		return { coding, p3, deploy, family, gran, quiet };
	}

	it("holds the workspaces on a person's path inert, their children toward presence only, nothing else", async () => {
		const { coding, p3, deploy, family, gran } = await tree();
		await workspace(coding, "Other project");
		const kim = await person("Kim", deploy, gran);
		await holding(kim.principal, pi, async (held) => {
			assert.deepEqual(held.info(), { present: false, id: pi, name: "Pi", kind: "things.pi", parent: null });
			// Quiet is on no path of hers: not listed.
			assert.deepEqual(stands(held.children()), ["Coding:inert", "Family:inert"]);
			assert.equal(held.ref.makes, undefined);
			assert.equal(withTicks(held.ref, "make"), undefined);
			assert.equal(held.ref.makeWorkspace, undefined);
		});
		await holding(kim.principal, coding, async (held) => {
			assert.deepEqual(held.info(), {
				present: false,
				id: coding,
				name: "Coding",
				kind: "things.plain",
				parent: pi,
			});
			assert.deepEqual(stands(held.children()), ["p3:inert"]);
		});
		await holding(kim.principal, p3, async (held) => {
			const [row] = held.children();
			assert.equal(row?.id, deploy);
			assert.equal(row?.presence.kind, "present");
		});
		await holding(kim.principal, deploy, async (held) => assert.equal(held.info().present, true));
		await holding(kim.principal, family, async (held) =>
			assert.deepEqual(stands(held.children()), ["Gran's chat:present"]),
		);
	});

	it("gives an inert holder no method and no list of things; off every path, the refusal of a missing workspace", async () => {
		const { p3, deploy, quiet } = await tree();
		const kim = await person("Kim", deploy);
		await holding(kim.principal, p3, async (held) => {
			assert.deepEqual(
				[held.ref.setShowsPeople, held.ref.putIn, held.ref.renameWorkspace],
				[undefined, undefined, undefined],
			);
			assert.deepEqual([...held.ref.granted], []);
		});
		await refused(
			w.host.root(
				async (ctx) =>
					void (await ctx.get(ThingsList, { workspace: p3, of: "", from: "" }, { readyTimeout: 500 })).list.value,
				context,
				{
					principal: kim.principal,
				},
			),
			"forbidden",
		);
		// Off every path: the same refusal as a workspace that doesn't exist.
		assert.deepEqual(await refusalOf(kim.principal, quiet), await refusalOf(kim.principal, "no-such-workspace"));
	});

	it("never holds a present workspace inert: Leo present in Coding is present at p3", async () => {
		const { coding, p3, deploy } = await tree();
		const leo = await person("Leo", coding, deploy);
		await holding(leo.principal, p3, async (held) => assert.equal(held.info().present, true));
		await holding(leo.principal, pi, async (held) => assert.deepEqual(stands(held.children()), ["Coding:present"]));
	});

	it("denies the holds above in the commit that takes the person out, unless another presence keeps them", async () => {
		const { coding, p3, deploy, family, gran } = await tree();
		const kim = await person("Kim", deploy, gran);
		await holding(kim.principal, pi, async (atPi, ctx) => {
			await w.host.root(
				async (cctx) => {
					const ref = await cctx.get(Workspace, { workspace: coding }, { readyTimeout: 500 });
					await until(ref.info, (info) => !info.present, within("inert", cctx));
					await store.removeParty({ workspace: deploy, party: kim.party }, context);
					// In that commit: Coding's hold denied, Pi's children without Coding; Family kept by Gran's chat.
					assert.equal(ref.state.value.kind, "failed");
					assert.deepEqual(stands(atPi.children()), ["Family:inert"]);
					assert.equal(atPi.info().present, false);
				},
				context,
				{ principal: kim.principal },
			);
			await store.removeParty({ workspace: gran, party: kim.party }, context);
			await until(atPi.ref.state, (state) => state.kind === "failed", within("Pi denied", ctx));
			assert.ok(p3 && family);
		});
	});

	it("holds a group member's and a session agent's path inert, as a person's", async () => {
		const { coding, p3, deploy } = await tree();
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" }, outside: false }, context);
		await store.putParty({ workspace: deploy, party: { kind: "group", group: crew }, source: BY }, context);
		const bo = await person("Bo");
		await store.addToGroup({ group: crew, person: bo.id, source: BY }, context);
		await holding(bo.principal, coding, async (held) => assert.deepEqual(stands(held.children()), ["p3:inert"]));
		const agent = { kind: "worker", session: deploy } as const;
		await store.putParty({ workspace: deploy, party: { kind: "agent", session: deploy }, source: BY }, context);
		await holding(agent, coding, async (held) => {
			assert.equal(held.info().present, false);
			assert.deepEqual(stands(held.children()), ["p3:inert"]);
		});
		await holding(agent, p3, async (held) => assert.deepEqual(stands(held.children()), ["Deploy fix:present"]));
	});
});

describe("the paths to presence", () => {
	it("follow a put-in, a take-out, a group membership, a showsPeople switch and a removal", async () => {
		const team = await workspace(pi, "Team");
		const a = await workspace(team, "A");
		const b = await workspace(team, "B");
		const kim = await person("Kim");
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" }, outside: false }, context);
		await store.putParty({ workspace: team, party: kim.party, source: BY }, context);
		await store.setDefaults({ workspace: a, showsPeople: false }, context);
		await store.setDefaults({ workspace: b, showsPeople: false }, context);
		await store.removeParty({ workspace: team, party: kim.party }, context);
		await store.putParty({ workspace: a, party: kim.party, source: BY }, context);
		await holding(kim.principal, team, async (held, ctx) => {
			assert.deepEqual(stands(held.children()), ["A:present"]);
			// A group membership: Crew is put in at B.
			await store.putParty({ workspace: b, party: { kind: "group", group: crew }, source: BY }, context);
			await store.addToGroup({ group: crew, person: kim.id, source: BY }, context);
			await shows(held, ["A", "B"], ctx);
			await store.removeFromGroup({ group: crew, person: kim.id, source: BY }, context);
			await shows(held, ["A"], ctx);
			// A switch: B shows people from above again, but Kim is present nowhere above it.
			await store.setDefaults({ workspace: b, showsPeople: true }, context);
			assert.deepEqual(names(held.children()), ["A"]);
			// Taken out at A: Team leaves her path; her hold of it is denied.
			await store.removeParty({ workspace: a, party: kim.party }, context);
			await until(held.ref.state, (state) => state.kind === "failed", within("Team denied", ctx));
		});
		// A removed workspace takes its paths with it.
		await store.putParty({ workspace: a, party: kim.party, source: BY }, context);
		await holding(kim.principal, team, async (held, ctx) => {
			await store.removeWorkspace({ workspace: a }, context);
			await until(held.ref.state, (state) => state.kind === "failed", within("Team denied", ctx));
		});
	});

	it("follow a group's put-in after the person joined it (their paths refiled by their groups)", async () => {
		const team = await workspace(pi, "Team");
		const b = await workspace(team, "B");
		const c = await workspace(b, "C");
		const kim = await person("Kim", team);
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" }, outside: false }, context);
		await store.setDefaults({ workspace: b, showsPeople: false }, context);
		await holding(kim.principal, team, async (held, ctx) => {
			assert.deepEqual(names(held.children()), []);
			// Kim joins Crew first; only then is Crew put in, below B: B leads toward her presence.
			await store.addToGroup({ group: crew, person: kim.id, source: BY }, context);
			await store.putParty({ workspace: c, party: { kind: "group", group: crew }, source: BY }, context);
			await until(held.ref.children, (list) => stands(list.rows).join() === "B:inert", within("B inert", ctx));
		});
	});

	it("leave a workspace cut by a removal in its commit: its subtree is on no path while it is cleared", async () => {
		const team = await workspace(pi, "Team");
		const a = await workspace(team, "A");
		const c = await workspace(a, "C");
		const kim = await person("Kim", c);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace: a }, { readyTimeout: 500 });
				await until(ref.info, (info) => !info.present, within("inert", ctx));
				await store.removeWorkspace({ workspace: a }, context);
				// In the cut's commit: denied, not held inert while the rows below are cleared in the background.
				assert.equal(ref.state.value.kind, "failed");
			},
			context,
			{ principal: kim.principal },
		);
	});

	it("builds an asker's paths once per change that can move them, O(memberships x depth)", async () => {
		const team = await workspace(pi, "Team");
		const deep = await workspace(await workspace(await workspace(team, "L1"), "L2"), "L3");
		const kim = await person("Kim", deep);
		await holding(kim.principal, team, async () => {
			const built = w.count("things.world.paths");
			// Someone else's put-in and a rename: her paths aren't built again.
			const bo = await person("Bo", team);
			await store.rename({ thing: team, name: "Crew" }, context);
			assert.equal(w.count("things.world.paths"), built);
			await store.putParty({ workspace: team, party: kim.party, source: BY }, context);
			assert.equal(w.count("things.world.paths"), built + 1);
			assert.ok(bo);
		});
	});
});

/** The refusal `principal` gets holding workspace `at`: its code and its message's key. */
async function refusalOf(principal: P4Principal, at: string): Promise<unknown> {
	try {
		await w.host.root(
			async (ctx) => void (await ctx.get(Workspace, { workspace: at }, { readyTimeout: 500 })).info.value,
			context,
			{
				principal,
			},
		);
		return "held";
	} catch (error) {
		const details = error as {
			readonly code?: string;
			readonly details?: { readonly message?: { readonly key?: string } };
		};
		return [details.code, details.details?.message?.key];
	}
}
