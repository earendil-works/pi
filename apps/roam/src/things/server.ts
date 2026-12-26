// The things layer on the server: its store and World, its objects, the registries kinds and admissions meet in.

import { defineFacet, type KindName, keyedEntries, type TableItem } from "@earendil-works/pi-roam/v1";
import { serveGives } from "./admission.ts";
import { RunningCalls, ThingCalls } from "./calls.ts";
import {
	AccessHandles,
	KindHooks,
	PersonsRemoved,
	PluginGroupSources,
	PolicySnapshots,
	Selections,
	SessionDeliveries,
	ThingCleanups,
	ThingInterfaces,
	ThingKinds,
	ThingMarks,
	WorkspaceChanges,
	WorkspaceKinds,
} from "./contract.server.ts";
import { managedByKey, pluginPathOf } from "./contract.ts";
import { serveDefaultApp } from "./default-app-object.ts";
import { serveGroup } from "./group-object.ts";
import type { InterfaceIdentity } from "./interface.ts";
import { kindView, ThingKindsView, workspaceKindView } from "./kinds-view.ts";
import { serveLists } from "./list-objects.ts";
import { type PolicyRefusal, policyRefusalOf } from "./makes.ts";
import { serveMe } from "./me-object.ts";
import { serveMovePreview } from "./move-preview.ts";
import { serveMyMarks } from "./my-marks.ts";
import { serveOne } from "./one.ts";
import { serveOwnerAccess } from "./owner-access.ts";
import { servePerson } from "./person-object.ts";
import { stepsByContributor } from "./persons-removed.ts";
import { servePiRelays } from "./pi-relays.ts";
import { pluginGroupManager } from "./plugin-groups.ts";
import { servePluginInfo } from "./plugin-info-object.ts";
import { servePolicyPush } from "./policy-push.ts";
import { servePolicy } from "./policy-serve.ts";
import { servePublicAddresses } from "./public-address-object.ts";
import { serveRequestObjects } from "./request-objects.ts";
import { Question } from "./request-question.ts";
import { RequestTypes, requestTypesOf, serveRequestTypes } from "./request-server.ts";
import { RestoreGate, ThingRestores } from "./restores.ts";
import { serveRolePersons } from "./role-persons.ts";
import { serveSelectionList } from "./selection-list.ts";
import { serveStore } from "./store.ts";
import { TextWriters } from "./text-source.ts";
import { serveInterfaceReports } from "./thing-interface.ts";
import { serveThingRecords } from "./thing-records.ts";
import { ThingReferencesRegistry } from "./thing-references.ts";
import { workspaceServer } from "./thing-server.ts";
import { ThingValueWriters } from "./thing-value.ts";
import { serveThingsObjects } from "./things-object.ts";
import { Pi } from "./workspace.ts";
import { serveWorkspace } from "./workspace-object.ts";

