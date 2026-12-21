// A caller-checked write's check (`checks.ts`) keeps nothing built from the registries or the policy past their
// values' life: the kinds and the Make catalog a check reads are kept by the registry values and the policy snapshot
// they were built from, so a kind's plugin applied anew leaves its retired registration collectable, and a policy
// installed anew its old snapshot (and the catalog built for it), while the store's checks live, no further check
// needed: over stand-in sources, and in a things store whose kind's plugin is reloaded.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Caller,
	type CheckRead,
	type Ctx,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type KindName,
	type PiRoamPrincipal,
	type Source,
	type TableItem,
	type Tx,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThingKinds, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { Caches } from "../../src/things/caches.ts";
import { Checks } from "../../src/things/checks.ts";
import { type RegisteredKind, ThingsStore } from "../../src/things/contract.server.ts";
import type { KindInfo } from "../../src/things/kind.ts";
import type { PolicyNow } from "../../src/things/policy.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import type { WorkspaceKindInfo } from "../../src/things/workspace.ts";
import { collected } from "../until.ts";
import { BOARD_PATH, Board } from "./kinds.ts";
import { now, OPEN_POLICY, withFacts } from "./policies.ts";
import { type World, world } from "./world.ts";

/** The kinds registry's value with `info` as the board's registration (a plugin's apply makes a new one). */
function registered(info: KindInfo): ReadonlyMap<KindName, TableItem<RegisteredKind>> {
	return new Map([[info.name, { value: { ...withFacts(info), served: [] }, plugin: "roam-test-board" }]]);
}

/** The store's checks over sources the case changes: the kinds and the policy now. */
function checksOver(sources: {
	readonly kinds: () => ReadonlyMap<KindName, TableItem<RegisteredKind>>;
	readonly policy: () => PolicyNow;
}): () => void {
	const workspaceKinds: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>> = new Map();
	const interfaces = new Map();
	// The caches are read through the stand-in's step, which reads no row.
	const checks = new Checks({} as Caches, {
		...sources,
		workspaceKinds: () => workspaceKinds,
		interfaces: () => interfaces,
		// The rules read only its telemetry: a store's live context is a call's.
		context: () => context as Ctx<PiRoamPrincipal>,
	});
	return () => checks.put(tx, {});
}

/**
 * A write's transaction as far as `Checks.put` uses it: its check run at once, its reads of the caches answering
 * nothing (no check here reads a row). A stand-in: a real `Tx` needs a store.
 */
const tx = {
	check: (step: (read: CheckRead) => void) => step((() => undefined) as unknown as CheckRead),
} as unknown as Tx;

describe("a checked write's check", () => {
	it("keeps no kind registration its registry moved past", async () => {
		let kinds = registered({ ...Board.info });
		const first = new WeakRef(kinds.get(Board.name)!.value);
		const check = checksOver({ kinds: () => kinds, policy: () => OPEN_POLICY });
		check();
		// The board's plugin applied anew: a registration of its own, the first one retired, no check since.
		kinds = registered({ ...Board.info });
		assert.ok(await collected([first]), "the retired registration collected while the checks live");
		check();
	});

	it("keeps no policy snapshot, nor the catalog built for it, once the policy changed", async () => {
		const kinds = registered({ ...Board.info });
		let policy = now([]);
		const first = new WeakRef(policy);
		const check = checksOver({ kinds: () => kinds, policy: () => policy });
		check();
		// A policy installed anew: a snapshot of its own, the first one replaced, no check since.
		policy = now([]);
		assert.ok(await collected([first]), "the replaced snapshot collected while the checks live");
		check();
	});
});

describe("a checked write's check, in the store", () => {
	const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
	let w: World;
	beforeEach(async () => {
		w = await world(context);
	});
	afterEach(() => w.close(context));

	it("keeps no kind registration a plugin's apply retired", async () => {
		const store = await w.host.get(ThingsStore, {}, context);
		const pi: WorkspaceId = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!
			.workspace;
		const caller: Caller = { kind: "person", person: await store.createPerson({ name: "Ada", madeBy: BY }, context) };
		/** A checked write Ada's permission refuses: its check reads the kinds. */
		const refused = () =>
			assert.rejects(
				store.setArchived({ parent: pi, workspace: ids.workspace("missing"), archived: true, caller }, context),
			);
		const kinds = await w.host.registry(ThingKinds, context);
		const first = new WeakRef(kinds.value.get(Board.name)!.value);
		await refused();
		// The board's plugin applied anew (new code): a registration of its own, the first one retired.
		await w.reload(BOARD_PATH, context, applied);
		await until(kinds, (table) => table.get(Board.name)?.value !== first.deref(), context);
		assert.ok(await collected([first]), "the retired registration collected, no check since");
		await refused();
	});
});

/** The board's plugin as an apply brings it anew: `Board` served by code of its own. */
const applied = defineFacet((host) =>
	thingServer(host, Board, {
		implement: () => ({
			title: constant(""),
			notes: () => constant({ text: "" }),
			doRead: async () => "applied",
			doWrite: async () => null,
			doDraw: async () => null,
			doModerate: async () => null,
			doBash: async () => null,
			doLook: async () => null,
		}),
	}),
);
