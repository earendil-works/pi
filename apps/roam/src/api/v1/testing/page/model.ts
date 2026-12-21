// What a page stand-in's server shows (`pageStandIns`' seed, then its setters): who the page is signed in as, the
// places from Pi down with the person's ticks at each (present with the Workspace ticks given, inert on a path, or
// none), their facts and the person's marks on them, the things living in each with their rows' fields and the person's
// ticks on them, the Selections' rows by name and workspace, the people with a role at each place and on each thing
// (`ShareList`), each place's open invite links and archived places below it, the person's own role rows
// (`RolePlaces`), the Pi's people and groups (the owners' lists, `Person`, `Group`, the pickers), the person's
// preferences and the install's default app. No World and no access rules: the ticks, the rows and their order are what
// the test seeds; a thing with no tick isn't let in (out of the things list, bare in the management listing, denied to a
// hold), and a Selection's rows keep their order keys across a change (`orderKeys`), as the real Selection's keep their
// order fields. Every answer an object reads is one source per question (`StandInValue`, `StandInRows`), made at its
// first read and computed again at every change of the model, which tells what changed only: an unchanged answer is not
// told, an unchanged row keeps its object.

import {
	type ArchivedRow,
	type Attention,
	type ChildRow,
	type EpochMs,
	foldName,
	type GroupId,
	type GroupMember,
	type JsonValue,
	type KindName,
	type LinkRow,
	type LocateAnswer,
	type Makes,
	type ManagedRow,
	type OpensWith,
	type OrderedMember,
	type PartyKey,
	type PathRow,
	type PersonGroup,
	type PersonId,
	PI_WORKSPACE,
	type PickerRow,
	type PiGroupRow,
	type PiLinkRow,
	type PiPersonRow,
	type Preference,
	partyKey,
	type Role,
	type RolePlaceRow,
	type Rung,
	type Schema,
	type SelectionRow,
	type SessionId,
	type ShareRow,
	type Static,
	type ThingId,
	type ThingListRow,
	type ThingOrWorkspaceId,
	type TickName,
	ticksOf,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type KeptFrom, NO_KIND, NO_WORKSPACE, type RowMarks, type RowSummary } from "../../../../things/contract.ts";
import type { GroupInfo } from "../../../../things/group.ts";
import {
	type AgentPickRow,
	ArchivedRowOrder,
	ChildRowOrder,
	type InheritedRole,
	type LinkPerson,
	LinkPersonOrder,
	LinkRowOrder,
	ManagedRowOrder,
	type PersonRoleRow,
	PersonRoleRowOrder,
	PickerRowOrder,
	PiGroupRowOrder,
	PiLinkRowOrder,
	PiPersonRowOrder,
	PrivateLeavingOrder,
	RolePlaceRowOrder,
	ShareRowOrder,
	ThingRowOrder,
} from "../../../../things/lists.ts";
import type { PersonInfo } from "../../../../things/person.ts";
import { NO_ROLES, type OfferedRoles } from "../../../../things/plugin-roles.ts";
import { SelectionRowOrder } from "../../../../things/selection-spec.ts";
import {
	idsOfText,
	type TargetThing,
	TargetThingOrder,
	type TargetWorkspace,
	TargetWorkspaceOrder,
} from "../../../../things/target-names.ts";
import { isInternalTick, Workspace, type WorkspaceActivity, type WorkspaceInfo } from "../../../../things/workspace.ts";
import { GroupMemberOrder, PersonGroupOrder } from "./people-orders.ts";
import { StandInRows, StandInValue } from "./sources.ts";

/** A group's info (`Group.info`). */
export type GroupInfoRow = Static<typeof GroupInfo>;

/**
 * The Workspace ticks a person may hold at a place, besides the internal ones the admission gives (`present`, to whoever
 * is present; `make`, while `makes` offers anything).
 */
export type PlaceTick = Exclude<TickName<typeof Workspace>, "present" | "make">;

/**
 * How the person stands at a place: present with these Workspace ticks, inert (on their path to a place below where
 * they are present: its name and kind only), or nothing (denied, listed nowhere).
 */
export type Standing = readonly PlaceTick[] | "inert" | "none";

/** How the person stands at a place, as the admissions read it (see `StandInModel.grant`). */
export type PlaceGrant = {
	readonly standing: "present" | "inert" | "none";
	readonly ticks: TickName<typeof Workspace>[];
};

/** The person's ticks on a thing seen from a place, its kind and its name (see `StandInModel.thingGrant`). */
export type ThingGrant = { readonly ticks: string[]; readonly kind: KindName; readonly name: string };

/** A row's facts: when it was last touched, what it asks of its viewers, its kind's summary. */
export type StandInFacts = {
	readonly touchedAt?: EpochMs;
	readonly attention?: Attention;
	readonly summary?: RowSummary;
};

/**
 * A place of the seed, Pi the top one: its id, workspace kind and name; how the person stands there (`ticks`; left out,
 * as at the place above; at Pi, every tick); its line (Opens with, Private, things from above shown); its facts and the
 * person's marks on it; what the person may make there (`make` granted while it offers anything); the person's own role
 * row there (`role`: `RolePlaces` lists this place and those below it with the nearest such rung on their way); the
 * parties with a role there as Share lists them (`people`), its open invite links (`invites`, each with the people it
 * brought, `InviteLink`'s) and the archived places below it as its archive lists them (`archived`); its things; the
 * places right below.
 */
export type StandInPlace = {
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
	readonly name: string;
	readonly ticks?: Standing;
	readonly opensWith?: OpensWith;
	readonly private?: boolean;
	readonly showsThings?: boolean;
	readonly facts?: StandInFacts;
	readonly marks?: RowMarks;
	/** What the person may make here, in any order (sorted as `Makes` is). */
	readonly makes?: Makes;
	/** The plugin roles offered there (`Workspace.roles`, given with Share; by default none). */
	readonly roles?: OfferedRoles;
	readonly role?: Rung;
	/** The rung the person lacks here to hide, show, move or remove a thing of a kind (`PlaceNeeds`), by kind. */
	readonly needs?: { readonly [kind: string]: Rung };
	readonly people?: readonly StandInShareRow[];
	readonly invites?: readonly StandInLink[];
	readonly archived?: readonly ArchivedRow[];
	readonly things?: readonly StandInThing[];
	readonly children?: readonly StandInPlace[];
};

/**
 * A party with a role at a place or on a thing as Share lists it, with what it would have without its own row there
 * (`PartyInherited`; none: nothing) and keep were the place Private (`PrivatePreview` lists it when that is `none`).
 */
export type StandInShareRow = ShareRow & {
	readonly inherited?: InheritedRole;
	readonly whenPrivate?: Role | null;
};

/**
 * An open invite link of a place as Share lists it, and the people it brought as its sheet lists them (`InviteLink`).
 */
export type StandInLink = LinkRow & { readonly people?: readonly LinkPerson[] };

