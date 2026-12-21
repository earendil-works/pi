// Workspaces and things by id (`TargetNames`, `target-names-view.ts`, kept by the World): a workspace's row exactly
// where `Workspace`'s admission lets its caller in, from the very sources it reads (`Gives`' own answer: present;
// `OnPath`: inert), a thing's where `ThingPlace` admits them, at its place; every other id (missing, archived, below a
// cut line, not let in) has none. Held, it follows a rename (that row alone, patched by key), a role given and taken, a
// group's member, Private, a move in and out of reach, a thing moved, an archive and a restore, a removal, as a fresh
// view has it; a commit that reaches none of its ids asks nothing. Let go of, nothing is filed or held. Through the
// object: admitted for a person, refused for the server and for a chunk past its bound, and its rows those of
// `Workspace` holds of the same ids.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type FollowObserver,
	isChordError,
	type Party,
	type PiRoamPrincipal,
	type Reference,
	type Role,
	type Source,
	TargetNames,
	type TargetThing,
	type TargetWorkspace,
	ThingPlace,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { managedByKey, partyKey, sourceKey } from "../../src/things/contract.ts";
import type { PathAsker } from "../../src/things/presence-paths.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { TARGET_NAMES_ASKS, TARGET_NAMES_PATCHES } from "../../src/things/target-names-view.ts";
import { Board, Defaults, TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";
import { probe } from "./world-probe.ts";

const ADA = { kind: "person", person: ids.person("ada") } as const;
const BO = { kind: "person", person: ids.person("bo") } as const;
const id = (text: string) => ids.workspace(text);
const NO_AT = ids.workspace("");

/** An observer keeping what it was told last. */
function keeper<T>(): { observer: FollowObserver<unknown>; last: () => T | undefined; set: (value: T) => void } {
	let last: T | undefined;
	const observer = {
		advance: (call: { readonly kind: string; readonly value?: unknown }) => {
			if (call.kind === "value") last = call.value as T;
		},
		end: () => {},
	} as FollowObserver<unknown>;
	return {
		observer,
		last: () => last,
		set: (value) => {
			last = value;
		},
	};
}

/** A workspace row as compared. */
const shownWorkspace = ({ workspace, name, present }: TargetWorkspace) =>
	`${workspace}=${name}${present ? "" : " (inert)"}`;

/** A thing row as compared. */
const shownThing = ({ thing, workspace, name }: TargetThing) => `${thing}=${name}@${workspace}`;

/**
 * A probe with lines put by `tree` (`[child, parent]`, parents first; `!` marks Private) and helpers: `held` attaches
 * a workspaces side (`things`: a things side) for `asker` and answers its rows now; `admitted` answers what
 * `Workspace`'s admission sources and `ThingPlace`'s answer give, the oracle.
 */
async function names(t: TestContext, tree: readonly [string, string][]) {
	const p = await probe(t);
	await p.write((tx) => {
		p.put.line(tx, id("pi"));
		for (const [child, parent] of tree) {
			const own = child.replace("!", "");
			p.put.line(tx, id(own), id(parent), { private: child.endsWith("!") });
		}
	});
	const role = (at: string, party: Party, given: Role) => p.write((tx) => p.put.role(tx, id(at), party, given));
	const unset = (at: string, party: Party) =>
		p.write((tx) => tx.delete(p.tables.roles, { at: id(at), partyKey: partyKey(party) }));
	async function held(workspaces: readonly string[], asker: PathAsker = ADA) {
		const kept = keeper<readonly TargetWorkspace[]>();
		const attached = (await p.world.attachTargetWorkspaces({ asker, ids: workspaces.map(id) }, kept.observer))!;
		kept.set(attached.value as readonly TargetWorkspace[]);
		return { rows: () => kept.last()!.map(shownWorkspace).sort(), raw: () => kept.last()!, detach: attached.detach };
	}
	async function heldThings(things: readonly string[], asker: PathAsker = ADA) {
		const kept = keeper<readonly TargetThing[]>();
		const attached = (await p.world.attachTargetThings(
			{ asker, ids: things.map((thing) => ids.thing(thing)), at: undefined },
			kept.observer,
		))!;
		kept.set(attached.value as readonly TargetThing[]);
		return { rows: () => kept.last()!.map(shownThing).sort(), raw: () => kept.last()!, detach: attached.detach };
	}
	/** What a side answers now in a fresh World over the same caches (nothing it files shared with the held ones). */
	async function fresh(workspaces: readonly string[], asker: PathAsker = ADA) {
		const made = p.fresh();
		const attached = (await made.attachTargetWorkspaces({ asker, ids: workspaces.map(id) }, keeper().observer))!;
		const rows = (attached.value as readonly TargetWorkspace[]).map(shownWorkspace).sort();
		attached.detach();
		made.close();
		return rows;
	}
	/** What `Workspace`'s admission gives `asker` at each of `workspaces` (its own sources), as rows. */
	async function admitted(workspaces: readonly string[], asker: PathAsker = ADA) {
		const rows: string[] = [];
		for (const workspace of workspaces.map(id)) {
			const gives = (await p.world.attach(workspace, asker, keeper().observer))!;
			const path = (await p.world.attachOnPath(workspace, asker, keeper().observer))!;
			const line = p.caches.workspaces.get({ workspace });
			if (gives.value[workspace] !== undefined) rows.push(`${workspace}=${line!.name}`);
			else if (path.value) rows.push(`${workspace}=${line!.name} (inert)`);
			gives.detach();
			path.detach();
		}
		return rows.sort();
	}
	/** What `ThingPlace`'s answer gives `asker` for each of `things`, as rows. */
	async function placed(things: readonly string[], asker: PathAsker = ADA) {
		const rows: string[] = [];
		for (const thing of things.map((each) => ids.thing(each))) {
			const value = (await p.world.attachValue({ kind: "place", thing, asker }, keeper().observer))!;
			const answer = value.value as { readonly kind: string; readonly workspace?: WorkspaceId };
			if (answer.kind === "ready") rows.push(`${thing}=${p.caches.things.get({ thing })!.name}@${answer.workspace}`);
			value.detach();
		}
		return rows.sort();
	}
	return { ...p, role, unset, held, heldThings, fresh, admitted, placed };
}

describe("TargetNames' rows", () => {
	it("are a workspace's where Workspace's admission lets the caller in: present, inert, else none", async (t) => {
		const p = await names(t, [
			["p", "pi"],
			["s1", "p"],
			["s2", "p"],
			["q!", "pi"],
			["r", "q"],
			["x", "pi"],
			["x1", "x"],
			["gone", "pi"],
			["under", "gone"],
			["arch", "p"],
		]);
		await p.role("p", ADA, "viewer");
		await p.role("r", ADA, "editor");
		await p.role("s2", ADA, "none");
		await p.write((tx) => {
			p.put.board(tx, ids.thing("b"), id("x1"));
			p.put.role(tx, ids.thing("b"), ADA, "editor");
		});
		await p.archive(id("p"), id("arch"), true);
		// A removal under way: its top line cut, the line below it still there.
		await p.write((tx) => tx.delete(p.tables.workspaces, { workspace: id("gone") }));
		const asked = ["pi", "p", "s1", "s2", "q", "r", "x", "x1", "under", "arch", "missing"];
		const view = await p.held(asked);
		assert.deepEqual(view.rows(), await p.admitted(asked), "a workspace's rows as Workspace admits");
		assert.deepEqual(view.rows(), [
			"p=p",
			"pi=pi (inert)",
			"q=q (inert)",
			"r=r",
			"s1=s1",
			"x1=x1 (inert)",
			"x=x (inert)",
		]);
		view.detach();
	});

	it("are a thing's where ThingPlace admits the caller, at its place", async (t) => {
		const p = await names(t, [
			["p", "pi"],
			["x", "pi"],
		]);
		await p.role("p", ADA, "viewer");
		await p.write((tx) => {
			p.put.board(tx, ids.thing("mine"), id("p"));
			p.put.board(tx, ids.thing("shared"), id("x"));
			p.put.role(tx, ids.thing("shared"), ADA, "viewer");
			p.put.board(tx, ids.thing("theirs"), id("x"));
			p.put.board(tx, ids.thing("out"), id("p"));
			p.put.role(tx, ids.thing("out"), ADA, "none");
		});
		const asked = ["mine", "shared", "theirs", "out", "missing"];
		const view = await p.heldThings(asked);
		assert.deepEqual(view.rows(), await p.placed(asked), "a thing's rows as ThingPlace admits");
		assert.deepEqual(view.rows(), ["mine=mine@p", "shared=shared@x"]);
		view.detach();
	});

	it("are one per id, whatever the ids' order", async (t) => {
		const p = await names(t, [["p", "pi"]]);
		await p.role("p", ADA, "viewer");
		assert.deepEqual(await p.fresh(["pi", "p"]), ["p=p", "pi=pi (inert)"]);
		assert.deepEqual(await p.fresh([]), []);
	});
});

describe("TargetNames, held", () => {
	it("follows renames, roles, a group, Private, moves, archive and restore, a removal, as a fresh side has it", async (t) => {
		const p = await names(t, [
			["p", "pi"],
			["a", "p"],
			["a1", "a"],
			["h", "pi"],
			["h1", "h"],
			["z", "pi"],
		]);
		const crew = ids.group("crew");
		const by: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
		await p.role("p", ADA, "viewer");
		const asked = ["pi", "p", "a", "a1", "h", "h1", "z"];
		const view = await p.held(asked);
		const same = async (what: string) => {
			assert.deepEqual(view.rows(), await p.fresh(asked), what);
			assert.deepEqual(view.rows(), await p.admitted(asked), `${what}: as Workspace admits`);
		};
		const steps: [string, () => Promise<unknown>][] = [
			["a renamed", () => p.write((tx) => tx.update(p.tables.workspaces, { workspace: id("a") }, { name: "A" }))],
			["Pi renamed", () => p.write((tx) => tx.update(p.tables.workspaces, { workspace: id("pi") }, { name: "Pi" }))],
			["given h1", () => p.role("h1", ADA, "viewer")],
			["taken h1", () => p.unset("h1", ADA)],
			["None at a", () => p.role("a", ADA, "none")],
			["None at a taken", () => p.unset("a", ADA)],
			[
				"a thing at h1 Ada has a row on",
				() =>
					p.write((tx) => {
						p.put.board(tx, ids.thing("hb"), id("h1"));
						p.put.role(tx, ids.thing("hb"), ADA, "viewer");
					}),
			],
			[
				"that thing moved to z",
				() => p.write((tx) => tx.update(p.tables.places, { thing: ids.thing("hb") }, { workspace: id("z") })),
			],
			[
				"a group given z, Ada in it",
				async () => {
					await p.write((tx) => {
						tx.put(p.tables.groups, {
							group: crew,
							name: "Crew",
							managedBy: { kind: "people" },
							managedByKey: managedByKey({ kind: "people" }),
						});
						tx.put(p.tables.groupMembers, {
							group: crew,
							person: ADA.person,
							source: by,
							sourceKey: sourceKey(by),
							byKey: sourceKey(by),
						});
					});
					await p.role("z", { kind: "group", group: crew }, "viewer");
				},
			],
			[
				"out of the group",
				() =>
					p.write((tx) =>
						tx.delete(p.tables.groupMembers, { group: crew, person: ADA.person, sourceKey: sourceKey(by) }),
					),
			],
			[
				"a made Private",
				() => p.write((tx) => tx.update(p.tables.workspaces, { workspace: id("a") }, { private: true })),
			],
			["a1 given (inside Private a)", () => p.role("a1", ADA, "viewer")],
			["a moved under h", () => p.write((tx) => p.put.move(tx, id("a"), id("h")))],
			["a moved back", () => p.write((tx) => p.put.move(tx, id("a"), id("p")))],
			["a archived", () => p.archive(id("p"), id("a"), true)],
			["a restored", () => p.archive(id("p"), id("a"), false)],
			["a moved under h again", () => p.write((tx) => p.put.move(tx, id("a"), id("h")))],
			// A removal cuts its top line alone: what is below it is reached through where it is filed now.
			["h's line cut (a below it)", () => p.write((tx) => tx.delete(p.tables.workspaces, { workspace: id("h") }))],
			["p's line cut", () => p.write((tx) => tx.delete(p.tables.workspaces, { workspace: id("p") }))],
		];
		for (const [what, step] of steps) {
			await step();
			await same(what);
		}
		view.detach();
	});

	it("follows a thing renamed, moved, its new place made Private and public, moved back, removed", async (t) => {
		const p = await names(t, [
			["p", "pi"],
			["top", "pi"],
			["x", "top"],
		]);
		await p.role("p", ADA, "viewer");
		await p.role("top", ADA, "viewer");
		await p.write((tx) => p.put.board(tx, ids.thing("b"), id("p")));
		const view = await p.heldThings(["b"]);
		const same = async (what: string) => assert.deepEqual(view.rows(), await p.placed(["b"]), what);
		assert.deepEqual(view.rows(), ["b=b@p"]);
		const b = ids.thing("b");
		const privateAt = (at: string, closed: boolean) =>
			p.write((tx) => tx.update(p.tables.workspaces, { workspace: id(at) }, { private: closed }));
		const steps: [string, () => Promise<unknown>][] = [
			["the thing renamed", () => p.write((tx) => tx.update(p.tables.things, { thing: b }, { name: "B" }))],
			[
				"the thing moved to x",
				() => p.write((tx) => tx.update(p.tables.places, { thing: b }, { workspace: id("x") })),
			],
			["x made Private (no row of Ada's there)", () => privateAt("x", true)],
			["x public again", () => privateAt("x", false)],
			[
				"the thing moved back to p",
				() => p.write((tx) => tx.update(p.tables.places, { thing: b }, { workspace: id("p") })),
			],
			["p made Private (Ada's row at p stands)", () => privateAt("p", true)],
			[
				"the thing removed",
				() =>
					p.write((tx) => {
						tx.delete(p.tables.places, { thing: b });
						tx.delete(p.tables.things, { thing: b });
					}),
			],
		];
		for (const [what, step] of steps) {
			await step();
			await same(what);
		}
		assert.deepEqual(view.rows(), []);
		view.detach();
	});

	it("patches a rename by key: one row's object new, the others kept, nothing asked whole", async (t) => {
		const p = await names(t, [
			["p", "pi"],
			...Array.from({ length: 40 }, (_, n): [string, string] => [`s${n}`, "p"]),
		]);
		await p.role("p", ADA, "viewer");
		const view = await p.held(Array.from({ length: 40 }, (_, n) => `s${n}`));
		const before = view.raw();
		const [asks, patches] = [p.count(TARGET_NAMES_ASKS), p.count(TARGET_NAMES_PATCHES)];
		await p.write((tx) => tx.update(p.tables.workspaces, { workspace: id("s3") }, { name: "Three" }));
		assert.equal(p.count(TARGET_NAMES_ASKS) - asks, 0);
		assert.equal(p.count(TARGET_NAMES_PATCHES) - patches, 1);
		const after = view.raw();
		const changed = after.filter((row, at) => row !== before[at]).map(({ workspace }) => workspace);
		assert.deepEqual(changed, [id("s3")]);
		assert.equal(after.find((row) => row.workspace === id("s3"))!.name, "Three");
		view.detach();
	});

	// A by-id row decides presence from the workspace's lines; what it holds is no part of that and stays unread.
	it("reads a workspace's lines alone, none of what it holds: 100 boards, none read on attach or rename", async (t) => {
		const p = await names(t, [["leaf", "pi"]]);
		await p.role("pi", ADA, "viewer");
		await p.write((tx) => {
			for (let at = 0; at < 100; at++) p.put.board(tx, ids.thing(`b${at}`), id("leaf"));
		});
		let reads = 0;
		const index = p.caches.places.index("here");
		const get = index.get.bind(index);
		t.mock.method(index, "get", (workspace: WorkspaceId) => {
			const found = get(workspace);
			if (workspace !== id("leaf")) return found;
			return {
				get size() {
					return found.size;
				},
				*values() {
					for (const row of found.values()) {
						reads++;
						yield row;
					}
				},
			};
		});
		const view = await p.held(["leaf"]);
		assert.deepEqual(view.rows(), ["leaf=leaf"]);
		const attached = reads;
		reads = 0;
		await p.write((tx) => tx.update(p.tables.workspaces, { workspace: id("leaf") }, { name: "Leaf" }));
		assert.deepEqual(view.rows(), ["leaf=Leaf"]);
		assert.deepEqual({ attached, renamed: reads }, { attached: 0, renamed: 0 }, "no thing of the leaf read");
		view.detach();
	});

	it("asks nothing for a commit that reaches none of its ids", async (t) => {
		const p = await names(t, [
			["p", "pi"],
			["s", "p"],
			["x", "pi"],
		]);
		await p.role("p", ADA, "viewer");
		const view = await p.held(["s"]);
		const told = view.raw();
		const [asks, patches] = [p.count(TARGET_NAMES_ASKS), p.count(TARGET_NAMES_PATCHES)];
		// Another person's role, a line made, renamed and gone elsewhere, a thing elsewhere.
		await p.role("x", BO, "editor");
		await p.write((tx) => p.put.line(tx, id("x1"), id("x")));
		await p.write((tx) => tx.update(p.tables.workspaces, { workspace: id("x") }, { name: "X" }));
		await p.write((tx) => tx.delete(p.tables.workspaces, { workspace: id("x1") }));
		await p.write((tx) => p.put.board(tx, ids.thing("b"), id("x")));
		assert.deepEqual([p.count(TARGET_NAMES_ASKS) - asks, p.count(TARGET_NAMES_PATCHES) - patches], [0, 0]);
		assert.equal(view.raw(), told);
		view.detach();
	});

	it("is let go of whole: nothing filed or held after its detach", async (t) => {
		const p = await names(t, [["p", "pi"]]);
		await p.role("p", ADA, "viewer");
		await p.write((tx) => p.put.board(tx, ids.thing("b"), id("p")));
		// What a view files and holds (the memos of workspaces with workspaces below them stay as the World keeps them).
		const filed = () => {
			const { views, watched, paths, roles } = p.world.held();
			return { views, watched, paths, roles };
		};
		const before = filed();
		const workspaces = await p.held(["p", "pi"]);
		const things = await p.heldThings(["b"]);
		assert.notDeepEqual(filed(), before);
		workspaces.detach();
		things.detach();
		assert.deepEqual(filed(), before);
	});
});

describe("TargetNames, the object", () => {
	const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
	let w: World;
	let store: Reference<typeof ThingsStore>;
	let pi: WorkspaceId;

	beforeEach(async () => {
		w = await world(context);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	});

	afterEach(() => w.close(context));

	const plain = (parent: WorkspaceId, name: string) =>
		store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

	it("names what Workspace holds of the same ids admit, live; refuses the server and a chunk past its bound", async () => {
		const p = await plain(pi, "P");
		const q = await plain(p, "Q");
		const x = await plain(pi, "X");
		const person = await store.createPerson({ name: "Ann", madeBy: BY }, context);
		const principal: PiRoamPrincipal = { kind: "person", person, name: "Ann" };
		await store.setRole(
			{ workspace: q, party: { kind: "person", person }, role: "viewer", source: BY, by: BY },
			context,
		);
		const asked = [pi, p, q, x];
		// A text naming an id twice, unsorted: one row per id all the same (the ids are read once each).
		const params = { workspaces: [...asked, q].join(","), things: "", at: NO_AT };
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(TargetNames, params);
				(await ref.workspaces.watch(ctx)).start(async () => {});
				await until(ref.workspaces, (list) => list !== undefined, within("the names", ctx));
				const rows = () =>
					(ref.workspaces.value?.rows ?? [])
						.map(({ name, present }) => `${name}${present ? "" : " (inert)"}`)
						.sort();
				// The same ids held as `Workspace`: admitted (present with `present`, inert without), or denied.
				const holds: string[] = [];
				for (const workspace of asked) {
					const held = await admittedOrDenied(ctx.get(Workspace, { workspace }));
					if (held !== undefined)
						holds.push(`${held.info.value.name}${held.info.value.present ? "" : " (inert)"}`);
				}
				assert.deepEqual(rows(), holds.sort());
				assert.deepEqual(rows(), ["P (inert)", "Q", "Root (inert)"]);
				await store.renameWorkspace({ workspace: q, name: "Queue" }, context);
				await until(ref.workspaces, () => rows().includes("Queue"), within("renamed", ctx));
				await store.setRole(
					{ workspace: x, party: { kind: "person", person }, role: "viewer", source: BY, by: BY },
					context,
				);
				await until(ref.workspaces, () => rows().includes("X"), within("given X", ctx));
				await store.setArchived({ parent: p, workspace: q, archived: true }, context);
				await until(ref.workspaces, () => !rows().some((row) => row.startsWith("Queue")), within("archived", ctx));
			},
			context,
			{ principal },
		);
		const tooMany = { workspaces: Array.from({ length: 51 }, (_, n) => `w${n}`).join(","), things: "", at: NO_AT };
		await w.host.root(
			async (ctx) => {
				// A chunk past its bound refused, with its own words.
				await refused(ctx.get(TargetNames, tooMany), "forbidden", "targetNamesTooMany");
			},
			context,
			{ principal },
		);
		await w.host.root(async (ctx) => {
			// The server refused: it holds no names of a person's or an agent's.
			await refused(ctx.get(TargetNames, params), "forbidden", "notGiven");
		}, context);
	});

	// The object's worker side and things side, checked against the holds they stand for.
	it("names both sides as Workspace and ThingPlace admit an owner and a session's agents", async () => {
		const team = await plain(pi, "Team");
		const thing = await store.make({ kind: Board.name, workspace: team, name: "Sketch", input: {}, by: BY }, context);
		const session = ids.session("s1");
		await store.setRole(
			{ workspace: team, party: { kind: "agent", session }, role: "viewer", source: BY, by: BY },
			context,
		);
		const owner = await store.machineOwner({}, context);
		const principals: PiRoamPrincipal[] = [
			{ kind: "person", person: owner.person, name: "Ann" },
			{ kind: "worker", session },
		];
		for (const principal of principals)
			await w.host.root(
				async (ctx) => {
					const place = await ctx.get(Workspace, { workspace: team });
					const board = await ctx.get(ThingPlace, { thing });
					const names = await ctx.get(TargetNames, { workspaces: team, things: thing, at: NO_AT });
					const rows = await until(
						names.workspaces,
						(list) => list !== undefined,
						within("the workspace rows", ctx),
					);
					const things = await until(names.things, (list) => list !== undefined, within("the thing rows", ctx));
					assert.deepEqual(
						rows!.rows.map((row) => [row.workspace, row.present, row.name]),
						[[team, place.info.value.present, place.info.value.name]],
						`${principal.kind}: the workspace as Workspace admits`,
					);
					assert.deepEqual(
						things!.rows.map((row) => [row.workspace, row.thing, row.name]),
						[[board.workspace.value, thing, "Sketch"]],
						`${principal.kind}: the thing as ThingPlace admits`,
					);
				},
				context,
				{ principal },
			);
	});

	// Page audit round 2 (D1112's rule, fix2-harness): a guest of a session only gets no name for a thing coming down
	// there from where they have no role, unless asked with the session as `at`; never one hidden there.
	it("names a thing coming down to a guest's session at the session with `at`, live as it is hidden there", async () => {
		const p3 = await plain(pi, "P3");
		const p4 = await plain(pi, "P4");
		const session = await plain(p3, "Deploy fix");
		const notebook = await store.make({ kind: Board.name, workspace: p3, name: "N", input: {}, by: BY }, context);
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		await store.setRole(
			{ workspace: session, party: { kind: "person", person: kim }, role: "editor", source: BY, by: BY },
			context,
		);
		await w.host.root(
			async (ctx) => {
				const without = await ctx.get(TargetNames, { workspaces: "", things: notebook, at: NO_AT });
				const at = await ctx.get(TargetNames, { workspaces: "", things: notebook, at: session });
				// Followed throughout: an unfollowed list detaches between waits, and each wait would read it afresh.
				(await at.things.watch(ctx)).start(async () => {});
				const rowsOf = async (names: typeof at) =>
					(await until(names.things, (list) => list !== undefined, within("the thing rows", ctx)))!.rows;
				assert.deepEqual(await rowsOf(without), [], "Kim has no role where N lives");
				assert.deepEqual(
					(await rowsOf(at)).map((row) => [row.thing, row.workspace, row.name]),
					[[notebook, session, "N"]],
					"named at the session it comes down to",
				);
				await store.setSwitch(
					{ workspace: session, item: { kind: "thing", thing: notebook }, shown: false },
					context,
				);
				await until(
					at.things,
					(list) => list?.rows.length === 0,
					within("N hidden in the session: no name there", ctx),
				);
				await store.setSwitch({ workspace: session, item: { kind: "thing", thing: notebook } }, context);
				await until(at.things, (list) => list?.rows.length === 1, within("N shown again", ctx));
				// The session moved where N doesn't come down: its own line changed, nothing of N's.
				await store.moveWorkspace({ parent: p3, workspace: session, to: p4 }, context);
				await until(at.things, (list) => list?.rows.length === 0, within("the session moved away from N", ctx));
			},
			context,
			{ principal: { kind: "person", person: kim, name: "Kim" } },
		);
	});

	// M2b review (Astra must 1): what comes down to `at` changed without a change of the thing named there.
	for (const change of ["a quiet place", "an override hidden above", "a hidden override moved away"] as const) {
		it(`names at \`at\` as what comes down there changes: ${change}`, async () => {
			const a = await plain(pi, "A");
			const s = await plain(a, "S");
			const other = await plain(pi, "Other");
			const outer = await store.make(
				{ kind: Defaults.name, workspace: pi, name: "Outer", input: {}, by: BY },
				context,
			);
			const inner = await store.make(
				{ kind: Defaults.name, workspace: a, name: "Inner", input: {}, by: BY },
				context,
			);
			const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
			await store.setRole(
				{ workspace: s, party: { kind: "person", person: kim }, role: "editor", source: BY, by: BY },
				context,
			);
			// Inner, an override at A, stops Outer above it; switched off at S, Outer comes down to S again.
			const hideInner = () =>
				store.setSwitch({ workspace: s, item: { kind: "thing", thing: inner }, shown: false }, context);
			if (change === "a hidden override moved away") await hideInner();
			await w.host.root(
				async (ctx) => {
					const namesOf = async (things: string) => {
						const names = await ctx.get(TargetNames, { workspaces: "", things, at: s });
						// Followed throughout: an unfollowed list detaches between waits.
						(await names.things.watch(ctx)).start(async () => {});
						await until(names.things, (list) => list !== undefined, within("Kim's thing rows", ctx));
						return () => names.things.value!.rows.filter((row) => row.thing === outer).map((row) => row.name);
					};
					const held = await namesOf(outer);
					const before = change === "a hidden override moved away" ? [] : ["Outer"];
					assert.deepEqual(held(), before, "Outer as held first");
					if (change === "a quiet place") await store.setDefaults({ workspace: s, showsThings: false }, context);
					else if (change === "an override hidden above") await hideInner();
					else await store.move({ workspace: other, thing: inner, from: a }, context);
					const fresh = await namesOf(`${outer},${inner}`);
					assert.notDeepEqual(fresh(), before, "a fresh side's Outer changed");
					assert.deepEqual(held(), fresh(), `the held side follows ${change}`);
				},
				context,
				{ principal: { kind: "person", person: kim, name: "Kim" } },
			);
		});
	}

	it("patches no side without `at` for a switch: a thing's home doesn't hang on it", async () => {
		const other = await plain(pi, "Other");
		const board = await store.make({ kind: Board.name, workspace: pi, name: "Board", input: {}, by: BY }, context);
		const owner = await store.machineOwner({}, context);
		await w.host.root(
			async (ctx) => {
				const names = await ctx.get(TargetNames, { workspaces: "", things: board, at: NO_AT });
				(await names.things.watch(ctx)).start(async () => {});
				await until(names.things, (list) => list?.rows.length === 1, within("the owner's board", ctx));
				const patches = w.count(TARGET_NAMES_PATCHES);
				await store.setSwitch({ workspace: other, item: { kind: "thing", thing: board }, shown: false }, context);
				assert.equal(w.count(TARGET_NAMES_PATCHES) - patches, 0, "a switch below the board's home patched it");
			},
			context,
			{ principal: { kind: "person", person: owner.person, name: "Owner" } },
		);
	});
});

/** A hold's reference once admitted, `undefined` when it is denied (`forbidden`); any other failure thrown. */
async function admittedOrDenied<T>(hold: Promise<T>): Promise<T | undefined> {
	try {
		return await hold;
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return undefined;
		throw error;
	}
}
