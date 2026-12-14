// The things layer's people lists as a page stand-in's server serves them (`servePeople`), from its model (`model.ts`):
// a place's or a thing's parties (`ShareList`), its open invite links (`InviteLinks`), its archive (`ArchivedList`,
// paged as the real one is), the places the person has a role in (`RolePlaces`), the pickers (`PickerList`,
// `AgentsPicker`), the owners' lists (`AllPeople`, `AllGroups`, `AllInviteLinks`), a person (`Person`) and a group
// (`Group`). Rows as the lists show them (the seed's: no World rules); admitted as the things layer admits them: a list
// of a place to a person present there (Share's links, the pickers: with Share; the archive and `RolePlaces`: present
// or inert), the owners' lists to an owner, a person to themselves (with Rename) and to an owner, a group to anyone
// while the seed has it (with the ticks it gives). Every method is recorded as it is called (`ArchivedList.more` loading
// the next page) and the others answered by the test.

import {
	type AdmitSelf,
	AllPeople,
	ArchivedList,
	allow,
	constant,
	type FacetHost,
	Group,
	GroupId,
	oneOf,
	type P4Principal,
	Person,
	PersonId,
	str,
	ThingId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { DENIED } from "../../../../things/admission.ts";
import { PAGE } from "../../../../things/list-objects.ts";
import {
	AgentsPicker,
	AllGroups,
	AllInviteLinks,
	ArchivedRowOrder,
	InviteLinks,
	LinkRowOrder,
	PickerList,
	PickerRowOrder,
	PiGroupRowOrder,
	PiLinkRowOrder,
	PiPersonRowOrder,
	RolePlaceRowOrder,
	RolePlaces,
	ShareList,
	ShareRowOrder,
} from "../../../../things/lists.ts";
import type { StandInCalls } from "./calls.ts";
import type { StandInModel } from "./model.ts";
import type { StandInPerson } from "./objects.ts";
import { PlaceGrants } from "./objects.ts";
import { GroupMemberOrder, PersonGroupOrder } from "./people-orders.ts";
import { standInsPlugin } from "./plugin.ts";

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

/** A place's archived places below, the source of `ArchivedList.list`. */
const ArchivedRows = standInsPlugin.local("archived-rows", {
	version: 1,
	params: { workspace: WorkspaceId },
	members: { rows: ArchivedRowOrder },
});

/** The places the person has a role in, the source of `RolePlaces.list`. */
const RolePlaceRows = standInsPlugin.local("role-place-rows", {
	version: 1,
	params: { under: WorkspaceId, kinds: str(), makes: str() },
	members: { rows: RolePlaceRowOrder },
});

/** What the picker offers for a purpose, the source of `PickerList.list`. */
const PickerRows = standInsPlugin.local("picker-rows", {
	version: 1,
	params: { purpose: oneOf("people", "inviteGroup") },
	members: { rows: PickerRowOrder },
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

/** Serves the things layer's people lists from `model` on `host`, the person `person`, their methods through `calls`. */
export function servePeople(
	host: FacetHost<P4Principal>,
	model: StandInModel,
	person: StandInPerson,
	calls: StandInCalls,
): void {
	serveSources(host, model);
	/** Admits a person standing at the list's place as `admits` says, live, as the things layer's admissions follow it. */
	const at =
		(admits: (grant: { readonly standing: string; readonly ticks: readonly string[] }) => boolean) =>
		({ workspace }: { readonly workspace: WorkspaceId }, _principal: P4Principal, self: AdmitSelf) =>
			self.derive([self.get(PlaceGrants, { workspace: model.resolved(workspace) }).grant], ([grant]) =>
				admits(grant) ? PRESENT : DENIED,
			);
	const present = at(({ standing }) => standing === "present");
	const sharer = at(({ standing, ticks }) => standing === "present" && ticks.includes("share"));
	const reached = at(({ standing }) => standing !== "none");
	const owner = () => constant(person.owner ? PRESENT : DENIED);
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
		({ under, kinds, makes }, _principal, _admitted, self) => ({
			list: self.list("list", self.get(RolePlaceRows, { under, kinds, makes }).rows).value,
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
	host.serve(
		AgentsPicker,
		(params) => ({
			agents: (args, ctx) => calls.answer({ contract: AgentsPicker.name, params, method: "agents", args }, ctx),
		}),
		{ admit: sharer },
	);
	host.serve(
		AllPeople,
		(params, _principal, _admitted, self) => ({
			list: self.list("list", self.get(PiRows, {}).people).value,
			removePerson: (args, ctx) =>
				calls.answer({ contract: AllPeople.name, params, method: "removePerson", args }, ctx),
			setOwner: (args, ctx) => calls.answer({ contract: AllPeople.name, params, method: "setOwner", args }, ctx),
		}),
		{ admit: owner },
	);
	host.serve(
		AllGroups,
		(_params, _principal, _admitted, self) => ({ list: self.list("list", self.get(PiRows, {}).groups).value }),
		{ admit: owner },
	);
	host.serve(
		AllInviteLinks,
		(_params, _principal, _admitted, self) => ({ list: self.list("list", self.get(PiRows, {}).links).value }),
		{ admit: owner },
	);
	host.serve(
		Person,
		(params, _principal, _admitted, self) => ({
			// The person themself (the page's) when the Pi's people don't name them.
			info: constant(
				model.person(params.person) ?? { person: person.person, name: person.name, owner: person.owner },
			),
			groups: self.list("groups", self.get(PersonGroupRows, { person: params.person }).rows).value,
			renamePerson: (args, ctx) =>
				calls.answer({ contract: Person.name, params, method: "renamePerson", args }, ctx),
		}),
		{
			admit: ({ person: someone }) =>
				constant(
					someone === person.person
						? allow({ granted: RENAME })
						: person.owner && model.person(someone) !== undefined
							? allow({ granted: NO_RENAME })
							: DENIED,
				),
		},
	);
	host.serve(
		Group,
		(params, _principal, { info }, self) => {
			const answer = (method: string) => (args: unknown, ctx: Parameters<typeof calls.answer>[1]) =>
				calls.answer({ contract: Group.name, params, method, args }, ctx);
			return {
				info: constant(info),
				members: self.list("members", self.get(MemberRows, { group: params.group }).rows).value,
				addMember: answer("addMember"),
				removeMember: answer("removeMember"),
				renameGroup: answer("renameGroup"),
			};
		},
		{
			admit: ({ group }) => {
				const seed = model.group(group);
				return constant(seed === undefined ? DENIED : allow({ granted: [...(seed.ticks ?? [])], info: seed.info }));
			},
		},
	);
}

/** The lists' sources: each one of the model's answers, ordered. */
function serveSources(host: FacetHost<P4Principal>, model: StandInModel): void {
	host.serve(ShareRows, ({ workspace, thing }, self) => ({
		// A thing's parties when one is asked (`""`: none), else the place's.
		rows: model.sharing(thing === "" ? workspace : thing).ordered(self),
	}));
	host.serve(LinkRows, ({ workspace }, self) => ({ rows: model.invites(workspace).ordered(self) }));
	host.serve(ArchivedRows, ({ workspace }, self) => ({ rows: model.archived(workspace).ordered(self) }));
	host.serve(RolePlaceRows, ({ under, kinds, makes }, self) => ({
		rows: model.rolePlaces(under, kinds, makes).ordered(self),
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
}

/** A list's admission for whoever it admits. */
const PRESENT = allow({});

/** `Person`'s tick for the person themself, and none for an owner. */
const RENAME: "rename"[] = ["rename"];
const NO_RENAME: "rename"[] = [];