/**
 * A thing living at a place, as its rows show it (`ThingListRow`'s fields, each left out as a plain thing has it: no
 * interface, no Opens with, shown, available, not fixed, not kept, not blocked, no Share, `places`), the person's ticks
 * on it (what its row carries and what a stand-in of its kind is granted, `standIn`; none: not let in, so the things
 * list leaves it out and the management listing shows it bare, `letIn: false`), its facts and the person's marks.
 */
export type StandInThing = {
	readonly thing: ThingId;
	readonly kind: KindName;
	readonly name: string;
	readonly implements?: KindName;
	readonly view?: ViewId | null;
	readonly hidden?: boolean;
	readonly available?: boolean;
	readonly fixed?: boolean;
	/** Who keeps it from which config file (target §8, "Kept things"); none: nobody. */
	readonly kept?: KeptFrom | null;
	/** Why device policy holds it back (target §4, "Device policy"); none: it doesn't. */
	readonly blocked?: ThingListRow["blocked"];
	readonly shares?: boolean;
	readonly ticks?: readonly string[];
	/**
	 * Whether the person reaches what its kind asks to hide or show, move or remove it (`ThingListRow.places`), at every
	 * place it shows at; none: yes (a kind asking none).
	 */
	readonly places?: boolean;
	readonly facts?: StandInFacts;
	readonly marks?: RowMarks;
	/** The parties with a role on the thing, as its Share lists them (`ShareList` with the thing). */
	readonly people?: readonly StandInShareRow[];
};

/**
 * A group of the Pi: its info, its members (one row each, as `Group.members` shows them), and the person's ticks on it
 * (`change`: its members and name theirs to change; by default none).
 */
export type StandInGroup = {
	readonly info: GroupInfoRow;
	readonly members: readonly GroupMember[];
	readonly ticks?: readonly "change"[];
};

/** Who the page stand-in signs in as: a person, and whether they are an owner. */
export type StandInPerson = { readonly person: PersonId; readonly name: string; readonly owner: boolean };

/** The page's caller as `Me` answers it: the signed-in person. */
export type SignedIn = StandInPerson & { readonly kind: "person" };

/**
 * What `Person` admits person `person` with (`StandInModel.personAccess`): the person themself (with Rename), an owner
 * (without), or no one (no such person in the Pi's people).
 */
export type PersonAccess = "self" | "owner" | "none";

/** What `Group` admits group `group` with: whether the Pi has it, and the person's ticks on it. */
export type GroupGrant = { readonly seeded: boolean; readonly ticks: string[] };

/** What a page stand-in's model starts from (`pageStandIns`' options of the same names). */
export type StandInSeed = {
	readonly as: StandInPerson;
	readonly tree: StandInPlace;
	readonly selections: readonly StandInSelection[];
	readonly preferences: readonly StandInPreference[];
	readonly defaultApp: ViewId | null;
	readonly people: readonly StandInPiPerson[];
	readonly groups: readonly StandInGroup[];
	readonly agents: readonly StandInAgent[];
};

/** A session's agents the agents picker offers (`AgentsPicker`): the session, its name, when it was last active. */
export type StandInAgent = {
	readonly session: SessionId;
	readonly name: string;
	readonly touchedAt: number;
	readonly madeAt?: EpochMs;
};

/** A person of the Pi as All people lists them, and their role rows as their sheet lists them (`PersonRoles`). */
export type StandInPiPerson = PiPersonRow & { readonly roles?: readonly PersonRoleRow[] };

/** A Selection's rows under a workspace, in the order it shows them: places' and things' ids of the seed. */
export type StandInSelection = {
	readonly selection: { readonly name: string };
	readonly workspace: WorkspaceId;
	readonly rows: readonly ThingOrWorkspaceId[];
};

/** A preference of the person's and its value. */
export type StandInPreference = readonly [Preference, JsonValue];

/** Where a thing list's things come from (`ThingsList`'s `from`): both, here or above. */
export type ListFrom = "" | "here" | "above";

/** A place as the model keeps it: its seed's fields, changed by the setters, and its children's ids. */
type Place = {
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
	name: string;
	parent: WorkspaceId | null;
	ticks: Standing | undefined;
	opensWith: OpensWith;
	private: boolean;
	showsThings: boolean;
	facts: Required<StandInFacts>;
	makes: Makes;
	roles: OfferedRoles;
	readonly role: Rung | undefined;
	readonly needs: { readonly [kind: string]: Rung };
	people: readonly StandInShareRow[];
	invites: readonly StandInLink[];
	archived: readonly ArchivedRow[];
	things: StandInThing[];
	children: WorkspaceId[];
};

/** Every Workspace tick a person may hold: Pi's when its seed names none. */
const EVERY_TICK = ticksOf(Workspace)
	.map(({ name }) => name)
	// The contract's tick names but the internal ones: the `PlaceTick`s.
	.filter((name) => !isInternalTick(name)) as readonly PlaceTick[];

/** A row's facts when its seed gives none. */
const NO_FACTS: Required<StandInFacts> = { touchedAt: 0 as EpochMs, attention: "none", summary: null };

/** The page stand-in's model (see the file's head). */
export class StandInModel {
	readonly #places = new Map<WorkspaceId, Place>();
	readonly #marks = new Map<ThingOrWorkspaceId, RowMarks>();
	/** Each Selection's rows under a workspace, in its order, each with its order key (`orderKeys`). */
	readonly #selections = new Map<string, ReadonlyMap<ThingOrWorkspaceId, string>>();
	readonly #preferences = new Map<string, { readonly version: number; readonly value: JsonValue }>();
	readonly #pi: WorkspaceId;
	readonly #as: StandInPerson;
	#people: readonly StandInPiPerson[];
	#groups: readonly StandInGroup[];
	readonly #agents: readonly StandInAgent[];
	#defaultApp: ViewId | null;
	/** Each answer read so far, by its question, with how it is computed. */
	readonly #values = new Map<string, KeptValue>();
	readonly #rows = new Map<string, KeptRows>();

	/**
	 * The model of `seed`. Throws when the Pi's people name the signed-in person other than `as` does: the row is who
	 * they are (`Me` and `Person` read it), so two facts for one person would be one too many.
	 */
	constructor({ as, tree, selections, preferences, defaultApp, people, groups, agents }: StandInSeed) {
		const row = people.find(({ person }) => person === as.person);
		if (row !== undefined && (row.name !== as.name || row.owner !== as.owner))
			throw new Error(
				`pageStandIns: \`as\` signs in ${as.name} (${as.owner ? "an owner" : "no owner"}), the Pi's \`people\` name them ${row.name} (${row.owner ? "an owner" : "no owner"})`,
			);
		this.#pi = tree.workspace;
		this.#as = as;
		this.#people = people;
		this.#groups = groups;
		this.#agents = agents;
		this.#add(tree, null);
		for (const { selection, workspace, rows } of selections) {
			this.#selections.set(selectionKey(selection.name, this.resolved(workspace)), orderKeys(new Map(), rows));
		}
		for (const [preference, value] of preferences) {
			this.#preferences.set(preference.name, { version: preference.version, value });
		}
		this.#defaultApp = defaultApp;
	}

	/** Pi's id. */
	get pi(): WorkspaceId {
		return this.#pi;
	}

