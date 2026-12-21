// The things layer's people lists as a page stand-in's server serves them (`servePeople`), from its model (`model.ts`):
// a place's or a thing's parties (`ShareList`), its open invite links (`InviteLinks`), its archive (`ArchivedList`,
// paged as the real one is), the places the person has a role in (`RolePlaces`), the pickers (`PickerList`,
// `AgentsPicker`), the owners' lists (`AllPeople`, `AllGroups`, `AllInviteLinks`), a person (`Person`) and a group
// (`Group`). Rows as the lists show them (the seed's: no World rules); admitted as the things layer admits them: a list
// of a place to a person present there (Share's links, the pickers: with Share; the archive and `RolePlaces`: present
// or inert), the owners' lists to an owner, a person of the Pi's people to themselves (with Rename) and to an owner, a
// group to anyone while the seed has it (with the ticks it gives), each following the model live (a person or a group
// gone, an owner unmade). `PI_WORKSPACE` stands for Pi where the things layer resolves it (the archive, `RolePlaces`),
// not where its admission takes the place's id as given (Share's lists, the pickers). Every method is recorded as it is
// called (`ArchivedList.more` loading the next page) and the others answered by the test.

import {
	AllPeople,
	ArchivedList,
	allow,
	arr,
	bool,
	type Context,
	type FacetHost,
	Group,
	GroupId,
	type KindName,
	method,
	obj,
	oneOf,
	Person,
	PersonId,
	type PiRoamPrincipal,
	str,
	ThingId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DENIED } from "../../../../things/admission.ts";
import { GroupInfo } from "../../../../things/group.ts";
import { PAGE } from "../../../../things/list-objects.ts";
import {
	AgentPickRowOrder,
	AgentsPicker,
	AllGroups,
	AllInviteLinks,
	ArchivedRowOrder,
	InviteLink,
	InviteLinks,
	LinkPersonOrder,
	LinkRowOrder,
	PartyInherited,
	PersonRoleRowOrder,
	PersonRoles,
	PickerList,
	PickerRowOrder,
	PiGroupRowOrder,
	PiLinkRowOrder,
	PiPersonRowOrder,
	PrivateLeavingOrder,
	PrivatePreview,
	RolePlaceRowOrder,
	RolePlaces,
	ShareList,
	ShareRowOrder,
} from "../../../../things/lists.ts";
import { PersonInfo } from "../../../../things/person.ts";
import type { StandInCalls } from "./calls.ts";
import type { GroupInfoRow, StandInModel } from "./model.ts";
import { admitAt, admitAtId, admitOwner } from "./objects.ts";
import { GroupMemberOrder, PersonGroupOrder } from "./people-orders.ts";
import { standInsPlugin } from "./plugin.ts";
import { StandInRows } from "./sources.ts";

/** A place's or a thing's parties, the source of `ShareList.list`. */
const ShareRows = standInsPlugin.local("share-rows", {
	version: 1,
	params: { workspace: WorkspaceId, thing: ThingId },
	members: { rows: ShareRowOrder },
});

/** A place's open invite links, the source of `InviteLinks.list`. */
const LinkRows = standInsPlugin.local("link-rows", {
	version: 1,
	params: { workspace: WorkspaceId },
	members: { rows: LinkRowOrder },
});

/** The people one open link of a place brought, the source of `InviteLink.people`. */
const LinkPeopleRows = standInsPlugin.local("link-people-rows", {
	version: 1,
	params: { workspace: WorkspaceId, invite: str() },
	members: { rows: LinkPersonOrder },
});

/** The parties Private would stop at a place, the source of `PrivatePreview.leaving`. */
const PrivateLeavingRows = standInsPlugin.local("private-leaving-rows", {
	version: 1,
	params: { workspace: WorkspaceId },
	members: { rows: PrivateLeavingOrder },
});