export default defineFacet((host, self) => {
	// The one count of running calls for the process (target §22): `pi.things` is the base's, never reloaded live.
	const calls = new RunningCalls();
	host.serve(ThingCalls, { compose: () => calls });
	// The one restore gate for the process (`restores.ts`): the store's writes and every thing's methods read it.
	const restores = new RestoreGate();
	host.serve(ThingRestores, { compose: () => restores });
	host.serve(ThingKinds, {
		compose: (table, { report }) => byKind(keyedEntries(table, (info) => ({ [info.name]: info }), report)),
	});
	host.serve(WorkspaceKinds, {
		compose: (table, { report }) => byKind(keyedEntries(table, (info) => ({ [info.name]: info }), report)),
	});
	host.serve(ThingInterfaces, {
		compose: (table, { report }) => byKind(keyedEntries(table, (entry) => ({ [entry.name]: entry }), report)),
	});
	host.serve(KindHooks, {
		compose: (table, { report }) => byKind(keyedEntries(table, (hook) => ({ [hook.kind]: hook }), report)),
	});
	host.serve(ThingMarks, {
		compose: (table, { report }) => keyedEntries(table, (mark) => ({ [mark.name]: mark }), report),
	});
	host.serve(Selections, {
		compose: (table, { report }) => keyedEntries(table, (view) => ({ [view.name]: view }), report),
	});
	host.serve(RequestTypes, { compose: (table, { report }) => requestTypesOf(table, report) });
	serveRequestTypes(self, [Question]);
	// The things store's object contributes the index admissions read, the one contribution (server code is trusted).
	host.serve(AccessHandles, { compose: ([first]) => first?.value });
	host.serve(PersonsRemoved, { compose: stepsByContributor });
	host.serve(SessionDeliveries, { compose: ([first]) => first?.value });
	host.serve(PluginGroupSources, {
		compose: (table, { report }) =>
			keyedEntries(
				table,
				(entry) => (entry === null ? undefined : { [managedByKey(pluginGroupManager(entry.source))]: entry }),
				report,
			),
	});
	host.serve(ThingCleanups, {
		compose: (table, { report }) => keyedEntries(table, (cleanup) => ({ [cleanup.owner]: cleanup }), report),
	});
	host.serve(WorkspaceChanges, {
		compose: (table, { report }) => keyedEntries(table, (handler) => ({ [handler.owner]: handler }), report),
	});
	host.serve(ThingValueWriters, {
		compose: (table, { report }) => keyedEntries(table, (writer) => ({ [writer.name]: writer }), report),
	});
	host.serve(TextWriters, {
		compose: (table, { report }) => keyedEntries(table, (writer) => ({ [writer.name]: writer }), report),
	});
	host.serve(ThingReferencesRegistry, { compose: (table) => table.map(({ value }) => value) });
	// Every kind's and workspace kind's data for workers and pages, following the registries.
	host.serve(ThingKindsView, (_params, _principal, self) => {
		// The refusals told last (see `policies`).
		let lastPolicies: Record<string, PolicyRefusal> | undefined;
		return {
			kinds: self.derive([self.registry(ThingKinds), self.registry(ThingInterfaces)], ([table, owners]) =>
				Object.fromEntries([...table].map(([name, item]) => [name, kindView(item.value, owners)])),
			),
			interfaces: self.derive([self.registry(ThingInterfaces)], ([owners]) =>
				Object.fromEntries(
					// The owner's history handed on, not copied (values handed to Chord never change; see `kindView`).
					[...owners].map(([name, item]) => [
						name,
						{ plugin: pluginPathOf(item), versions: item.value.versions as InterfaceIdentity[] },
					]),
				),
			),
			workspaceKinds: self.derive([self.registry(WorkspaceKinds)], ([table]) =>
				Object.fromEntries([...table].map(([name, item]) => [name, workspaceKindView(item.value)])),
			),
			// Before the store installed a policy nothing is refused yet: a make waits for its policy anyway. An install
			// that changes no refusal keeps the last value, so pages are sent nothing.
			policies: self.derive([self.registry(ThingKinds), self.registry(PolicySnapshots)], ([table, now]) => {
				const refused: Record<string, PolicyRefusal> = {};
				if (now !== undefined)
					for (const [name, { value }] of table) {
						const refusal = policyRefusalOf(now, value.policy);
						if (refusal !== undefined) refused[name] = refusal;
					}
				if (lastPolicies !== undefined && sameRefusals(lastPolicies, refused)) return lastPolicies;
				lastPolicies = refused;
				return refused;
			}),
		};
	});
	// The things layer's own workspace kind, the root.
	workspaceServer(host, Pi, {});
	serveStore(host);
	serveThingRecords(host);
	serveInterfaceReports(host);
	serveGives(host);
	serveRolePersons(host);
	servePolicy(host);
	servePolicyPush(host);
	serveLists(host);
	serveMovePreview(host);
	serveSelectionList(host);
	serveOne(host);
	serveThingsObjects(host);
	serveRequestObjects(host);
	serveWorkspace(host);
	serveGroup(host);
	serveMe(host);
	servePublicAddresses(host);
	servePiRelays(host);
	servePerson(host);
	serveDefaultApp(host);
	servePluginInfo(host);
	serveOwnerAccess(host);
	serveMyMarks(host);
});

/** A registry's entries keyed by their kind names, as `keyedEntries` keyed them (by each entry's `name` or `kind`). */
function byKind<I>(entries: ReadonlyMap<string, TableItem<I>>): ReadonlyMap<KindName, TableItem<I>> {
	// `keyedEntries` keys by the entry's own kind name: its keys are kind names, typed as text by `Object.entries`.
	return entries as ReadonlyMap<KindName, TableItem<I>>;
}

/** Whether two kinds' refusals say the same: the same kinds, each with the same reason and layer. */
function sameRefusals(a: Record<string, PolicyRefusal>, b: Record<string, PolicyRefusal>): boolean {
	const names = Object.keys(a);
	if (names.length !== Object.keys(b).length) return false;
	return names.every((name) => {
		const other = b[name];
		return other !== undefined && other.key === a[name]!.key && other.by === a[name]!.by;
	});
}