	/**
	 * Who the page is signed in as, live: their row in the Pi's people while it has one (a rename, an owner made or
	 * unmade), else as `as` signs them in.
	 */
	me(): StandInValue<SignedIn> {
		return this.#value("me", (): SignedIn => {
			const row = this.person(this.#as.person);
			return { kind: "person", ...(row ?? this.#as) };
		});
	}

	/** Whether the signed-in person is an owner now (`me`). */
	#owner(): boolean {
		return (this.person(this.#as.person) ?? this.#as).owner;
	}

	/** The id a param names: Pi's for `PI_WORKSPACE`. */
	resolved(workspace: WorkspaceId): WorkspaceId {
		return workspace === PI_WORKSPACE ? this.#pi : workspace;
	}

	/** How the person stands at `workspace` now (`none` for a place the model doesn't have). */
	standing(workspace: WorkspaceId): Standing {
		let place = this.#places.get(this.resolved(workspace));
		while (place !== undefined) {
			if (place.ticks !== undefined) return place.ticks;
			if (place.parent === null) return EVERY_TICK;
			place = this.#places.get(place.parent);
		}
		return "none";
	}

	/** The Workspace ticks the person is granted at `workspace` (`present` and, while `makes` offers any, `make`). */
	granted(workspace: WorkspaceId): TickName<typeof Workspace>[] {
		const standing = this.standing(workspace);
		if (typeof standing === "string") return [];
		const place = this.#places.get(this.resolved(workspace))!;
		return place.makes.length > 0 ? ["present", "make", ...standing] : ["present", ...standing];
	}

	/**
	 * How the person stands at `workspace`, live: present with the Workspace ticks they are granted there (`granted`),
	 * inert, or nothing; what the admissions of the objects held there follow.
	 */
	grant(workspace: WorkspaceId): StandInValue<PlaceGrant> {
		const id = this.resolved(workspace);
		return this.#value(`grant:${id}`, (): PlaceGrant => {
			const standing = this.standing(id);
			if (typeof standing === "string") return { standing, ticks: [] };
			return { standing: "present", ticks: this.granted(id) };
		});
	}

