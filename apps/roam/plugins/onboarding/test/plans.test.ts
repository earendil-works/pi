// The plan of the onboarding store's named query (testing.md rule 6), as SQLite runs it: `progress.ofPerson` (a person has
// one row, the track's) reads the key (person, track) and never sorts in a temporary B-tree.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { assertPlans, recorded } from "../../../test/things/plans.ts";
import { RUNTIME, THINGS } from "../../../test/things/world.ts";
import onboardingServer from "../server.ts";
import { OnboardingStore } from "../store.ts";

describe("the plan of the onboarding store's query", () => {
	it("reads the key, and never sorts", async () => {
		const recording = recorded(/onboarding\.store:/);
		const store = await openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)), context);
		const host = createHost<PiRoamPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			store,
			onError: (e) => assert.fail(e.kind),
		});
		try {
			await host.load([THINGS, RUNTIME, { name: "pi.onboarding", facet: onboardingServer }], context);
			const onboarding = await host.get(OnboardingStore, {}, context);
			const person = ids.person("ann");
			await onboarding.reach({ person, track: "coding", step: "tools" }, context);
			await onboarding.reach({ person: ids.person("kim"), track: "coding", step: "make" }, context);
			await assertPlans(recording, [
				["progress.ofPerson", [() => onboarding.progress.ofPerson.page({ person }, 1, context)], undefined],
			]);
		} finally {
			await host.close(context);
			await store.close(context);
		}
	});
});
