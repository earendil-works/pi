// Writes as data through `ThingsStore`, for the tests that hold the World against the reference over random sequences of
// them (`world-differential.test.ts`'s every list, `selection-oracle.test.ts`'s Selections): each names by index what the
// writes before it made, so a shorter sequence replays, run against a World of its own, refusals of the store's being
// answers; and the shortest sequence that still fails, for a failure's message. The writes: role rows at places and on things
// (None, groups, Admin from above), Private, makes by people and by agents, moves and removals of things and workspaces,
// archives and restores, hides and quiet places, invite links made, redeemed, revoked and expired, group memberships,
// renames.

import {
	BACKGROUND_CONTEXT as context,
	type GroupId,
	isChordError,
	type KindName,
	type Party,
	type PersonId,
	type PiRoamPrincipal,
	type PluginFacet,
	type Reference,
	type Role,
	type Source,
	sessionOf,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import type { World as Engine } from "../../src/things/world.ts";
import { TestArea, TestSession } from "./kinds.ts";
import { type World, type WorldOptions, worldWithEngine } from "./world.ts";

/** The workspace kinds the writes make. */
export const WORKSPACE_KINDS = [TestArea.name, TestArea.name, TestSession.name];

/** The roles a write gives, `unset` taking the row away. */
export const ROLES: readonly (Role | "unset")[] = ["none", "viewer", "participant", "editor", "admin", "unset"];

/** Who writes what no one else is named for. */
export const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A party a write names, by the index of what made it. */
export type PartyRef =
	| { readonly kind: "person"; readonly i: number }
	| { readonly kind: "group"; readonly i: number }
	| { readonly kind: "agent"; readonly i: number };

/** One write of a sequence: what it names by index into what the sequence made, so a shorter one replays. */
export type Op =
	| { readonly op: "workspace"; readonly parent: number; readonly kind: number; readonly by: PartyRef | null }
	| { readonly op: "thing"; readonly at: number; readonly kind: number; readonly by: PartyRef | null }
	| { readonly op: "person" }
	| { readonly op: "group"; readonly managedBy: number | null }
	| {
			readonly op: "role";
			readonly at: { readonly workspace: number } | { readonly thing: number; readonly from: number };
			readonly party: PartyRef;
			readonly role: Role | "unset";
	  }
	| { readonly op: "private"; readonly at: number; readonly on: boolean }
	| { readonly op: "switch"; readonly at: number; readonly thing: number; readonly shown: boolean | null }
	| { readonly op: "quiet"; readonly at: number; readonly shows: boolean }
	| { readonly op: "moveThing"; readonly thing: number; readonly to: number }
	| { readonly op: "removeThing"; readonly thing: number }
	| { readonly op: "moveWorkspace"; readonly workspace: number; readonly to: number }
	| { readonly op: "removeWorkspace"; readonly workspace: number }
	| { readonly op: "archive"; readonly workspace: number; readonly archived: boolean }
	| {
			readonly op: "invite";
			readonly at: number;
			readonly thing: number | null;
			readonly role: Role;
			readonly uses: number;
			readonly expired: boolean;
			readonly group: number | null;
			readonly by: number;
	  }
	| { readonly op: "redeem"; readonly invite: number; readonly person: number | null }
	| { readonly op: "revoke"; readonly invite: number; readonly removePeople: boolean }
	| { readonly op: "join"; readonly group: number; readonly person: number }
	| { readonly op: "leave"; readonly group: number; readonly person: number }
	| { readonly op: "rename"; readonly what: "person" | "group" | "thing" | "workspace"; readonly i: number };

/** What a sequence made, by index: the ids its writes name. */
export type Made = {
	readonly workspaces: WorkspaceId[];
	readonly things: ThingId[];
	readonly persons: PersonId[];
	readonly groups: GroupId[];
	readonly invites: { readonly invite: string; readonly workspace: WorkspaceId; readonly link: string }[];
};

/** The kinds writes make, each named by a write's index into them. */
export type WriteKinds = { readonly things: readonly KindName[]; readonly workspaces: readonly KindName[] };

/** Runs writes through `store`, which `engine` follows, keeping what they made to be named by the next. */
export class Writes {
	readonly engine: Engine;
	readonly store: Reference<typeof ThingsStore>;
	readonly made: Made = { workspaces: [], things: [], persons: [], groups: [], invites: [] };
	readonly #kinds: WriteKinds;
	#names = 0;

	constructor(engine: Engine, store: Reference<typeof ThingsStore>, kinds: WriteKinds) {
		this.engine = engine;
		this.store = store;
		this.#kinds = kinds;
	}

	/** Names what every Pi has first: Pi itself, and the machine's owner. */
	async start(): Promise<void> {
		const pi = (await this.store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		this.made.workspaces.push(pi);
		this.made.persons.push((await this.store.machineOwner({}, context)).person);
	}

	/** The party `ref` names, if what made it ran (an agent: a session's). */
	party(ref: PartyRef): Party | undefined {
		switch (ref.kind) {
			case "person": {
				const person = this.made.persons[ref.i];
				return person === undefined ? undefined : { kind: "person", person };
			}
			case "group": {
				const group = this.made.groups[ref.i];
				return group === undefined ? undefined : { kind: "group", group };
			}
			case "agent": {
				const session = this.made.workspaces[ref.i];
				return session === undefined ? undefined : { kind: "agent", session: sessionOf(session) };
			}
		}
	}

	/** Who made something as `ref` (a person or a session's agents), the plugin for none. */
	#by(ref: PartyRef | null): Source {
		const party = ref === null ? undefined : this.party(ref);
		if (party === undefined || party.kind === "group") return BY;
		return party;
	}

	/** The parent of workspace `workspace` as its line holds it, live or archived. */
	async #parent(workspace: WorkspaceId): Promise<WorkspaceId | undefined> {
		const [line] = (await this.store.workspaces.one.page({ workspace }, 1, context)).items;
		return line?.parent;
	}

	/** Runs `op`; a refusal of the store's (a structure the write may not take) is an answer, not a failure. */
	async run(op: Op): Promise<void> {
		try {
			await this.#run(op);
		} catch (error) {
			if (!isChordError(error) || (error.code !== "invalid" && error.code !== "forbidden")) throw error;
		}
	}

	async #run(op: Op): Promise<void> {
		const { store, made } = this;
		const name = () => `n${this.#names++}`;
		switch (op.op) {
			case "workspace": {
				const parent = made.workspaces[op.parent];
				if (parent === undefined) return;
				const kind = this.#kinds.workspaces[op.kind]!;
				const workspace = await store.makeWorkspace(
					{ kind, workspace: parent, name: name(), input: {}, by: this.#by(op.by) },
					context,
				);
				made.workspaces.push(workspace);
				return;
			}
			case "thing": {
				const at = made.workspaces[op.at];
				if (at === undefined) return;
				const kind = this.#kinds.things[op.kind]!;
				made.things.push(
					await store.make({ kind, workspace: at, name: name(), input: {}, by: this.#by(op.by) }, context),
				);
				return;
			}
			case "person":
				made.persons.push(await store.createPerson({ name: name(), madeBy: BY }, context));
				return;
			case "group": {
				const managing = op.managedBy === null ? undefined : made.workspaces[op.managedBy];
				made.groups.push(
					managing === undefined
						? await store.makeGroup({ name: name(), managedBy: { kind: "people" } }, context)
						: await store.makeWorkspaceGroup({ workspace: managing, name: name() }, context),
				);
				return;
			}
			case "role": {
				const party = this.party(op.party);
				if (party === undefined) return;
				const at = op.at;
				const workspace = made.workspaces["workspace" in at ? at.workspace : at.from];
				const thing = "thing" in at ? made.things[at.thing] : undefined;
				if (workspace === undefined || ("thing" in at && thing === undefined)) return;
				const target = { workspace, ...(thing === undefined ? {} : { thing }) };
				if (op.role === "unset") await store.unsetRole({ ...target, party }, context);
				else await store.setRole({ ...target, party, role: op.role, source: BY, by: BY }, context);
				return;
			}
			case "private": {
				const workspace = made.workspaces[op.at];
				if (workspace !== undefined) await store.setPrivate({ workspace, private: op.on }, context);
				return;
			}
			case "switch": {
				const [workspace, thing] = [made.workspaces[op.at], made.things[op.thing]];
				if (workspace === undefined || thing === undefined) return;
				const item = { kind: "thing", thing } as const;
				await store.setSwitch({ workspace, item, ...(op.shown === null ? {} : { shown: op.shown }) }, context);
				return;
			}
			case "quiet": {
				const workspace = made.workspaces[op.at];
				if (workspace !== undefined) await store.setDefaults({ workspace, showsThings: op.shows }, context);
				return;
			}
			case "moveThing": {
				const [thing, to] = [made.things[op.thing], made.workspaces[op.to]];
				if (thing === undefined || to === undefined) return;
				const [place] = (await store.places.one.page({ thing }, 1, context)).items;
				if (place !== undefined) await store.move({ workspace: to, from: place.workspace, thing }, context);
				return;
			}
			case "removeThing": {
				const thing = made.things[op.thing];
				if (thing === undefined) return;
				const [place] = (await store.places.one.page({ thing }, 1, context)).items;
				if (place !== undefined) await store.remove({ workspace: place.workspace, thing }, context);
				return;
			}
			case "moveWorkspace": {
				const [workspace, to] = [made.workspaces[op.workspace], made.workspaces[op.to]];
				if (workspace === undefined || to === undefined) return;
				const parent = await this.#parent(workspace);
				if (parent !== undefined && parent !== NO_PARENT)
					await store.moveWorkspace({ parent, workspace, to }, context);
				return;
			}
			case "removeWorkspace": {
				const workspace = made.workspaces[op.workspace];
				if (workspace === undefined || op.workspace === 0) return;
				await store.removeWorkspace({ workspace }, context);
				return;
			}
			case "archive": {
				const workspace = made.workspaces[op.workspace];
				if (workspace === undefined) return;
				const parent = await this.#parent(workspace);
				if (parent !== undefined && parent !== NO_PARENT)
					await store.setArchived({ parent, workspace, archived: op.archived }, context);
				return;
			}
			case "invite": {
				const [workspace, by] = [made.workspaces[op.at], made.persons[op.by]];
				const target = op.thing === null ? undefined : made.things[op.thing];
				const group = op.group === null ? undefined : made.groups[op.group];
				if (workspace === undefined || by === undefined || (op.thing !== null && target === undefined)) return;
				const created = await store.createInvite(
					{
						workspace,
						...(target === undefined ? {} : { target }),
						...(group === undefined ? {} : { group }),
						role: op.role === "none" ? "viewer" : op.role,
						uses: op.uses,
						...(op.expired ? { expires: 1 } : {}),
						by: { kind: "person", person: by },
					},
					context,
				);
				made.invites.push({ invite: created.invite, workspace, link: created.link });
				return;
			}
			case "redeem": {
				const invite = made.invites[op.invite];
				if (invite === undefined) return;
				const person = op.person === null ? undefined : made.persons[op.person];
				const answer = await store.redeemInvite(
					person === undefined ? { link: invite.link, name: name() } : { link: invite.link, person },
					context,
				);
				if (answer.kind === "made") {
					if (!made.persons.includes(answer.person)) made.persons.push(answer.person);
					if (!answer.several) await store.spendInvite({ link: invite.link, person: answer.person }, context);
				}
				return;
			}
			case "revoke": {
				const invite = made.invites[op.invite];
				if (invite === undefined) return;
				await store.revokeInvite(
					{ workspace: invite.workspace, invite: invite.invite, removePeople: op.removePeople },
					context,
				);
				return;
			}
			case "join":
			case "leave": {
				const [group, person] = [made.groups[op.group], made.persons[op.person]];
				if (group === undefined || person === undefined) return;
				if (op.op === "join") await store.addToGroup({ group, person, source: BY }, context);
				else await store.removeFromGroup({ group, person, source: BY }, context);
				return;
			}
			case "rename": {
				const n = name();
				if (op.what === "person") {
					const person = made.persons[op.i];
					if (person !== undefined) await store.renamePerson({ person, name: n }, context);
				} else if (op.what === "thing") {
					const thing = made.things[op.i];
					if (thing !== undefined) await store.rename({ thing, name: n }, context);
				} else if (op.what === "workspace") {
					const workspace = made.workspaces[op.i];
					if (workspace !== undefined && op.i !== 0) await store.renameWorkspace({ workspace, name: n }, context);
				} else {
					// Groups keep their names: no write renames one (a group's name is its maker's).
				}
				return;
			}
		}
	}
}

/** Writes on a World of their own, a test host's with the test kinds. */
export class Sequence extends Writes {
	readonly w: World;

	constructor(w: World, engine: Engine, store: Reference<typeof ThingsStore>, things: readonly KindName[]) {
		super(engine, store, { things, workspaces: WORKSPACE_KINDS });
		this.w = w;
	}

	/** One whose writes make things of `things`, its host with `more` loaded beside the test kinds. */
	static async open(
		things: readonly KindName[],
		more: readonly PluginFacet<PiRoamPrincipal>[] = [],
		options: WorldOptions = {},
	): Promise<Sequence> {
		const { w, engine } = await worldWithEngine(context, more, options);
		const store = await w.host.get(ThingsStore, {}, context);
		const sequence = new Sequence(w, engine, store, things);
		await sequence.start();
		return sequence;
	}
}

/**
 * The shortest sequence found that still fails, from `ops` failing after its write `step`, the first `from` its setup:
 * each write dropped in turn where it still fails, by `play` (the outcome of a sequence with its setup's length).
 */
export async function shrunk<O, R>(
	ops: readonly O[],
	from: number,
	step: number,
	play: (ops: readonly O[], from: number) => Promise<R | undefined>,
): Promise<{ readonly ops: readonly O[]; readonly outcome: R | undefined }> {
	let kept = ops.slice(0, step);
	let outcome = await play(kept, from);
	for (let i = kept.length - 1; i >= 0; i--) {
		const fewer = [...kept.slice(0, i), ...kept.slice(i + 1)];
		const tried = await play(fewer, Math.min(from, fewer.length));
		if (tried !== undefined) {
			kept = fewer;
			outcome = tried;
		}
	}
	return { ops: kept, outcome };
}