	/** Workspace `workspace`'s info as the person sees it there, live (see `WorkspaceInfo`). */
	info(workspace: WorkspaceId): StandInValue<WorkspaceInfo> {
		const id = this.resolved(workspace);
		return this.#value(`info:${id}`, (): WorkspaceInfo => {
			const place = this.#places.get(id);
			// A place removed while held (its holders are denied in the same change): no line to show, as the things
			// layer's own info has none then.
			if (place === undefined)
				return { present: false, workspace: id, name: "", kind: NO_KIND, parent: null, opensWith: null };
			const { name, kind, parent, opensWith } = place;
			if (typeof this.standing(id) === "string")
				return { present: false, workspace: id, name, kind, parent, opensWith };
			return {
				present: true,
				workspace: id,
				name,
				kind,
				parent,
				opensWith,
				private: place.private,
				showsThings: place.showsThings,
			};
		});
	}

	/** Workspace `workspace`'s row facts as a person present there sees them, live (see `WorkspaceActivity`). */
	activity(workspace: WorkspaceId): StandInValue<WorkspaceActivity> {
		const id = this.resolved(workspace);
		// A place removed while held (its holders are denied in the same change): no facts to show.
		return this.#value(`activity:${id}`, (): WorkspaceActivity => this.#places.get(id)?.facts ?? NO_FACTS);
	}

	/** What the person may make at `workspace`, live. */
	makes(workspace: WorkspaceId): StandInValue<Makes> {
		const id = this.resolved(workspace);
		return this.#value(`makes:${id}`, (): Makes => this.#places.get(id)?.makes ?? NOTHING_TO_MAKE);
	}

	/** The plugin roles offered at `workspace`, as seeded, live. */
	roles(workspace: WorkspaceId): StandInValue<OfferedRoles> {
		const id = this.resolved(workspace);
		return this.#value(`roles:${id}`, (): OfferedRoles => this.#places.get(id)?.roles ?? NO_ROLES);
	}

	/**
	 * The places right below `workspace` the person is present or inert in, live, by id (`ChildRowOrder`), each a leaf
	 * unless its kind is among `containers` (the stand-ins' workspace kinds holding workspaces).
	 */
	children(workspace: WorkspaceId, containers: ReadonlySet<KindName>): StandInRows<typeof ChildRowOrder.schema> {
		const id = this.resolved(workspace);
		return this.#rowsOf(`children:${id}`, ChildRowOrder, () =>
			(this.#places.get(id)?.children ?? []).flatMap((child): ChildRow[] => {
				const place = this.#places.get(child)!;
				const standing = this.standing(child);
				if (standing === "none") return [];
				const { name, kind } = place;
				const leaf = !containers.has(kind);
				if (standing === "inert") return [{ workspace: child, kind, name, leaf, presence: { kind: "inert" } }];
				return [
					{
						workspace: child,
						kind,
						name,
						leaf,
						// The stand-ins seed no role rows a place gives itself: never Private, shared with nobody.
						presence: {
							kind: "present",
							...place.facts,
							access: NO_ACCESS,
							kinds: kindsLetIn(place.things),
							marks: this.#marksOf(child),
						},
					},
				];
			}),
		);
	}

	/**
	 * The rung the person lacks at `workspace` to hide or show, move or remove a thing of `kind` there (`PlaceNeeds`),
	 * as the place seeds it (`StandInPlace.needs`); none: `null`.
	 */
	placeNeeds(workspace: WorkspaceId, kind: KindName): Rung | null {
		return this.#places.get(workspace)?.needs?.[kind] ?? null;
	}

	/**
	 * The things living at `workspace` and above it, as the things list shows them to the person there (those they are
	 * let in on: ticks on them) or the management listing (`managed`: the others too, bare), of `kind` (`""`: any; a kind
	 * or an interface's name), from `from`, live, nearest last.
	 */
	things(
		workspace: WorkspaceId,
		kind: KindName,
		from: ListFrom,
		managed: boolean,
	): StandInRows<typeof ThingRowOrder.schema> {
		const id = this.resolved(workspace);
		const order = managed ? ManagedRowOrder : ThingRowOrder;
		return this.#rowsOf(`things:${managed}:${id}:${kind}:${from}`, order, () =>
			this.#thingRows(id).filter(
				(row) =>
					(managed || row.letIn) &&
					(kind === "" || row.kind === kind || row.implements === kind) &&
					(from === "" || (from === "here") === (row.from === null)),
			),
		);
	}

	/** The rows of Selection `selection` under `workspace` as the seed orders them, live (`SelectionRowOrder`). */
	selection(selection: string, workspace: WorkspaceId): StandInRows<typeof SelectionRowOrder.schema> {
		const id = this.resolved(workspace);
		const key = selectionKey(selection, id);
		return this.#rowsOf(`selection:${key}`, SelectionRowOrder, () =>
			[...(this.#selections.get(key) ?? NO_ROWS)].flatMap(([row, order]) => {
				const shown = this.#selectionRow(row, order);
				return shown === undefined ? [] : [shown];
			}),
		);
	}

	/**
	 * Where a target sits as `Locate` answers it (see `LocateAnswer`), for a person present at `id` (and at `under`
	 * when given): the path rows from Pi down to it and a thing's row, a person's or a group's row as the place's Share
	 * lists it (`people`, as seeded; `through` none), a group at its home (its managing place, else Pi) with no such row
	 * as itself (`group`), or the workspace's own row; denied else (no World rules: a person present only through a
	 * group, a group's page for a reader not present at its home, are a browser's). Workspace `id` is taken as given, as
	 * the things layer's `Locate` takes it: `PI_WORKSPACE` is no place, so nothing is located there.
	 */
	located(
		id: WorkspaceId,
		target: {
			readonly thing: ThingId;
			readonly person: PersonId;
			readonly group: GroupId;
			readonly under: WorkspaceId;
		},
	): StandInValue<LocateAnswer> {
		const { thing, person, group, under } = target;
		return this.#value(`located:${id}:${thing}:${person}:${group}:${under}`, (): LocateAnswer => {
			const path = this.#path(id);
			const present = (at: WorkspaceId) => path?.some((row) => row.workspace === at && row.present) === true;
			if (path === undefined || !present(id)) return DENIED;
			if (under !== "" && !present(under)) return DENIED;
			if (person !== "" || group !== "") {
				const key = person !== "" ? `person/${person}` : `group/${group}`;
				const found = this.#sharingRows(id, "").find((each) => each.partyKey === key);
				if (found !== undefined) {
					const { inherited: _, whenPrivate: __, ...row } = found;
					return { kind: "ready", placement: "people", path, row, through: null };
				}
				const seed = this.group(group);
				return seed !== undefined && this.#homeOf(seed.info) === id
					? { kind: "ready", placement: "group", path, row: seed.info }
					: DENIED;
			}
			if (thing === "") return { kind: "ready", placement: "workspace", path, row: path.at(-1)! };
			const row: ManagedRow | undefined = this.#thingRows(id).find((each) => each.thing === thing);
			if (row === undefined) return DENIED;
			const placement = row.hidden ? "hidden" : row.from === null ? "here" : "above";
			return { kind: "ready", placement, path, row };
		});
	}

	/**
	 * The places of a `TargetNames` chunk's `ids` (its `workspaces` text) the person stands at, present or inert, by id,
	 * live.
	 */
	targetWorkspaces(ids: string): StandInRows<typeof TargetWorkspaceOrder.schema> {
		return this.#rowsOf(`target-workspaces:${ids}`, TargetWorkspaceOrder, () =>
			idsOfText(ids).flatMap((id): TargetWorkspace[] => {
				const place = this.#places.get(id as WorkspaceId);
				const standing = place === undefined ? "none" : this.standing(place.workspace);
				if (place === undefined || standing === "none") return [];
				const { workspace, kind, name } = place;
				return [{ workspace, kind, name, present: standing !== "inert" }];
			}),
		);
	}

	/** The things of a `TargetNames` chunk's `ids` (its `things` text) the person is let in on, where they live, live. */
	targetThings(ids: string): StandInRows<typeof TargetThingOrder.schema> {
		return this.#rowsOf(`target-things:${ids}`, TargetThingOrder, () =>
			idsOfText(ids).flatMap((id): TargetThing[] => {
				const found = this.#thingAt(id as ThingId);
				if (found === undefined || (found.thing.ticks ?? NO_TICKS).length === 0) return [];
				const { thing, kind, name } = found.thing;
				return [{ thing, workspace: found.workspace, kind, name }];
			}),
		);
	}

	/**
	 * The person's ticks on `thing` seen from `workspace` (the person present there), its kind and its name, live: what a
	 * stand-in of its kind admits by. No ticks where they aren't let in on it, and for a thing the model doesn't have.
	 */
	thingGrant(workspace: WorkspaceId, thing: ThingId): StandInValue<ThingGrant> {
		const id = this.resolved(workspace);
		return this.#value(`thing-grant:${id}:${thing}`, (): ThingGrant => {
			const row = this.#thingRows(id).find((each) => each.thing === thing);
			return row === undefined ? NO_GRANT : { ticks: row.ticks, kind: row.kind, name: row.name };
		});
	}

	/**
	 * The parties with a role at place `workspace` (`thing` `""`), or on thing `thing` seen from it (living there or
	 * above: none for a thing off its path), as its Share lists them (the seed's rows: no World rules), live, by key.
	 */
	sharing(workspace: WorkspaceId, thing: ThingId | ""): StandInRows<typeof ShareRowOrder.schema> {
		const id = this.resolved(workspace);
		return this.#rowsOf(`sharing:${id}:${thing}`, ShareRowOrder, () =>
			this.#sharingRows(id, thing).map(({ inherited: _, whenPrivate: __, ...row }) => row),
		);
	}

	/** The parties Private would stop at place `workspace` (its rows whose `whenPrivate` is `none`), live, by key. */
	leaving(workspace: WorkspaceId): StandInRows<typeof PrivateLeavingOrder.schema> {
		const id = this.resolved(workspace);
		return this.#rowsOf(`leaving:${id}`, PrivateLeavingOrder, () =>
			this.#sharingRows(id, "")
				.filter((row) => row.whenPrivate === "none")
				.map(({ partyKey, party, name, unnamed, role }) => ({ partyKey, party, name, unnamed, role })),
		);
	}

	/**
	 * What party `party` would have at place `workspace`, or on `thing` there, without its own row (its row's), live.
	 */
	inherited(workspace: WorkspaceId, thing: ThingId | "", party: PartyKey): StandInValue<InheritedRole> {
		const id = this.resolved(workspace);
		return this.#value(
			`inherited:${id}:${thing}:${party}`,
			() => this.#sharingRows(id, thing).find((row) => row.partyKey === party)?.inherited ?? null,
		);
	}

	/** The share rows of place `id`, or of `thing` there (found up its path), as seeded. */
	#sharingRows(id: WorkspaceId, thing: ThingId | ""): readonly StandInShareRow[] {
		if (thing === "") return this.#places.get(id)?.people ?? [];
		for (let place = this.#places.get(id); place !== undefined; place = this.#parentOf(place)) {
			const found = place.things.find((each) => each.thing === thing);
			if (found !== undefined) return found.people ?? [];
		}
		return [];
	}

	/** Place `workspace`'s open invite links, live, by key. */
	invites(workspace: WorkspaceId): StandInRows<typeof LinkRowOrder.schema> {
		const id = this.resolved(workspace);
		return this.#rowsOf(`invites:${id}`, LinkRowOrder, () =>
			(this.#places.get(id)?.invites ?? []).map(({ people: _, ...link }) => link),
		);
	}

	/** The people open link `invite` of place `workspace` brought (none for a link not open there), live, by key. */
	linkPeople(workspace: WorkspaceId, invite: string): StandInRows<typeof LinkPersonOrder.schema> {
		const id = this.resolved(workspace);
		return this.#rowsOf(
			`link-people:${id}:${invite}`,
			LinkPersonOrder,
			() => this.#places.get(id)?.invites.find((link) => link.invite === invite)?.people ?? [],
		);
	}

	/** Every place's open invite links, each with the place it was made at and its name, live, by key. */
	allInvites(): StandInRows<typeof PiLinkRowOrder.schema> {
		return this.#rowsOf("all-invites", PiLinkRowOrder, () =>
			[...this.#places.values()].flatMap(({ workspace, name, invites }) =>
				invites.map(({ people: _, ...link }): PiLinkRow => ({ invite: link.invite, link, workspace, place: name })),
			),
		);
	}

	/** The archived places below `workspace` as its archive lists them, live, the newest archived first. */
	archived(workspace: WorkspaceId): StandInRows<typeof ArchivedRowOrder.schema> {
		const id = this.resolved(workspace);
		return this.#rowsOf(`archived:${id}`, ArchivedRowOrder, () => this.#places.get(id)?.archived ?? []);
	}

	/**
	 * The places at or below `under` where the person is present and has a rung (the nearest own role row on their way,
	 * `role`), of `kind` (`""`: every kind), with `containers` (the stand-ins' workspace kinds holding workspaces) only
	 * of one of those, and where `makes` names a kind, only those making it, each with its path from Pi, live, by key.
	 */
	rolePlaces(
		under: WorkspaceId,
		kind: string,
		containers: ReadonlySet<KindName> | undefined,
		makes: string,
	): StandInRows<typeof RolePlaceRowOrder.schema> {
		const id = this.resolved(under);
		return this.#rowsOf(`role-places:${id}:${kind}:${containers !== undefined}:${makes}`, RolePlaceRowOrder, () => {
			const rows: RolePlaceRow[] = [];
			const visit = (workspace: WorkspaceId, below: boolean) => {
				const place = this.#places.get(workspace)!;
				const at = below || workspace === id;
				const role = at ? this.#roleAt(workspace) : undefined;
				if (
					role !== undefined &&
					typeof this.standing(workspace) !== "string" &&
					(kind === "" || place.kind === kind) &&
					(containers === undefined || containers.has(place.kind)) &&
					(makes === "" || place.makes.some((kind) => kind === makes))
				) {
					const path = this.#path(workspace)!.map(({ workspace: step, name }) => ({ workspace: step, name }));
					rows.push({ workspace, kind: place.kind, name: place.name, role, path });
				}
				for (const child of place.children) visit(child, at);
			};
			visit(this.#pi, false);
			return rows;
		});
	}

	/** The Pi's people, as the owners' All people lists them (the seed's rows), by key. */
	people(): StandInRows<typeof PiPersonRowOrder.schema> {
		return this.#rowsOf("people", PiPersonRowOrder, () => this.#people.map(({ roles: _, ...row }) => row));
	}

	/** Person `person`'s role rows as their sheet lists them (`PersonRoles`; none for no such person), live, by key. */
	personRoles(person: PersonId): StandInRows<typeof PersonRoleRowOrder.schema> {
		return this.#rowsOf(
			`person-roles:${person}`,
			PersonRoleRowOrder,
			() => this.#people.find((each) => each.person === person)?.roles ?? [],
		);
	}

	/**
	 * The Pi's groups as the owners' All groups lists them: each with its managing place's name (`""` for one no place
	 * manages) and how many people are in it, by key.
	 */
	groups(): StandInRows<typeof PiGroupRowOrder.schema> {
		return this.#rowsOf("groups", PiGroupRowOrder, () =>
			this.#groups.map(({ info, members }): PiGroupRow => {
				const { managedBy } = info;
				const place = managedBy.kind === "workspace" ? (this.#places.get(managedBy.workspace)?.name ?? "") : "";
				return { ...info, place, members: members.length };
			}),
		);
	}

	/**
	 * The seeded agents the agents picker offers for `query` (`AgentsPicker`, as the server's view orders them): newest
	 * first, or by folded name after matching the session title or its workspace. A parent filter limits the rows to
	 * sessions in that workspace. The seed never changes: rows made per question, kept by nobody here.
	 */
	agents(query: string, parent: WorkspaceId): AgentPickRow[] {
		const prefix = foldName(query.trim());
		return this.#agents.flatMap(({ session, name, touchedAt, madeAt }): AgentPickRow[] => {
			const party = { kind: "agent" as const, session };
			const container = this.#places.get(session)?.parent;
			const place = container == null ? undefined : this.#places.get(container);
			if (parent !== NO_WORKSPACE && place?.workspace !== parent) return [];
			const placeName = place === undefined || place.parent === null ? "" : place.name;
			const shown = {
				partyKey: partyKey(party),
				party,
				name,
				unnamed: false,
				...(madeAt === undefined ? {} : { madeAt }),
				...(place === undefined ? {} : { place: { workspace: place.workspace, name: placeName } }),
			};
			if (prefix === "") return [{ ...shown, rank: -touchedAt, sort: "" }];
			const sort = foldName(name);
			const matchesPlace = parent === NO_WORKSPACE && foldName(placeName).startsWith(prefix);
			return sort.startsWith(prefix) || matchesPlace ? [{ ...shown, rank: 0, sort }] : [];
		});
	}

	/**
	 * What the picker offers for `purpose`: the Pi's people and groups (`people`), or its groups (`inviteGroup`), each by
	 * its party, its name, ranked alike, by key.
	 */
	picker(purpose: "people" | "inviteGroup"): StandInRows<typeof PickerRowOrder.schema> {
		return this.#rowsOf(`picker:${purpose}`, PickerRowOrder, () => {
			const groups = this.#groups.map(({ info: { group, name }, members }): PickerRow => {
				const party = { kind: "group" as const, group };
				return {
					partyKey: partyKey(party),
					party,
					name,
					unnamed: false,
					...(purpose === "people" ? { members: new Set(members.map((member) => member.person)).size } : {}),
				};
			});
			if (purpose === "inviteGroup") return groups;
			return [
				...this.#people.map(({ person, name }): PickerRow => {
					const party = { kind: "person" as const, person };
					return { partyKey: partyKey(party), party, name, unnamed: false };
				}),
				...groups,
			];
		});
	}

	/** Person `person` as `Person.info` shows them, from the Pi's people (`undefined`: none such). */
	person(person: PersonId): PersonInfo | undefined {
		const row = this.#people.find((each) => each.person === person);
		return row === undefined ? undefined : { person, name: row.name, owner: row.owner };
	}

	/**
	 * Person `person` as `Person.info` shows them, live; a person gone from the Pi's people (their holders denied in the
	 * same change) unnamed.
	 */
	personInfo(person: PersonId): StandInValue<PersonInfo> {
		return this.#value(
			`person-info:${person}`,
			(): PersonInfo => this.person(person) ?? { person, name: "", owner: false },
		);
	}

	/**
	 * What `Person` admits `person` with, live: none while the Pi's people don't have them; the signed-in person
	 * themself; else an owner.
	 */
	personAccess(person: PersonId): StandInValue<PersonAccess> {
		return this.#value(`person-access:${person}`, (): PersonAccess => {
			if (this.person(person) === undefined) return "none";
			if (person === this.#as.person) return "self";
			return this.#owner() ? "owner" : "none";
		});
	}

	/**
	 * The groups person `person` is in, one row each, with each one's home (its managing place, else Pi) and the source
	 * of their member row, by group.
	 */
	personGroups(person: PersonId): StandInRows<typeof PersonGroupOrder.schema> {
		return this.#rowsOf(`person-groups:${person}`, PersonGroupOrder, () =>
			this.#groups.flatMap(({ info, members }): PersonGroup[] => {
				const member = members.find((each) => each.person === person);
				if (member === undefined) return [];
				return [{ ...info, home: this.#homeOf(info), source: member.source }];
			}),
		);
	}

	/** A group's home: its managing place, else Pi. */
	#homeOf(info: GroupInfoRow): WorkspaceId {
		return info.managedBy.kind === "workspace" ? info.managedBy.workspace : this.#pi;
	}

	/** Group `group`'s seed (`undefined`: none such). */
	group(group: GroupId): StandInGroup | undefined {
		return this.#groups.find(({ info }) => info.group === group);
	}

	/**
	 * Group `group`'s info, live. A group gone (its holders denied in the same change) keeps the info it had, as the
	 * real `Group` never shows info no row had; a group the seed never had answers an unnamed one, read only behind its
	 * denial.
	 */
	groupInfo(group: GroupId): StandInValue<GroupInfoRow> {
		const key = `group-info:${group}`;
		return this.#value(key, (): GroupInfoRow => {
			const kept = this.#values.get(key)?.source.value as GroupInfoRow | undefined;
			return this.group(group)?.info ?? kept ?? { group, name: "", managedBy: { kind: "people" } };
		});
	}

	/** What `Group` admits group `group` with, live: whether the Pi has it, and the person's ticks on it. */
	groupGrant(group: GroupId): StandInValue<GroupGrant> {
		return this.#value(`group-grant:${group}`, (): GroupGrant => {
			const seed = this.group(group);
			return seed === undefined ? NO_GROUP : { seeded: true, ticks: [...(seed.ticks ?? [])] };
		});
	}

	/** Group `group`'s members, one row each, by person. */
	groupMembers(group: GroupId): StandInRows<typeof GroupMemberOrder.schema> {
		return this.#rowsOf(`group-members:${group}`, GroupMemberOrder, () => this.group(group)?.members ?? []);
	}

	/** The person's value of preference `key` as `MyPreferences` answers it: version 0 for one the seed has none of. */
	preference(key: string): StandInValue<{ readonly version: number; readonly value: JsonValue }> {
		return this.#value(`preference:${key}`, () => this.#preferences.get(key) ?? NO_PREFERENCE);
	}

	/** The install's default app, live (`null`: none set). */
	defaultApp(): StandInValue<ViewId | null> {
		return this.#value("default-app", (): ViewId | null => this.#defaultApp);
	}

	/** Sets `row`'s facts (those given; the others stay). */
	setFacts(row: ThingOrWorkspaceId, facts: StandInFacts): void {
		const place = this.#places.get(row as WorkspaceId);
		if (place !== undefined) place.facts = { ...place.facts, ...facts };
		else this.#changeThing(row as ThingId, (thing) => ({ ...thing, facts: { ...thing.facts, ...facts } }));
		this.#changed();
	}

	/** Sets the person's mark `mark` on `row` to `value`. */
	setMark(row: ThingOrWorkspaceId, mark: string, value: boolean | number | string): void {
		this.#marks.set(row, { ...this.#marksOf(row), [mark]: value });
		this.#changed();
	}

	/** Sets how the person stands at place `row`, or their ticks on thing `row` (none: not let in). */
	setTicks(row: ThingOrWorkspaceId, ticks: Standing | readonly string[]): void {
		const place = this.#places.get(row as WorkspaceId);
		// A place's standing is a `Standing`; a thing's ticks are the kind's tick names.
		if (place !== undefined) place.ticks = ticks as Standing;
		else this.#changeThing(row as ThingId, (thing) => ({ ...thing, ticks: ticks as readonly string[] }));
		this.#changed();
	}

	/** What the person may make at place `workspace` (`make` granted while it offers anything), sorted as `Makes` is. */
	setMakes(workspace: WorkspaceId, makes: Makes): void {
		this.#places.get(this.resolved(workspace))!.makes = makes.toSorted();
		this.#changed();
	}

	/** Sets who keeps thing `thing` from which config file (`null`: nobody), as a keeper's layer change does. */
	setKept(thing: ThingId, kept: KeptFrom | null): void {
		this.#changeThing(thing, (row) => ({ ...row, kept }));
		this.#changed();
	}

	/** Renames place or thing `row`. */
	rename(row: ThingOrWorkspaceId, name: string): void {
		const place = this.#places.get(row as WorkspaceId);
		if (place !== undefined) place.name = name;
		else this.#changeThing(row as ThingId, (thing) => ({ ...thing, name }));
		this.#changed();
	}

	/** Adds `place` (with what it holds) right below `parent`. */
	addChild(parent: WorkspaceId, place: StandInPlace): void {
		this.#add(place, this.resolved(parent));
		this.#changed();
	}

	/** Removes place `workspace` with everything below it. */
	removeChild(workspace: WorkspaceId): void {
		const place = this.#places.get(workspace);
		if (place === undefined) return;
		const parent = place.parent === null ? undefined : this.#places.get(place.parent);
		if (parent !== undefined) parent.children = parent.children.filter((child) => child !== workspace);
		this.#remove(place);
		this.#changed();
	}

	/** Sets the things living at `workspace`. */
	setThings(workspace: WorkspaceId, things: readonly StandInThing[]): void {
		this.#places.get(this.resolved(workspace))!.things = [...things];
		this.#fileMarks(things);
		this.#changed();
	}

	/** Sets the parties with a role at place `row`, or on thing `row`, as its Share lists them. */
	setPeople(row: ThingOrWorkspaceId, people: readonly StandInShareRow[]): void {
		const place = this.#places.get(this.resolved(row as WorkspaceId));
		if (place !== undefined) place.people = people;
		else this.#changeThing(row as ThingId, (thing) => ({ ...thing, people }));
		this.#changed();
	}

	/**
	 * Sets the Pi's people (the owners' All people, `Person`, the people picker; the signed-in person's own row is who
	 * they are, `me`).
	 */
	setPiPeople(people: readonly StandInPiPerson[]): void {
		this.#people = people;
		this.#changed();
	}

	/** Sets the Pi's groups with their members and the person's ticks on each. */
	setGroups(groups: readonly StandInGroup[]): void {
		this.#groups = groups;
		this.#changed();
	}

	/** Sets place `workspace`'s open invite links, each with the people it brought. */
	setInvites(workspace: WorkspaceId, invites: readonly StandInLink[]): void {
		this.#places.get(this.resolved(workspace))!.invites = invites;
		this.#changed();
	}

	/** Sets the archived places below `workspace` as its archive lists them. */
	setArchived(workspace: WorkspaceId, archived: readonly ArchivedRow[]): void {
		this.#places.get(this.resolved(workspace))!.archived = archived;
		this.#changed();
	}

	/** Sets Selection `selection`'s rows under `workspace`, in the order it shows them. */
	setRows(selection: string, workspace: WorkspaceId, rows: readonly ThingOrWorkspaceId[]): void {
		const key = selectionKey(selection, this.resolved(workspace));
		this.#selections.set(key, orderKeys(this.#selections.get(key) ?? NO_ROWS, rows));
		this.#changed();
	}

	/** Sets the person's value of `preference`. */
	setPreference(preference: Preference, value: JsonValue): void {
		this.storePreference(preference.name, preference.version, value);
	}

	/** Sets the person's stored value of preference `key` as `MyPreferences.set` stores it. */
	storePreference(key: string, version: number, value: JsonValue): void {
		this.#preferences.set(key, { version, value });
		this.#changed();
	}

	/** Files `seed` and the places below it, below `parent`. */
	#add(seed: StandInPlace, parent: WorkspaceId | null): void {
		const place: Place = {
			workspace: seed.workspace,
			kind: seed.kind,
			name: seed.name,
			parent,
			ticks: seed.ticks,
			opensWith: seed.opensWith ?? null,
			private: seed.private ?? false,
			showsThings: seed.showsThings ?? true,
			facts: { ...NO_FACTS, ...seed.facts },
			makes: seed.makes?.toSorted() ?? [],
			needs: seed.needs ?? {},
			roles: seed.roles ?? NO_ROLES,
			role: seed.role,
			people: seed.people ?? [],
			invites: seed.invites ?? [],
			archived: seed.archived ?? [],
			things: [...(seed.things ?? [])],
			children: (seed.children ?? []).map(({ workspace }) => workspace),
		};
		this.#places.set(place.workspace, place);
		if (parent !== null) {
			const above = this.#places.get(parent)!;
			if (!above.children.includes(place.workspace)) above.children.push(place.workspace);
		}
		if (seed.marks !== undefined) this.#marks.set(place.workspace, seed.marks);
		this.#fileMarks(place.things);
		for (const child of seed.children ?? []) this.#add(child, place.workspace);
	}

	/** Files the marks `things` carry, by thing; a thing carrying none keeps those set before. */
	#fileMarks(things: readonly StandInThing[]): void {
		for (const { thing, marks } of things) if (marks !== undefined) this.#marks.set(thing, marks);
	}

	/** Forgets `place` and everything below it. */
	#remove(place: Place): void {
		this.#places.delete(place.workspace);
		for (const child of place.children) this.#remove(this.#places.get(child)!);
	}

	/** The path rows from Pi down to `workspace` as the person sees them; none for a place the model doesn't have. */
	#path(workspace: WorkspaceId): PathRow[] | undefined {
		const rows: PathRow[] = [];
		let place = this.#places.get(workspace);
		if (place === undefined) return undefined;
		while (place !== undefined) {
			const { name, kind, opensWith } = place;
			rows.unshift({
				workspace: place.workspace,
				kind,
				name,
				present: typeof this.standing(place.workspace) !== "string",
				opensWith,
			});
			place = place.parent === null ? undefined : this.#places.get(place.parent);
		}
		return rows;
	}

	/** Every thing's row the person sees at `workspace` (present there): from Pi down, nearest last. */
	#thingRows(workspace: WorkspaceId): ThingListRow[] {
		const path = this.#path(workspace);
		if (path === undefined || typeof this.standing(workspace) === "string") return [];
		return path.flatMap(({ workspace: at }, level) =>
			this.#places.get(at)!.things.map(
				(thing): ThingListRow => ({
					thing: thing.thing,
					kind: thing.kind,
					implements: thing.implements ?? ("" as KindName),
					name: thing.name,
					view: thing.view ?? null,
					from: at === workspace ? null : at,
					level,
					hidden: thing.hidden ?? false,
					available: thing.available ?? true,
					// Let in by any tick on it (the things layer's rule); a row without one is a manager's bare row.
					letIn: (thing.ticks ?? NO_TICKS).length > 0,
					fixed: thing.fixed ?? false,
					kept: thing.kept ?? null,
					blocked: thing.blocked ?? null,
					shares: thing.shares ?? false,
					ticks: [...(thing.ticks ?? NO_TICKS)].sort(),
					places: thing.places ?? true,
				}),
			),
		);
	}

	/** Selection row `row` with order key `order`; none for a row the model doesn't have. */
	#selectionRow(row: ThingOrWorkspaceId, order: string): SelectionRow | undefined {
		const place = this.#places.get(row as WorkspaceId);
		const thing = place === undefined ? this.#thingAt(row as ThingId) : undefined;
		const shown =
			place !== undefined && place.parent !== null
				? { kind: place.kind, name: place.name, parent: place.parent, facts: place.facts }
				: thing !== undefined
					? {
							kind: thing.thing.kind,
							name: thing.thing.name,
							parent: thing.workspace,
							facts: { ...NO_FACTS, ...thing.thing.facts },
						}
					: undefined;
		if (shown === undefined) return undefined;
		// The seed's order is the Selection's: each row's order key (`orderKeys`), a text, is its one order field.
		return {
			row,
			kind: shown.kind,
			name: shown.name,
			parent: shown.parent,
			...shown.facts,
			kinds: place === undefined ? [] : kindsLetIn(place.things),
			marks: this.#marksOf(row),
			g: "",
			m1: false,
			n1: 0,
			s1: order,
			m2: false,
			n2: 0,
			s2: "",
			t: "",
		};
	}

	/** The person's marks on `row`. */
	#marksOf(row: ThingOrWorkspaceId): RowMarks {
		return this.#marks.get(row) ?? NO_MARKS;
	}

	/** The person's rung at `workspace`: their nearest own role row on the way from it up to Pi (none: no rung). */
	#roleAt(workspace: WorkspaceId): Rung | undefined {
		for (let place = this.#places.get(workspace); place !== undefined; place = this.#parentOf(place))
			if (place.role !== undefined) return place.role;
		return undefined;
	}

	/** The place right above `place` (none for Pi). */
	#parentOf(place: Place): Place | undefined {
		return place.parent === null ? undefined : this.#places.get(place.parent);
	}

	/** Thing `thing`'s seed and the place it lives at. */
	#thingAt(thing: ThingId): { readonly thing: StandInThing; readonly workspace: WorkspaceId } | undefined {
		for (const place of this.#places.values()) {
			const found = place.things.find((each) => each.thing === thing);
			if (found !== undefined) return { thing: found, workspace: place.workspace };
		}
		return undefined;
	}

	/** Thing `thing`'s seed changed by `change`, where it lives. */
	#changeThing(thing: ThingId, change: (seed: StandInThing) => StandInThing): void {
		const at = this.#thingAt(thing);
		if (at === undefined) throw new Error(`stand-ins: no place or thing ${thing}`);
		const place = this.#places.get(at.workspace)!;
		place.things = place.things.map((each) => (each.thing === thing ? change(each) : each));
	}

	/** The value answering `key`, made at its first read. */
	#value<T extends JsonValue>(key: string, compute: () => T): StandInValue<T> {
		let kept = this.#values.get(key);
		if (kept === undefined) {
			kept = { source: new StandInValue<JsonValue>(compute()), compute };
			this.#values.set(key, kept);
		}
		// The map keeps each question's value with its type erased; this key's is `T`, the `compute` that made it.
		return kept.source as unknown as StandInValue<T>;
	}

	/** The rows answering `key` in `order`, made at their first read. */
	#rowsOf<S extends Schema>(
		key: string,
		order: OrderedMember<S>,
		compute: () => readonly Static<S>[],
	): StandInRows<S> {
		let kept = this.#rows.get(key);
		if (kept === undefined) {
			kept = { source: new StandInRows(order, compute()), compute };
			// The map keeps each question's rows with its own schema erased; this key's are `S`'s.
			this.#rows.set(key, kept as unknown as KeptRows);
		}
		return kept.source as unknown as StandInRows<S>;
	}

	/** The model changed: every answer read so far is computed again, and told where it changed. */
	#changed(): void {
		for (const { source, compute } of this.#values.values()) source.set(compute());
		for (const { source, compute } of this.#rows.values()) source.set(compute());
	}
}

