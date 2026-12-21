// The things layer's objects as a page stand-in's server serves them (`serveStandIns`), from its model (`model.ts`):
// `Workspace` (its info, what the person may make there, the places right below, its row's facts), the things lists
// (`ThingsList`, `ManagedThingsList`), what placing a thing asks (`PlaceNeeds`), a Selection's list (`SelectionList`,
// paged as the real one is), `Locate`, `TargetNames`, `Me` (who the page is signed in as: their row of the Pi's people
// while it has one, live), `MyMarks`, `DefaultApp` (Set for an owner, live), `ThingKindsView` (the kinds the test
// names, `kinds.ts`), `FilePolicy` (the seeded kinds' locks and defaults), `PublicBase` (where others reach the Pi),
// the person's preferences (`MyPreferences`) and Chord's `LocaleChoice` (no pick). Each admits the person by the ticks
// the model gives them there, live, as the things layer's admissions follow its answers, so a ticks change re-admits
// and the page sees the grant change; a list is a Chord list over an ordered source of the model's rows, as the World's
// are. Every method call is recorded (`StandInCalls`) as it is made: one writing the person's own data (`MyMarks.set`,
// `MyPreferences.set`) changes the model, so the page sees it as it would its server's; `SelectionList.more` loads the
// list's next page; every other is answered by the test.

