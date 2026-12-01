// The things plugin on the server: the store with its access index (`store.ts`), `Gives` (what every thing's
// admission derives from), the promised objects (`Things`, `People`, `OneThing`), `Workspace`, `Group` (with
// `GroupAccess`, what its admission derives from), `Me`, every kind's data for workers and pages (`ThingKindsView`),
// and the registries kinds and admissions meet in: `ThingKinds` (each kind's data), `WorkspaceKinds` (each workspace
// kind's), `KindHooks` (their hooks), `ThingInterfaces` (each interface's owner registration), `AccessHandles` (the
// store's index, decision 84) and `SignOuts` (the sign-in plugin's). The `Workspace` contract is registered here as a
// kind (what its own tick rows are read as), with the things plugin's workspace kinds `things.pi` and `things.plain`.

import { contribute, defineFacet, keyedEntries } from "@earendil-works/p4/v1";
import { serveGives } from "./admission.ts";
import { AccessHandles, KindHooks, SignOuts, ThingInterfaces, ThingKinds, WorkspaceKinds } from "./contract.server.ts";
import { THINGS_PLUGIN } from "./contract.ts";
import { serveGroup } from "./group-object.ts";
import { kindView, ThingKindsView, workspaceKindView } from "./kinds-view.ts";
import { serveMe } from "./me-object.ts";
import { serveOne } from "./one.ts";
import { serveStore } from "./store.ts";
import { workspaceServer } from "./thing-server.ts";
import { serveThingsObjects } from "./things-object.ts";
import { Pi, Plain, WorkspaceContractKind } from "./workspace.ts";
import { serveWorkspace } from "./workspace-object.ts";

export default defineFacet((host) => {
	host.serve(ThingKinds, {
		compose: (table, { report }) => keyedEntries(table, (info) => ({ [info.name]: info }), report),
	});
	host.serve(WorkspaceKinds, {
		compose: (table, { report }) => keyedEntries(table, (info) => ({ [info.name]: info }), report),
	});
	host.serve(ThingInterfaces, {
		compose: (table, { report }) => keyedEntries(table, (entry) => ({ [entry.name]: entry }), report),
	});
	host.serve(KindHooks, {
		compose: (table, { report }) => keyedEntries(table, (hook) => ({ [hook.kind]: hook }), report),
	});
	// Only the things plugin's own store contributes the index admissions read; any other contribution is ignored.
	host.serve(AccessHandles, { compose: (table) => table.find(({ plugin }) => plugin === THINGS_PLUGIN)?.value });
	host.serve(SignOuts, { compose: ([first]) => first?.value });
	// Every kind's and workspace kind's data for workers and pages, following the registries.
	host.serve(ThingKindsView, (_params, _principal, self) => ({
		kinds: self.derive([self.registry(ThingKinds)], ([table]) =>
			Object.fromEntries([...table].map(([name, { value, plugin }]) => [name, kindView(value, plugin)])),
		),
		workspaceKinds: self.derive([self.registry(WorkspaceKinds)], ([table]) =>
			Object.fromEntries([...table].map(([name, { value, plugin }]) => [name, workspaceKindView(value, plugin)])),
		),
	}));
	contribute(host, `${WorkspaceContractKind.name}.kind`, (kind) =>
		kind.contribute(ThingKinds, WorkspaceContractKind.info),
	);
	// The things plugin's own workspace kinds.
	workspaceServer(host, Pi, {});
	workspaceServer(host, Plain, {});
	serveStore(host);
	serveGives(host);
	serveOne(host);
	serveThingsObjects(host);
	serveWorkspace(host);
	serveGroup(host);
	serveMe(host);
});