/** One question's value and how it is computed, its type erased (`#value` knows it). */
type KeptValue = { readonly source: StandInValue<JsonValue>; readonly compute: () => JsonValue };

/** One question's rows and how they are computed, their schema erased (`#rowsOf` knows it). */
type KeptRows = { readonly source: StandInRows<Schema>; readonly compute: () => readonly Static<Schema>[] };

const DENIED = { kind: "denied" } as const;

const NO_MARKS: RowMarks = {};

const NO_TICKS: readonly string[] = [];

const NOTHING_TO_MAKE: Makes = [];

const NO_ROWS: ReadonlyMap<ThingOrWorkspaceId, string> = new Map();

/** No grant on a thing: no ticks, of no kind. */
const NO_GRANT: ThingGrant = { ticks: [], kind: NO_KIND, name: "" };

const NO_PREFERENCE = { version: 0, value: null } as const;

/** No group: not in the Pi, no ticks. */
const NO_GROUP: GroupGrant = { seeded: false, ticks: [] };

/** A Selection's rows' key in the model: its name and workspace. */
function selectionKey(selection: string, workspace: WorkspaceId): string {
	return `${selection}:${workspace}`;
}

/**
 * The order keys of a Selection's `rows` (in the order it shows them), given the keys `before` of the rows it showed:
 * the rows that keep their order among themselves keep their keys (the longest run of rows kept in order), so a list's
 * window, whose end is a position, sees them where they were, as the real Selection keeps a remaining row's order
 * fields; a run of rows new or moved gets keys between its neighbours' (before the first, after the last), spread by
 * halving the gap, so a run of n rows takes keys of about log n digits. Keys are texts compared by code unit (Chord's
 * order of a text field), so there is always one between two others, however many rows go into one place.
 */
