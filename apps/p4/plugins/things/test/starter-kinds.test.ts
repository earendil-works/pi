// The kinds a plain workspace's make form offers to start with (`starter-kinds.ts`): the thing kinds Recommended names
// for a plain workspace (for the app drawing the page), in its order, each once, without a make form of their own and
// made by people; never a workspace kind (not in the kinds view's thing kinds), one with a form, one only agents make,
// one only its plugin makes.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type KindName, Plain, plugin, SessionWorkspace } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { KindView } from "../kinds-view.ts";
import { byPlace, type RecommendedEntry } from "../recommended.ts";
import { starterKinds } from "../starter-kinds.ts";
import { Board, Defaults, Login, Tools } from "./kinds.ts";

const CODING = ids.view("p4.coding.app");

/** A kind only agents make. */
const AgentsOnly = plugin("test").thing("agents-only", {
	version: 1,
	make: { atLeast: "editor", for: "agents" },
	ticks: { use: { label: { namespace: "test", key: "use", params: [] }, for: "agents", atLeast: "viewer" } },
});

/** A thing kind as the kinds view gives it: the starters read its `make` only. */
function kind(name: KindName, make: KindView["make"]): KindView {
	// The other fields are the server's, read by no starter.
	return { name, make } as unknown as KindView;
}

const PEOPLE_AND_AGENTS = { atLeast: { people: "editor", agents: "editor" }, for: "all" } as const;

const KINDS = {
	[Board.name]: kind(Board.name, PEOPLE_AND_AGENTS),
	[Defaults.name]: kind(Defaults.name, PEOPLE_AND_AGENTS),
	[Login.name]: kind(Login.name, { ...PEOPLE_AND_AGENTS, for: "people" }),
	[Tools.name]: kind(Tools.name, null),
	[AgentsOnly.name]: kind(AgentsOnly.name, { ...PEOPLE_AND_AGENTS, for: "agents" }),
};

describe("a plain workspace's starter kinds", () => {
	const entries: readonly RecommendedEntry[] = [
		{ place: Plain, kinds: [Board, SessionWorkspace, Defaults, Tools] },
		{ place: Plain, app: CODING, kinds: [Login] },
		{ place: Plain, kinds: [Board, Plain, AgentsOnly] },
	];
	const places = byPlace(entries);
	const hasForm = (name: KindName) => name === Defaults.name;

	it("thing kinds Recommended names for it, in order, each once, people-made, without a form of their own", () => {
		assert.deepEqual(starterKinds(places, Plain.name, undefined, KINDS, hasForm), [Board.name]);
	});

	it("an entry naming an app counts while that app draws", () => {
		assert.deepEqual(starterKinds(places, Plain.name, CODING, KINDS, hasForm), [Board.name, Login.name]);
	});

	it("none for a place kind nobody recommends for", () => {
		assert.deepEqual(starterKinds(places, SessionWorkspace.name, undefined, KINDS, hasForm), []);
	});
});
