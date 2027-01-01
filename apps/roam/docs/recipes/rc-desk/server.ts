// The desk plugin on the server: the desk kind with its folders source, and a note read as far as its reader reaches.
import { type Admission, allow, constant, defineFacet, deny, invalid } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, Things, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, MachineRules, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { PlaceFolders, PlaceRules } from "@earendil-works/pi-roam/v1/server/files";
import { Desk, Note } from "./contract.ts";
import { DeskFolders, serveDeskFolders } from "./place-folders.ts";
import { serveStore } from "./store.ts";

export default defineFacet((host, self) => {
	workspaceServer(host, Desk, {});
	serveStore(host);
	serveDeskFolders(host);
	// Its folders source, by its kind: what a person with Read reaches at a desk.
	self.contribute(PlaceFolders, { kind: Desk.name, source: DeskFolders });
	host.serve(
		Note,
		({ workspace, machine, path }, principal, _admitted, own) => {
			const things = own.get(Things, {});
			const keep = own.registry(MachineConnections);
			const rules = own.registry(PlaceRules);
			const caller = callerOfPrincipal(principal);
			return {
				read: async (_args, ctx) => {
					// Links followed, then checked at each read, so a role taken back or a folder the desk no longer has
					// counts at once: for Read only in the place's folders or its uploads folder, for Use anywhere.
					const real = await rules.value.realPath({ workspace, machine, caller, path }, ctx);
					const at = await reachMachine(things, keep.value, workspace, machine, ctx);
					if (at === undefined) throw invalid("args", `desk: machine ${machine} can't be reached`);
					const text = await at.env.readTextFile(real, ctx);
					if (!text.ok) throw invalid("args", `desk: ${path}: ${text.error.message}`);
					return { text: text.value };
				},
			};
		},
		{
			// The caller's access to the machine at the desk, from its ticks there alone.
			admit: (params, principal, own) => {
				const caller = callerOfPrincipal(principal);
				if (caller.kind !== "person") return constant(NOT_A_PERSON);
				const { workspace, machine } = params;
				return own.derive([givesTo(own, workspace, caller), own.registry(MachineRules)], ([given, rules]) => {
					const decision = rules.decideIn({ given, machine, caller });
					return decision.kind === "none" ? deny(decision.denial.text, decision.denial.message) : LET_IN;
				});
			},
		},
	);
});

/** A person who sees the machine: one value, so an unchanged one re-admits nobody. */
const LET_IN = allow({});

/** The denial of anyone but a person: a note is read by people. */
const NOT_A_PERSON: Admission<never> = deny("desk: a note is read by people");
