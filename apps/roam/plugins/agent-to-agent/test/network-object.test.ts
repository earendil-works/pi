// The agent network in effect at a workspace for the note on Share (`network-object.ts`, `NetworkInEffect`) on a real
// World, held as a person present there: the thing in effect and the place it lives at, named; none while messaging,
// reading answers and stopping are all off there, back with one on; live as the place is renamed, as an override below
// comes into effect and goes, as the thing is moved, and as Disable here hides it; each network held once
// (`AgentNetwork`, one reference while its note is held), the one before let go of, and nothing held once the note is
// released; denied to anyone not present. One server for the file: each case's places are its own.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Place, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { type MessagesId, MessagesKind } from "../contract.ts";
import { AgentNetwork } from "../network-object.ts";
import { NetworkInEffect, type NetworkShown } from "../own.ts";
import { type A2AWorld, a2aWorld } from "./a2a-world.ts";

let w: A2AWorld;

before(async () => {
	w = await a2aWorld(context);
});

after(() => w?.close());

/** The note's object as a person holds it. */
type Note = Reference<typeof NetworkInEffect>;

/** Runs `fn` as `principal` holding the network in effect at `workspace`. */
function holding<T>(
	principal: PiRoamPrincipal,
	workspace: WorkspaceId,
	fn: (note: Note, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return w.s.n.host.root(
		async (ctx) => {
			const note = await ctx.get(NetworkInEffect, { workspace });
			try {
				return await fn(note, ctx);
			} finally {
				note.release();
			}
		},
		context,
		{ principal },
	);
}

/** Waits until `note` shows `wanted`. */
function shows(note: Note, wanted: NetworkShown, what: string, ctx: Ctx<PiRoamPrincipal>): Promise<NetworkShown> {
	return until(note.network, (now) => isDeepStrictEqual(now, wanted), within(what, ctx));
}

/** The network of `thing` living at place `place`, named `name`, as the note shows it. */
const network = (thing: MessagesId, place: WorkspaceId, name: string): NetworkShown => ({
	kind: "network",
	thing,
	place: { workspace: place, kind: Place.name, name },
});

const NONE: NetworkShown = { kind: "none" };

/** How many references hold the network of `thing` at `place` (`AgentNetwork`) on the server. */
const holds = (thing: MessagesId, place: WorkspaceId) =>
	w.s.n.host.references(AgentNetwork).value.filter(({ params }) => params.thing === thing && params.place === place)
		.length;

/** Waits until `count` references hold the network of `thing` at `place`. */
const heldTimes = (thing: MessagesId, place: WorkspaceId, count: number, what: string) =>
	until(w.s.n.host.references(AgentNetwork), () => holds(thing, place) === count, within(what, context));

/** Flips switch `tool` of `thing` at `place` as the server. */
const flip = (thing: MessagesId, place: WorkspaceId, tool: "send" | "answer" | "stop", on: boolean) =>
	w.s.n.host.root(async (ctx) => {
		const ref = await ctx.get(MessagesKind.contract, { workspace: place, thing });
		try {
			await ref.switchTool!({ tool, on }, ctx);
		} finally {
			ref.release();
		}
	}, context);

describe("the agent network in effect at a workspace", () => {
	it("is Pi's below a place with none, its own with one, none while its acting tools are all off", async () => {
		const place = await w.place("Switches");
		const ann = await w.s.n.person("Ann", place);
		await holding(ann, place, async (note, ctx) => {
			const global = await until(note.network, (now) => now.kind === "network", within("Pi's", ctx));
			assert.ok(global.kind === "network" && global.thing === w.global && global.place.workspace === w.s.n.pi);
			const own = await w.override(place, ["send", "answer"]);
			await shows(note, network(own, place, "Switches"), "the override", ctx);
			await flip(own, place, "stop", false);
			await shows(note, NONE, "none while all three are off", ctx);
			await flip(own, place, "answer", true);
			await shows(note, network(own, place, "Switches"), "back with reading answers on", ctx);
		});
	});

	it("follows a rename of the place its thing lives at", async () => {
		const place = await w.place("Before");
		const below = await w.place("Below", place);
		const own = await w.override(place);
		const ann = await w.s.n.person("Ann", below);
		await holding(ann, below, async (note, ctx) => {
			await shows(note, network(own, place, "Before"), "named", ctx);
			await w.s.n.things.renameWorkspace({ workspace: place, name: "After" }, context);
			await shows(note, network(own, place, "After"), "renamed", ctx);
		});
	});

	it("follows an override below coming and going, and Disable here, holding each network once", async () => {
		const place = await w.place("Outer");
		const below = await w.place("Inner", place);
		const outer = await w.override(place);
		const ann = await w.s.n.person("Ann", below);
		await holding(ann, below, async (note, ctx) => {
			await shows(note, network(outer, place, "Outer"), "the outer one", ctx);
			assert.equal(holds(outer, place), 1, "held once");
			const inner = await w.override(below);
			await shows(note, network(inner, below, "Inner"), "the override below", ctx);
			await heldTimes(outer, place, 0, "the outer one let go of");
			assert.equal(holds(inner, below), 1, "the inner one held once");
			await w.s.n.things.remove({ workspace: below, thing: inner }, context);
			await shows(note, network(outer, place, "Outer"), "the outer one again, the inner one removed", ctx);
			await heldTimes(inner, below, 0, "the removed one let go of");
			await w.hide(below, outer);
			await shows(note, NONE, "none once Disable here hides it", ctx);
			await heldTimes(outer, place, 0, "the hidden one let go of");
		});
		assert.equal(holds(outer, place), 0, "nothing held once the note is released");
	});

	it("follows its thing moved, holding the network at its new place and letting go of the old", async () => {
		const place = await w.place("From");
		const below = await w.place("To", place);
		const own = await w.override(place);
		const ann = await w.s.n.person("Ann", below);
		await holding(ann, below, async (note, ctx) => {
			await shows(note, network(own, place, "From"), "where it was made", ctx);
			await w.s.n.things.move({ workspace: below, from: place, thing: own }, context);
			await shows(note, network(own, below, "To"), "moved", ctx);
			await heldTimes(own, place, 0, "the old place's let go of");
			assert.equal(holds(own, below), 1, "the new one held once");
		});
		await heldTimes(own, below, 0, "nothing held once the note is released");
	});

	it("is denied to anyone not present there", async () => {
		const place = await w.place("Closed");
		const kim = await w.s.n.person("Kim", await w.place("Elsewhere"));
		await refused(holding(kim, place, async () => {}));
	});
});