/** One person's role rows, the source of `PersonRoles.roles`. */
const PersonRoleRows = standInsPlugin.local("person-role-rows", {
	version: 1,
	params: { person: PersonId },
	members: { rows: PersonRoleRowOrder },
});

/** A place's archived places below, the source of `ArchivedList.list`. */
const ArchivedRows = standInsPlugin.local("archived-rows", {
	version: 1,
	params: { workspace: WorkspaceId },
	members: { rows: ArchivedRowOrder },
});

/** The places the person has a role in, the source of `RolePlaces.list`. */
const RolePlaceRows = standInsPlugin.local("role-place-rows", {
	version: 1,
	params: { under: WorkspaceId, kind: str(), containers: bool(), makes: str() },
	members: { rows: RolePlaceRowOrder },
});

/** What the picker offers for a purpose, the source of `PickerList.list`. */
const PickerRows = standInsPlugin.local("picker-rows", {
	version: 1,
	params: { purpose: oneOf("people", "inviteGroup") },
	members: { rows: PickerRowOrder },
});

/**
 * The seeded agents the agents picker offers one screen in one workspace, for the query `search` set last
 * (`AgentsPicker`).
 */
const AgentRows = standInsPlugin.local("agent-rows", {
	version: 1,
	params: { workspace: WorkspaceId, screen: str(), parent: WorkspaceId },
	members: { rows: AgentPickRowOrder, search: method(obj({ query: str() })) },
});

/** The owners' lists' rows: the Pi's people, groups and invite links. */
const PiRows = standInsPlugin.local("pi-rows", {
	version: 1,
	params: {},
	members: { people: PiPersonRowOrder, groups: PiGroupRowOrder, links: PiLinkRowOrder },
});

/** A person's groups, the source of `Person.groups`. */
const PersonGroupRows = standInsPlugin.local("person-group-rows", {
	version: 1,
	params: { person: PersonId },
	members: { rows: PersonGroupOrder },
});

/** A group's members, the source of `Group.members`. */
const MemberRows = standInsPlugin.local("member-rows", {
	version: 1,
	params: { group: GroupId },
	members: { rows: GroupMemberOrder },
});

/** A person of the Pi's people: what `Person` admits them with and shows of them. */
const PersonSeeds = standInsPlugin.local("person-seeds", {
	version: 1,
	params: { person: PersonId },
	members: { access: oneOf("self", "owner", "none"), info: PersonInfo },
});

/** A group of the Pi: what `Group` admits it with and shows of it. */
const GroupSeeds = standInsPlugin.local("group-seeds", {
	version: 1,
	params: { group: GroupId },
	members: { grant: obj({ seeded: bool(), ticks: arr(str()) }), info: GroupInfo },
});