import { LocaleChoice } from "@earendil-works/chord";
import {
	type AdmitSelf,
	type AnyKind,
	allow,
	arr,
	type Context,
	constant,
	type FacetHost,
	type JsonValue,
	KindName,
	obj,
	oneOf,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	str,
	ThingId,
	type TickName,
	WorkspaceId,
	type WorkspaceKind,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { DENIED } from "../../../../things/admission.ts";
import { DefaultApp } from "../../../../things/default-app.ts";
import { FilePolicy, type FilePolicyRow } from "../../../../things/file-policy.ts";
import { ThingKindsView } from "../../../../things/kinds-view.ts";
import {
	ChildRowOrder,
	ManagedRowOrder,
	ManagedThingsList,
	SelectionList,
	ThingRowOrder,
	ThingsList,
} from "../../../../things/lists.ts";
import { Locate } from "../../../../things/locate.ts";
import { MyMarks } from "../../../../things/marks.ts";
import { Me, MeValue } from "../../../../things/me.ts";
import { PublicBase } from "../../../../things/public-base.ts";
import { SELECTION_PAGE } from "../../../../things/selection-list.ts";
import { SelectionRowOrder } from "../../../../things/selection-spec.ts";
import { TargetNames, TargetThingOrder, TargetWorkspaceOrder } from "../../../../things/target-names.ts";
import { PlaceNeeds } from "../../../../things/thing-place.ts";
import { Workspace } from "../../../../things/workspace.ts";
import type { StandInCalls } from "./calls.ts";
import { containerKinds, kindsViewOf } from "./kinds.ts";
import type { PlaceGrant, StandInModel, StandInPerson } from "./model.ts";
import { standInsPlugin } from "./plugin.ts";

/** How the person stands at a place (`StandInModel.grant`), what the admissions of the objects held there follow. */
export const PlaceGrants = standInsPlugin.local("place-grants", {
	version: 1,
	params: { workspace: WorkspaceId },
	members: { grant: obj({ standing: oneOf("present", "inert", "none"), ticks: arr(str()) }) },
});

/**
 * The person's ticks on a thing seen from a place, its kind and its name: what a kind's stand-in admits by (`standIn`).
 */
export const ThingGrants = standInsPlugin.local("thing-grants", {
	version: 1,
	params: { workspace: WorkspaceId, thing: ThingId },
	members: { grant: obj({ ticks: arr(str()), kind: KindName, name: str() }) },
});

/** A place's children's rows, the source of `Workspace.children`. */
const ChildRows = standInsPlugin.local("child-rows", {
	version: 1,
	params: { workspace: WorkspaceId },
	members: { rows: ChildRowOrder },
});

/** Where a list's things come from, as `ThingsList` takes it: both, here or above. */
const From = oneOf("", "here", "above");

/** A things list's rows, the source of `ThingsList.list`. */
const ThingRows = standInsPlugin.local("thing-rows", {
	version: 1,
	params: { workspace: WorkspaceId, kind: KindName, from: From },
	members: { rows: ThingRowOrder },
});

/** The management listing's rows, the source of `ManagedThingsList.list`. */
const ManagedRows = standInsPlugin.local("managed-rows", {
	version: 1,
	params: { workspace: WorkspaceId, kind: KindName, from: From },
	members: { rows: ManagedRowOrder },
});

/** A `TargetNames` chunk's rows, the source of its lists. */
const TargetNameRows = standInsPlugin.local("target-name-rows", {
	version: 1,
	params: { workspaces: str(), things: str() },
	members: { workspaces: TargetWorkspaceOrder, things: TargetThingOrder },
});

/** A Selection's rows under a workspace, the source of `SelectionList.list`. */
const SelectionRows = standInsPlugin.local("selection-rows", {
	version: 1,
	params: { selection: str(), workspace: WorkspaceId },
	members: { rows: SelectionRowOrder },
});

/** Who the page is signed in as (`StandInModel.me`): what `Me` answers, and whether they are an owner. */
export const SignedInRows = standInsPlugin.local("signed-in", {
	version: 1,
	params: {},
	members: { me: MeValue },
});

/** A list's admission for a person it admits. */
export const PRESENT = allow({});

/** An admission of a place's object, by the person's standing at the place it names. */
type AdmitAt = (
	params: { readonly workspace: WorkspaceId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
) => ReturnType<typeof admitStanding>;

/**
 * An admission of a person standing at the object's place (`workspace`) as `admits` says, live, as the things layer's
 * admissions follow it; `PI_WORKSPACE` stands for Pi, as the things layer's standing resolves it.
 */
export function admitAt(model: StandInModel, admits: (grant: PlaceGrant) => boolean): AdmitAt {
	return ({ workspace }, _principal, self) => admitStanding(model.resolved(workspace), admits, self);
}

/**
 * `admitAt` for an object whose real admission looks its place up among the places' grants by the id as given:
 * `PI_WORKSPACE` names no place there, so it is refused.
 */
export function admitAtId(admits: (grant: PlaceGrant) => boolean): AdmitAt {
	return ({ workspace }, _principal, self) =>
		workspace === PI_WORKSPACE ? constant(DENIED) : admitStanding(workspace, admits, self);
}

/** The admission of a person standing at `workspace` (an id the model has, not `PI_WORKSPACE`) as `admits` says, live. */
function admitStanding(workspace: WorkspaceId, admits: (grant: PlaceGrant) => boolean, self: AdmitSelf) {
	return self.derive([self.get(PlaceGrants, { workspace }).grant], ([grant]) =>
		// The grant's ticks are the Workspace's (`StandInModel.grant`).
		admits(grant as PlaceGrant) ? PRESENT : DENIED,
	);
}

/** Whether `me` is an owner. */
function ownerOf(me: MeValue): boolean {
	return me.kind === "person" && me.owner;
}

/** An admission of an owner (`StandInModel.me`), live: an owner made or unmade is admitted or denied at once. */
export function admitOwner(_params: unknown, _principal: PiRoamPrincipal, self: AdmitSelf) {
	return self.derive([self.get(SignedInRows, {}).me], ([me]) => (ownerOf(me) ? PRESENT : DENIED));
}

/**
 * Serves the things layer's objects from `model` on `host`, the person `person`, their methods through `calls`, the
 * kinds, file policy and public base as the test seeds them.
 */
export function serveStandIns(
	host: FacetHost<PiRoamPrincipal>,
	model: StandInModel,
	person: StandInPerson,
	calls: StandInCalls,
	seed: {
		readonly kinds: readonly AnyKind[];
		readonly workspaceKinds: readonly WorkspaceKind[];
		readonly filePolicy: readonly FilePolicyRow[];
		readonly publicBase: string | null;
		readonly publicHost: string | null;
	},
): void {
	host.serve(PlaceGrants, ({ workspace }, self) => ({ grant: model.grant(workspace).watch(self) }));
	host.serve(ThingGrants, ({ workspace, thing }, self) => ({ grant: model.thingGrant(workspace, thing).watch(self) }));
	serveWorkspace(host, model, calls, containerKinds(seed.workspaceKinds));
	serveLists(host, model, calls);
	host.serve(
		Locate,
		({ workspace, thing, person: someone, group, under }, _principal, _admitted, self) => ({
			located: model.located(workspace, { thing, person: someone, group, under }).watch(self),
		}),
		{ admit: () => constant(allow({})) },
	);
	host.serve(TargetNameRows, ({ workspaces, things }, self) => ({
		workspaces: model.targetWorkspaces(workspaces).ordered(self),
		things: model.targetThings(things).ordered(self),
	}));
	host.serve(
		TargetNames,
		({ workspaces, things }, _principal, _admitted, self) => {
			const source = self.get(TargetNameRows, { workspaces, things });
			return {
				workspaces: self.list("workspaces", source.workspaces).value,
				things: self.list("things", source.things).value,
			};
		},
		{ admit: () => constant(PRESENT) },
	);
	host.serve(SignedInRows, (_params, self) => ({ me: model.me().watch(self) }));
	host.serve(Me, (_params, _principal, self) => ({ me: self.get(SignedInRows, {}).me }));
	host.serve(
		MyMarks,
		() => ({
			set: async ({ workspace, row, mark, value }) => {
				calls.record({ contract: MyMarks.name, params: {}, method: "set", args: { workspace, row, mark, value } });
				// Its schema is the mark's: what the page sends is what it stores (a flag, a number or a text).
				model.setMark(row, mark, value as boolean | number | string);
				return null;
			},
		}),
		{ admit: () => constant(allow({ person: person.person })) },
	);
	host.serve(
		DefaultApp,
		(params, _principal, _admitted, self) => ({
			app: model.defaultApp().watch(self),
			setApp: (args, ctx) => calls.answer({ contract: DefaultApp.name, params, method: "setApp", args }, ctx),
		}),
		{
			admit: (_params, _principal, self) =>
				self.derive([self.get(SignedInRows, {}).me], ([me]) => allow({ granted: ownerOf(me) ? SET : NO_TICKS })),
		},
	);
	const view = kindsViewOf(seed.kinds, seed.workspaceKinds);
	host.serve(ThingKindsView, () => ({
		kinds: constant(view.kinds),
		workspaceKinds: constant(view.workspaceKinds),
		interfaces: constant(view.interfaces),
		// No device policy in a page stand-in: nothing is refused.
		policies: constant({}),
	}));
	host.serve(FilePolicy, () => ({ kinds: constant([...seed.filePolicy]) }));
	host.serve(PublicBase, () => ({
		base: constant(seed.publicBase),
		host: constant(seed.publicHost),
	}));
	host.serve(
		MyPreferences,
		({ key }, _principal, _admitted, self) => ({
			current: model.preference(key).watch(self),
			set: async ({ version, value }) => {
				calls.record({ contract: MyPreferences.name, params: { key }, method: "set", args: { version, value } });
				// `unknown()` on the wire: any JSON the page sends, checked against the preference by its reader.
				model.storePreference(key, version, value as JsonValue);
				return null;
			},
		}),
		{ admit: () => constant(allow({ person: person.person })) },
	);
	host.serve(LocaleChoice, () => ({
		pick: constant(null),
		choose: (args, ctx) => calls.answer({ contract: LocaleChoice.name, params: {}, method: "choose", args }, ctx),
	}));
}

/** `DefaultApp`'s tick for an owner, and none for anyone else. */
const SET: "set"[] = ["set"];
const NO_TICKS: "set"[] = [];

/** Serves `Workspace` and its children's rows. */
function serveWorkspace(
	host: FacetHost<PiRoamPrincipal>,
	model: StandInModel,
	calls: StandInCalls,
	containers: ReadonlySet<KindName>,
): void {
	host.serve(ChildRows, ({ workspace }, self) => ({ rows: model.children(workspace, containers).ordered(self) }));
	host.serve(
		Workspace,
		(params, _principal, { workspace }, self) => {
			const answer = (method: string) => (args: unknown, ctx: Context) =>
				calls.answer({ contract: Workspace.name, params, method, args }, ctx);
			return {
				info: model.info(workspace).watch(self),
				children: self.list("children", self.get(ChildRows, { workspace }).rows).value,
				makes: () => model.makes(workspace).watch(self),
				activity: () => model.activity(workspace).watch(self),
				roles: () => model.roles(workspace).watch(self),
				raise: answer("raise"),
				makeThing: answer("makeThing"),
				makeWorkspace: answer("makeWorkspace"),
				removeThing: answer("removeThing"),
				moveThing: answer("moveThing"),
				archiveWorkspace: answer("archiveWorkspace"),
				removeWorkspace: answer("removeWorkspace"),
				moveWorkspace: answer("moveWorkspace"),
				setName: answer("setName"),
				setOpensWith: answer("setOpensWith"),
				renameThing: answer("renameThing"),
				setView: answer("setView"),
				hideThing: answer("hideThing"),
				setShowsThings: answer("setShowsThings"),
				setRole: answer("setRole"),
				setRoleExtra: answer("setRoleExtra"),
				unsetRole: answer("unsetRole"),
				takeBack: answer("takeBack"),
				setPrivate: answer("setPrivate"),
				invite: answer("invite"),
				inviteLink: answer("inviteLink"),
				revokeInvite: answer("revokeInvite"),
				makeGroup: answer("makeGroup"),
				removeGroup: answer("removeGroup"),
			};
		},
		{
			// Present: the ticks the model gives the person there; inert: none; else denied, as the things layer admits.
			admit: ({ workspace }, _principal, self) => {
				const id = model.resolved(workspace);
				return self.derive([self.get(PlaceGrants, { workspace: id }).grant], ([{ standing, ticks }]) =>
					standing === "none"
						? DENIED
						: // The grant's ticks are the Workspace's (`StandInModel.grant`).
							allow({ granted: ticks as TickName<typeof Workspace>[], workspace: id }),
				);
			},
		},
	);
}

/** Serves the things lists, the management listing and the Selections' lists (a `more` recorded in `calls`). */
function serveLists(host: FacetHost<PiRoamPrincipal>, model: StandInModel, calls: StandInCalls): void {
	host.serve(ThingRows, ({ workspace, kind, from }, self) => ({
		rows: model.things(workspace, kind, from, false).ordered(self),
	}));
	host.serve(ManagedRows, ({ workspace, kind, from }, self) => ({
		rows: model.things(workspace, kind, from, true).ordered(self),
	}));
	host.serve(SelectionRows, ({ selection, workspace }, self) => ({
		rows: model.selection(selection, workspace).ordered(self),
	}));
	// Lists are for a person present there (the things layer's rule), live.
	const present = admitAt(model, ({ standing }) => standing === "present");
	host.serve(
		ThingsList,
		({ workspace, kind, from }, _principal, _admitted, self) => ({
			list: self.list("list", self.get(ThingRows, { workspace, kind, from }).rows).value,
		}),
		{ admit: present },
	);
	host.serve(
		ManagedThingsList,
		({ workspace, kind, from }, _principal, _admitted, self) => ({
			list: self.list("list", self.get(ManagedRows, { workspace, kind, from }).rows).value,
		}),
		{ admit: present },
	);
	// What placing a thing asks, as the case seeds it (read when held).
	host.serve(PlaceNeeds, ({ workspace, kind }) => ({ needs: constant(model.placeNeeds(workspace, kind)) }), {
		admit: present,
	});
	host.serve(
		SelectionList,
		(params, _principal, _admitted, self) => {
			const { selection, workspace } = params;
			const list = self.list("rows", self.get(SelectionRows, { selection, workspace }).rows, {
				first: SELECTION_PAGE,
			});
			return {
				list: list.value,
				more: (ctx) => {
					calls.record({ contract: SelectionList.name, params, method: "more", args: undefined });
					return list.more(ctx);
				},
			};
		},
		{ admit: present },
	);
}
