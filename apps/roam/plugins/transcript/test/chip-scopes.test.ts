// Where the composer's sources look (`chip-scopes.ts`): its own place first (at the location its host chose), then each
// place a mention chip's type gives (`scope`), in the draft's order, each once by workspace and location; a chip whose
// subject its type's schema refuses, or of a type without `scope`, adds none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type JsonValue, obj, type TableItem, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	defineMentionType,
	type MentionScope,
	type MentionTypeName,
	type MentionWhere,
} from "@earendil-works/pi-roam/v1/mentions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { MentionTypeEntry, MentionTypePage } from "@earendil-works/pi-roam/v1/web/mentions";
import { chipScopes, sameScope } from "../chip-scopes.ts";
import type { Message } from "../chips.tsx";

const PLACE = defineMentionType("test.place", obj({ workspace: WorkspaceId }));
const PLAIN = defineMentionType("test.plain", obj({ workspace: WorkspaceId }));

/** A page side of `type` with `scope` (none: the type adds no place). */
function entry(
	type: typeof PLACE,
	scope?: (subject: { readonly workspace: WorkspaceId }) => MentionScope,
): TableItem<MentionTypeEntry> {
	const page: MentionTypePage<{ readonly workspace: WorkspaceId }> = {
		title: { namespace: "test", key: "title", params: [] },
		icon: () => null,
		...(scope === undefined ? {} : { scope }),
	};
	// The registry keeps every type erased, as `registerMentionType` does.
	return { plugin: "test", value: { type, page, group: "own" } as unknown as MentionTypeEntry };
}

const TYPES = new Map([
	[PLACE.name as string, entry(PLACE, ({ workspace }) => ({ workspace }))],
	[PLAIN.name as string, entry(PLAIN)],
]);

/** A chip of `type` naming `workspace` (its subject as given). */
const chip = (type: MentionTypeName, subject: JsonValue, id = "c") => ({
	kind: "mention" as const,
	id,
	label: "x",
	type,
	subject,
});

const HERE = ids.workspace("here");
const WHERE: MentionWhere = { workspace: HERE };

const CODE: Location = { machine: ids.thing("m1", MachineV1), folder: ids.folder("/code") };

describe("where the composer's sources look", () => {
	it("is its own place first, then each chip's place in the draft's order, each once", () => {
		const value: Message = [
			"work in ",
			chip(PLACE.name, { workspace: ids.workspace("b") }, "1"),
			" and ",
			chip(PLACE.name, { workspace: ids.workspace("a") }, "2"),
			chip(PLACE.name, { workspace: ids.workspace("b") }, "3"),
			chip(PLACE.name, { workspace: HERE }, "4"),
		];
		assert.deepEqual(chipScopes(value, TYPES, WHERE, CODE), [
			{ workspace: HERE, location: CODE },
			{ workspace: ids.workspace("b") },
			{ workspace: ids.workspace("a") },
			{ workspace: HERE },
		]);
	});

	it("adds none for a type without a place, a subject its schema refuses, or a type the page doesn't have", () => {
		const value: Message = [
			chip(PLAIN.name, { workspace: ids.workspace("b") }, "1"),
			chip(PLACE.name, { place: "b" }, "2"),
			chip("test.gone" as MentionTypeName, { workspace: ids.workspace("c") }, "3"),
		];
		assert.deepEqual(chipScopes(value, TYPES, WHERE, undefined), [{ workspace: HERE, location: undefined }]);
	});

	it("tells places apart by workspace and location: left out, This device's home, a folder", () => {
		assert.equal(sameScope({ workspace: HERE }, { workspace: HERE, location: null }), false);
		assert.equal(sameScope({ workspace: HERE, location: null }, { workspace: HERE, location: null }), true);
		assert.equal(sameScope({ workspace: HERE, location: CODE }, { workspace: HERE, location: { ...CODE } }), true);
		assert.equal(
			sameScope({ workspace: HERE, location: CODE }, { workspace: ids.workspace("b"), location: CODE }),
			false,
		);
		const elsewhere = { ...CODE, folder: ids.folder("/x") };
		assert.equal(sameScope({ workspace: HERE, location: CODE }, { workspace: HERE, location: elsewhere }), false);
	});
});