/** Serves the things layer's people lists from `model` on `host`, their methods through `calls`. */
export function servePeople(
	host: FacetHost<PiRoamPrincipal>,
	model: StandInModel,
	calls: StandInCalls,
	containers: ReadonlySet<KindName>,
): void {
	serveSources(host, model, containers);
	// Share's list and the pickers look the place up by the id as given; the archive and `RolePlaces` by standing.
	const present = admitAtId(({ standing }) => standing === "present");
	const sharer = admitAtId(({ standing, ticks }) => standing === "present" && ticks.includes("share"));
	const reached = admitAt(model, ({ standing }) => standing !== "none");
	host.serve(
		ShareList,
		({ workspace, thing }, _principal, _admitted, self) => ({
			list: self.list("list", self.get(ShareRows, { workspace, thing }).rows).value,
		}),
		{ admit: present },
	);
	host.serve(
		InviteLinks,
		({ workspace }, _principal, _admitted, self) => ({
			list: self.list("list", self.get(LinkRows, { workspace }).rows).value,
		}),
		{ admit: sharer },
	);
	host.serve(
		PrivatePreview,
		({ workspace }, _principal, _admitted, self) => ({
			leaving: self.list("leaving", self.get(PrivateLeavingRows, { workspace }).rows).value,
		}),
		{ admit: sharer },
	);
	host.serve(
		PartyInherited,
		({ workspace, thing, party }, _principal, _admitted, self) => ({
			inherited: model.inherited(workspace, thing, party).watch(self),
		}),
		{ admit: sharer },
	);
	host.serve(
		InviteLink,
		({ workspace, invite }, _principal, _admitted, self) => ({
			people: self.list("people", self.get(LinkPeopleRows, { workspace, invite }).rows).value,
		}),
		{ admit: sharer },
	);
	host.serve(
		ArchivedList,
		(params, _principal, _admitted, self) => {
			const list = self.list("list", self.get(ArchivedRows, { workspace: params.workspace }).rows, { first: PAGE });
			return {
				list: list.value,
				more: (ctx) => {
					calls.record({ contract: ArchivedList.name, params, method: "more", args: undefined });
					return list.more(ctx);
				},
			};
		},
		{ admit: reached },
	);
	host.serve(
		RolePlaces,
		// A page asks for no activity (`useRolePlaces`): its rows carry none.
		({ under, kind, containers, makes }, _principal, _admitted, self) => ({
			list: self.list("list", self.get(RolePlaceRows, { under, kind, containers, makes }).rows).value,
		}),
		{ admit: ({ under }, principal, self) => reached({ workspace: under }, principal, self) },
	);
	host.serve(
		PickerList,
		({ purpose }, _principal, _admitted, self) => ({
			list: self.list("list", self.get(PickerRows, { purpose }).rows).value,
		}),
		{ admit: sharer },
	);
	host.serve(AgentRows, ({ parent }, self) => {
		const typed = self.writable("");
		return {
			// The seed is fixed: each query's rows are made for its attachment, kept by nothing after it.
			rows: self.ordered(typed, async (query, observer, context) =>
				new StandInRows(AgentPickRowOrder, model.agents(query, parent)).attach(observer, context),
			),
			search: async ({ query }) => {
				typed.set(query);
				return null;
			},
		};
	});
	host.serve(
		AgentsPicker,
		(params, _principal, _admitted, self) => {
			const source = self.get(AgentRows, params);
			const list = self.list("list", source.rows, { first: PAGE });
			return {
				list: list.value,
				more: (ctx) => list.more(ctx),
				search: async (args, ctx) => {
					calls.record({ contract: AgentsPicker.name, params, method: "search", args });
					return source.search(args, ctx);
				},
			};
		},
		{ admit: sharer },
	);
	host.serve(
		AllPeople,
		(params, _principal, _admitted, self) => ({
			list: self.list("list", self.get(PiRows, {}).people).value,
			removePerson: (args, ctx) =>
				calls.answer({ contract: AllPeople.name, params, method: "removePerson", args }, ctx),
			revokeDirectAccess: (args, ctx) =>
				calls.answer({ contract: AllPeople.name, params, method: "revokeDirectAccess", args }, ctx),
			setOwner: (args, ctx) => calls.answer({ contract: AllPeople.name, params, method: "setOwner", args }, ctx),
		}),
		{ admit: admitOwner },
	);
	host.serve(
		PersonRoles,
		({ person }, _principal, _admitted, self) => ({
			roles: self.list("roles", self.get(PersonRoleRows, { person }).rows).value,
		}),
		{ admit: admitOwner },
	);
	host.serve(
		AllGroups,
		(_params, _principal, _admitted, self) => ({ list: self.list("list", self.get(PiRows, {}).groups).value }),
		{ admit: admitOwner },
	);
	host.serve(
		AllInviteLinks,
		(_params, _principal, _admitted, self) => ({ list: self.list("list", self.get(PiRows, {}).links).value }),
		{ admit: admitOwner },
	);
	host.serve(
		Person,
		(params, _principal, _admitted, self) => ({
			info: self.get(PersonSeeds, { person: params.person }).info,
			groups: self.list("groups", self.get(PersonGroupRows, { person: params.person }).rows).value,
			renamePerson: (args, ctx) =>
				calls.answer({ contract: Person.name, params, method: "renamePerson", args }, ctx),
		}),
		{
			// Only a person of the Pi's people: themself with Rename, an owner without.
			admit: ({ person }, _principal, self) =>
				self.derive([self.get(PersonSeeds, { person }).access], ([access]) =>
					access === "self"
						? allow({ granted: RENAME })
						: access === "owner"
							? allow({ granted: NO_RENAME })
							: DENIED,
				),
		},
	);
	host.serve(
		Group,
		(params, _principal, _admitted, self) => {
			const answer = (method: string) => (args: unknown, ctx: Context) =>
				calls.answer({ contract: Group.name, params, method, args }, ctx);
			return {
				info: self.get(GroupSeeds, { group: params.group }).info,
				members: self.list("members", self.get(MemberRows, { group: params.group }).rows).value,
				addMember: answer("addMember"),
				removeMember: answer("removeMember"),
				renameGroup: answer("renameGroup"),
			};
		},
		{
			admit: ({ group }, _principal, self) => {
				const seed = self.get(GroupSeeds, { group });
				// The info of its first allow, kept as the real admission keeps it: a rename follows in `info` and
				// re-admits nobody (only the group's presence and the ticks change the admission).
				let first: GroupInfoRow | undefined;
				return self.derive([seed.grant, seed.info], ([{ seeded, ticks }, info]) => {
					if (!seeded) return DENIED;
					first ??= info;
					// The seed's ticks are Group's (`StandInGroup.ticks`).
					return allow({ granted: ticks as "change"[], info: first });
				});
			},
		},
	);
}

