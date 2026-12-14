// The things layer on the server: the store with its World (`store.ts`), `Gives` (what every thing's admission derives
// from), the promised objects (`Things`, `People`, `OneThing`), `Workspace`, `Group` (with `GroupAccess`, what its
// admission derives from), `Me`, `DefaultApp` (the install's default app), `OwnerAccess` (what `admitOwner` derives
// from), every kind's data for workers and pages (`ThingKindsView`: with the versions each kind binds, and every
// installed interface's owner and history), and the registries kinds and admissions meet in: `ThingKinds` (each kind's
// data), `WorkspaceKinds` (each workspace kind's), `KindHooks` (their hooks), `ThingInterfaces` (each interface's owner
// registration), `AccessHandles` (the store's index, decision 84), `PersonsRemoved` (the plugins' steps for removed
// persons), `ThingCleanups` (the records' owners' steps for a deleted thing), `ThingValueWriters` (each thing
// value's owner's writer, `thing-value.ts`), `ThingCalls` (the process's one count of running calls, `calls.ts`) and
// `ThingRestores` (its one restore gate, `restores.ts`);
// and the things layer's workspace kind `pi.things.pi`, the root.

import { defineFacet, type KindName, keyedEntries, type TableItem } from "@earendil-works/p4/v1";
import { serveGives } from "./admission.ts";
import { RunningCalls, ThingCalls } from "./calls.ts";
import {
	AccessHandles,
	KindHooks,
	PersonsRemoved,
	Selections,
	ThingCleanups,
	ThingInterfaces,
	ThingKinds,
	ThingMarks,
	WorkspaceKinds,
} from "./contract.server.ts";
import { pluginPathOf } from "./contract.ts";
import { serveDefaultApp } from "./default-app-object.ts";
import { serveGroup } from "./group-object.ts";
import type { InterfaceIdentity } from "./interface.ts";
import { kindView, ThingKindsView, workspaceKindView } from "./kinds-view.ts";
import { serveLists } from "./list-objects.ts";
import { serveMe } from "./me-object.ts";
import { serveMovePreview } from "./move-preview.ts";
import { serveMyMarks } from "./my-marks.ts";
import { serveOne } from "./one.ts";
import { serveOwnerAccess } from "./owner-access.ts";
import { servePerson } from "./person-object.ts";
import { stepsByContributor } from "./persons-removed.ts";
import { RestoreGate, ThingRestores } from "./restores.ts";
import { serveSelectionList } from "./selection-list.ts";
import { serveStore } from "./store.ts";
import { serveInterfaceReports } from "./thing-interface.ts";
import { serveThingRecords } from "./thing-records.ts";
import { ThingReferencesRegistry } from "./thing-references.ts";
import { workspaceServer } from "./thing-server.ts";
import { ThingValueWriters } from "./thing-value.ts";
import { serveThingsObjects } from "./things-object.ts";
import { Pi } from "./workspace.ts";
import { serveWorkspace } from "./workspace-object.ts";

export default defineFacet((host) => {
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
	// The things store's object contributes the index admissions read, the one contribution (server code is trusted).
	host.serve(AccessHandles, { compose: ([first]) => first?.value });
	host.serve(PersonsRemoved, { compose: stepsByContributor });
	host.serve(ThingCleanups, {
		compose: (table, { report }) => keyedEntries(table, (cleanup) => ({ [cleanup.owner]: cleanup }), report),
	});
	host.serve(ThingValueWriters, {
		compose: (table, { report }) => keyedEntries(table, (writer) => ({ [writer.name]: writer }), report),
	});
	host.serve(ThingReferencesRegistry, { compose: (table) => table.map(({ value }) => value) });
	// Every kind's and workspace kind's data for workers and pages, following the registries.
	host.serve(ThingKindsView, (_params, _principal, self) => ({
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
	}));
	// The things layer's own workspace kind, the root.
	workspaceServer(host, Pi, {});
	serveStore(host);
	serveThingRecords(host);
	serveInterfaceReports(host);
	serveGives(host);
	serveLists(host);
	serveMovePreview(host);
	serveSelectionList(host);
	serveOne(host);
	serveThingsObjects(host);
	serveWorkspace(host);
	serveGroup(host);
	serveMe(host);
	servePerson(host);
	serveDefaultApp(host);
	serveOwnerAccess(host);
	serveMyMarks(host);
});

/** A registry's entries keyed by their kind names, as `keyedEntries` keyed them (by each entry's `name` or `kind`). */
function byKind<I>(entries: ReadonlyMap<string, TableItem<I>>): ReadonlyMap<KindName, TableItem<I>> {
	// `keyedEntries` keys by the entry's own kind name: its keys are kind names, typed as text by `Object.entries`.
	return entries as ReadonlyMap<KindName, TableItem<I>>;
}
