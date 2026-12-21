// `TemplatesList` served on the server, over one server-local object per location (`TemplatesAt`) that finds its
// prompt templates once for every holder. The templates folders are watched before a look (where the environment
// can). Admitted by the machine rule, with the machine's kind as its admission.

import { type Admission, deny, type FacetHost, KindName, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { inFolders } from "@earendil-works/pi-roam/v1/server/files";
import { ListedFolder, ListedMachine, ListedPlace } from "./listed-location.ts";
import {
	admitPartiesByMachineRule,
	followLocation,
	LINGER_MS,
	type Look,
	type Looked,
	listedPlace,
	lookBound,
	orderedRows,
	READING,
	statusOf,
	watchOn,
} from "./location-lists.ts";
import { LookStatus } from "./look-status.ts";
import { promptPlugin } from "./plugin.ts";
import { coversTemplates, type FoundTemplatesAt, foundTemplates, templatesWatchTargets } from "./templates-found.ts";
import { TemplateOrder, TemplatesList } from "./templates-list.ts";

/** The prompt templates at one location, found once for every holder (see the file's head). Server only. */
export const TemplatesAt = promptPlugin.local("templates-at", {
	// 3: a folder or path in either system's spelling (`FolderPath`: a Windows one too); 4: `within`; 5: `place` (a look bound to a place).
	version: 5,
	params: { machine: ListedMachine, kind: KindName, folder: ListedFolder, place: ListedPlace },
	members: { status: LookStatus, templates: TemplateOrder },
});

/** Serves `TemplatesList` and `TemplatesAt` on `host`. */
export function serveTemplatesList(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		TemplatesAt,
		({ machine, kind, folder, place }, self) => {
			const bound = lookBound(place, machine, self);
			const shown = self.writable<Looked<FoundTemplatesAt>>(READING);
			const keep = self.registry(MachineConnections);
			self.onLive((ctx) => followLocation({ machine, kind, folder, bound, keep, shown }, TEMPLATES_LOOK, ctx));
			return {
				status: self.derive([shown], ([looked]) => statusOf(looked)),
				templates: self.ordered(orderedRows(shown, TemplateOrder, (found) => found.templates)),
			};
		},
		{ linger: LINGER_MS },
	);
	host.serve(
		TemplatesList,
		({ workspace, machine, folder }, _principal, { kind, within }, self) => {
			const at = self.get(TemplatesAt, { machine, kind, folder, place: listedPlace(within, workspace) });
			// Read whole: Settings shows every template and `/` searches them all.
			return { status: at.status, templates: self.list("templates", at.templates).value };
		},
		{ admit: (params, principal, self) => admitPartiesByMachineRule(params, principal, self, NOT_A_PARTY) },
	);
}

/** How the templates at a location are looked at: on its machine alone. */
const TEMPLATES_LOOK: Look<FoundTemplatesAt> = {
	watch: async (host, folder, found, poke, context) =>
		watchOn(
			host.env,
			await templatesWatchTargets({ env: host.env, home: host.home, folder }, found, context),
			poke,
			context,
		),
	look: (host, folder, context) => foundTemplates({ env: host.env, home: host.home, folder }, context),
	inside: (found, folders) => ({
		...found,
		templates: found.templates.filter((template) => inFolders(folders, template.path)),
	}),
	sameWatch: coversTemplates,
};

/** The denial of the server itself: the list is for people and agents, by the machine rule. */
const NOT_A_PARTY: Admission<never> = deny("prompt: the prompt templates list is for people and agents");