/** The lists' sources: each one of the model's answers, ordered. */
function serveSources(host: FacetHost<PiRoamPrincipal>, model: StandInModel, containers: ReadonlySet<KindName>): void {
	host.serve(ShareRows, ({ workspace, thing }, self) => ({
		// A thing's parties when one is asked (`""`: none), else the place's.
		rows: model.sharing(workspace, thing).ordered(self),
	}));
	host.serve(LinkRows, ({ workspace }, self) => ({ rows: model.invites(workspace).ordered(self) }));
	host.serve(PersonRoleRows, ({ person }, self) => ({ rows: model.personRoles(person).ordered(self) }));
	host.serve(PrivateLeavingRows, ({ workspace }, self) => ({ rows: model.leaving(workspace).ordered(self) }));
	host.serve(LinkPeopleRows, ({ workspace, invite }, self) => ({
		rows: model.linkPeople(workspace, invite).ordered(self),
	}));
	host.serve(ArchivedRows, ({ workspace }, self) => ({ rows: model.archived(workspace).ordered(self) }));
	host.serve(RolePlaceRows, ({ under, kind, containers: holding, makes }, self) => ({
		rows: model.rolePlaces(under, kind, holding ? containers : undefined, makes).ordered(self),
	}));
	host.serve(PickerRows, ({ purpose }, self) => ({
		rows: model.picker(purpose).ordered(self),
	}));
	host.serve(PiRows, (_params, self) => ({
		people: model.people().ordered(self),
		groups: model.groups().ordered(self),
		links: model.allInvites().ordered(self),
	}));
	host.serve(PersonGroupRows, ({ person }, self) => ({ rows: model.personGroups(person).ordered(self) }));
	host.serve(MemberRows, ({ group }, self) => ({ rows: model.groupMembers(group).ordered(self) }));
	host.serve(PersonSeeds, ({ person }, self) => ({
		access: model.personAccess(person).watch(self),
		info: model.personInfo(person).watch(self),
	}));
	host.serve(GroupSeeds, ({ group }, self) => ({
		grant: model.groupGrant(group).watch(self),
		info: model.groupInfo(group).watch(self),
	}));
}

/** `Person`'s tick for the person themself, and none for an owner. */
const RENAME: "rename"[] = ["rename"];
const NO_RENAME: "rename"[] = [];