function orderKeys(
	before: ReadonlyMap<ThingOrWorkspaceId, string>,
	rows: readonly ThingOrWorkspaceId[],
): ReadonlyMap<ThingOrWorkspaceId, string> {
	const kept = keptInOrder(rows.map((row) => before.get(row)));
	const keys: string[] = [];
	let at = 0;
	while (at < rows.length) {
		if (kept.has(at)) {
			keys[at] = before.get(rows[at]!)!;
			at += 1;
			continue;
		}
		// A run of rows to key, from `at` up to the next kept one (none: the end), between its neighbours' keys.
		let end = at;
		while (end < rows.length && !kept.has(end)) end += 1;
		keyRun(keys, at, end, at === 0 ? "" : keys[at - 1]!, end === rows.length ? undefined : before.get(rows[end]!));
		at = end;
	}
	return new Map(rows.map((row, place) => [row, keys[place]!]));
}

/** Fills `keys` from `from` up to `to` with keys rising above `low`, below `high`: the middle first, then each half. */
function keyRun(keys: string[], from: number, to: number, low: string, high: string | undefined): void {
	if (from === to) return;
	const middle = (from + to) >> 1;
	const key = keyBetween(low, high);
	keys[middle] = key;
	keyRun(keys, from, middle, low, key);
	keyRun(keys, middle + 1, to, key, high);
}

