// A caller-checked write's check (`checks.ts`) keeps nothing built from the registries or the policy past their
// values' life: the kinds and the Make catalog a check reads are kept by the registry values and the policy snapshot
// they were built from, so a kind's plugin applied anew leaves its retired registration collectable, and a policy
// installed anew its old snapshot (and the catalog built for it), while the store's checks live, no further check
// needed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type CheckRead,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type KindName,
	type P4Principal,
	type TableItem,
	type Tx,
} from "@earendil-works/p4/v1";
import type { Caches } from "../../src/things/caches.ts";
import { Checks } from "../../src/things/checks.ts";
import type { RegisteredKind } from "../../src/things/contract.server.ts";
import type { KindInfo } from "../../src/things/kind.ts";
import type { PolicyNow } from "../../src/things/policy.ts";
import type { WorkspaceKindInfo } from "../../src/things/workspace.ts";
import { collected } from "../until.ts";
import { Board } from "./kinds.ts";
import { now, OPEN_POLICY, withFacts } from "./policies.ts";

/** The kinds registry's value with `info` as the board's registration (a plugin's apply makes a new one). */
function registered(info: KindInfo): ReadonlyMap<KindName, TableItem<RegisteredKind>> {
	return new Map([[info.name, { value: { ...withFacts(info), served: [] }, plugin: "p4-test-board" }]]);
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
		context: () => context as Ctx<P4Principal>,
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
