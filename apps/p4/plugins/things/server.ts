// The things plugin on the server: the store with its access index (`store.ts`), `Gives` (what every thing's
// admission derives from), the promised objects (`Things`, `People`, `OneThing`), `Workspace`, `Group` (with
// `GroupAccess`, what its admission derives from), `Me`, every kind's data for workers and pages (`ThingKindsView`),
// and the registries kinds, families and admissions meet in: `ThingKinds` (each kind's data), `ThingHooks` (each
// kind's hooks), `ThingInterfaces` (each interface's owner registration), the server's family members, `AccessHandles` (the store's index, decision 84) and `SignOuts` (the
// sign-in plugin's). The workspace family is registered here like any kind, with its family members `things.pi` and
// `things.plain`.

import { contribute, defineFacet, keyedEntries } from "@earendil-works/p4/v1";
import { serveGives } from "./admission.ts";
import { AccessHandles, SignOuts, ThingHooks, ThingInterfaces, ThingKinds } from "./contract.server.ts";
import { THINGS_PLUGIN } from "./contract.ts";
import { FamilyMemberRegistries, familyMembersIn } from "./family.ts";
import { serveFamilyMembers } from "./family-members.ts";
import { serveGroup } from "./group-object.ts";
import { kindView, ThingKindsView } from "./kinds-view.ts";
import { serveMe } from "./me-object.ts";
import { serveOne } from "./one.ts";
import { serveStore } from "./store.ts";
import { thingFamilyMemberServer } from "./thing-server.ts";
import { serveThingsObjects } from "./things-object.ts";
import { Pi, Plain, WorkspaceKind } from "./workspace.ts";
import { serveWorkspace } from "./workspace-object.ts";

export default defineFacet((host) => {
	host.serve(ThingKinds, {
		compose: (table, { report }) => keyedEntries(table, (info) => ({ [info.name]: info }), report),
	});
	host.serve(ThingInterfaces, {
		compose: (table, { report }) => keyedEntries(table, (entry) => ({ [entry.name]: entry }), report),
	});
	host.serve(ThingHooks, {
		compose: (table, { report }) => keyedEntries(table, (hook) => ({ [hook.kind]: hook }), report),
	});
	serveFamilyMembers(host);
	// Only the things plugin's own store contributes the index admissions read; any other contribution is ignored.
	host.serve(AccessHandles, { compose: (table) => table.find(({ plugin }) => plugin === THINGS_PLUGIN)?.value });
	host.serve(SignOuts, { compose: ([first]) => first?.value });
	// Every kind's data for workers and pages, with each family's installed members, following the registries.
	host.serve(ThingKindsView, (_params, _principal, self) => ({
		kinds: self.derive(
			[self.registry(ThingKinds), self.registry(FamilyMemberRegistries.server)],
			([table, members]) =>
				Object.fromEntries(
					[...table].map(([name, { value, plugin }]) => [
						name,
						kindView(value, plugin, familyMembersIn(members, value)),
					]),
				),
		),
	}));
	contribute(host, `${WorkspaceKind.name}.kind`, (kind) => kind.contribute(ThingKinds, WorkspaceKind.info));
	// The things plugin's own workspace family members.
	thingFamilyMemberServer(host, Pi, {});
	thingFamilyMemberServer(host, Plain, {});
	serveStore(host);
	serveGives(host);
	serveOne(host);
	serveThingsObjects(host);
	serveWorkspace(host);
	serveGroup(host);
	serveMe(host);
});