/**
 * The places in `keys` (each a row's key before, none for a row new) of the longest run whose keys rise: the rows that
 * keep their order among themselves (O(n log n)).
 */
function keptInOrder(keys: readonly (string | undefined)[]): ReadonlySet<number> {
	// `tails[l]`: the place ending the best run of length l + 1 found so far; `previous`: each place's run predecessor.
	const tails: number[] = [];
	const previous = new Map<number, number | undefined>();
	keys.forEach((key, at) => {
		if (key === undefined) return;
		let low = 0;
		let high = tails.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (keys[tails[middle]!]! < key) low = middle + 1;
			else high = middle;
		}
		previous.set(at, low === 0 ? undefined : tails[low - 1]);
		tails[low] = at;
	});
	const kept = new Set<number>();
	for (let at = tails.at(-1); at !== undefined; at = previous.get(at)) kept.add(at);
	return kept;
}

/** The digits of an order key, in their code units' order. */
const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

/**
 * A key above `low` (`""`: none below) and below `high` (none above), keys being fractions in `DIGITS` that never end
 * in its first digit, so one always lies between two (the midpoint digit, else one digit more).
 */
function keyBetween(low: string, high: string | undefined): string {
	if (high !== undefined) {
		// Their common prefix, `low` read as ending in zeros.
		let common = 0;
		while ((low[common] ?? DIGITS[0]) === high[common]) common += 1;
		if (common > 0) return high.slice(0, common) + keyBetween(low.slice(common), high.slice(common));
	}
	const below = low === "" ? 0 : DIGITS.indexOf(low[0]!);
	const above = high === undefined ? DIGITS.length : DIGITS.indexOf(high[0]!);
	if (above - below > 1) return DIGITS[Math.round((below + above) / 2)]!;
	// Adjacent digits: `high`'s first digit is above `low` where `high` goes on, else one more digit after `low`'s.
	if (high !== undefined && high.length > 1) return high.slice(0, 1);
	return DIGITS[below]! + keyBetween(low.slice(1), undefined);
}

/** A stand-in place's own access: not Private, no role set there (`RowAccess`). */
const NO_ACCESS = { private: false, count: 0, elevated: 0 } as const;

/**
 * The kinds of `things` (a place's, as seeded) a child row shows (`ChildPresence`'s `kinds`): those the person is let
 * in on (ticks on them), fixed ones left out; sorted, each once.
 */
function kindsLetIn(things: readonly StandInThing[]): KindName[] {
	const kinds = new Set<KindName>();
	for (const thing of things) if (thing.fixed !== true && (thing.ticks?.length ?? 0) > 0) kinds.add(thing.kind);
	return [...kinds].sort();
}
