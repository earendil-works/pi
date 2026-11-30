// The facet's setup-scoped collector (`collect.ts`, target §19): several helper calls in one setup make one
// contribution per registry, every call's entries in it, and several families' members go into the one shared registry;
// the collector keeps nothing of a setup once its host is gone (testing.md rule 7: its cache is a `WeakMap` by setup).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type FacetSelf, obj } from "@earendil-works/p4/v1";
import { collected } from "../../../test/until.ts";
import { FamilyMemberRegistries, familyMembers } from "../family.ts";
import { WorkspaceKind } from "../workspace.ts";
import { world } from "./world.ts";

const Project = WorkspaceKind.familyMember("test.project", {
	version: 1,
	leaf: false,
	makers: "people",
	input: obj({}),
});
const Desk = WorkspaceKind.familyMember("test.desk", { version: 1, leaf: false, makers: "people", input: obj({}) });

describe("the collector", () => {
	it("makes one contribution of every call's entries, and keeps nothing of a setup once its host closed", async () => {
		let setup: WeakRef<FacetSelf> | undefined;
		const facet = defineFacet((_host, self) => {
			setup = new WeakRef(self);
			// Two calls in one setup: one contribution to the shared registry, both entries in it.
			familyMembers(self, WorkspaceKind.familyMembers.server, [Project.server({})]);
			familyMembers(self, WorkspaceKind.familyMembers.server, [Desk.server({})]);
		});
		const w = await world(context, [{ name: "test-members", facet }]);
		try {
			const members = (await w.host.registry(FamilyMemberRegistries.server, context)).value.get(WorkspaceKind.name);
			assert.deepEqual(
				[members?.get(Project.name)?.plugin, members?.get(Desk.name)?.plugin],
				["test-members", "test-members"],
			);
		} finally {
			await w.close(context);
		}
		assert.ok(setup !== undefined && (await collected([setup])));
	});
});
