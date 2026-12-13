// `TemplatesList` served on the server, and behind it one server-local object per location (`TemplatesAt`) that finds
// the location's prompt templates once for every holder (`templates-found.ts`), following the location as every list
// of the plugin does (`location-lists.ts`): the machine reached through the keeper, its templates folders watched
// before a look (where its environment can), a look again after each report and each change of the keeper's machines.
// The list admits a person with Use on the machine at the workspace and a session's agents with Work there (the machine
// rule), with the machine's kind as its admission.

import { type Admission, deny, type FacetHost, KindName, type P4Principal } from "@earendil-works/p4/v1";
import { MachineConnections } from "@earendil-works/p4/v1/server/environments";
import { ListedFolder, ListedMachine } from "./listed-location.ts";
import {
	admitPartiesByMachineRule,
	followLocation,
	LINGER_MS,
	type Look,
	type Looked,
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
	// 3: a folder or path in either system's spelling (`FolderPath`: a Windows one too).
	version: 3,
	params: { machine: ListedMachine, kind: KindName, folder: ListedFolder },
	members: { status: LookStatus, templates: TemplateOrder },
});

/** Serves `TemplatesList` and `TemplatesAt` on `host`. */
export function serveTemplatesList(host: FacetHost<P4Principal>): void {
	host.serve(
		TemplatesAt,
		({ machine, kind, folder }, self) => {
			const shown = self.writable<Looked<FoundTemplatesAt>>(READING);
			const keep = self.registry(MachineConnections);
			self.onLive((ctx) => followLocation({ machine, kind, folder, keep, shown }, TEMPLATES_LOOK, ctx));
			return {
				status: self.derive([shown], ([looked]) => statusOf(looked)),
				templates: self.ordered(orderedRows(shown, TemplateOrder, (found) => found.templates)),
			};
		},
		{ linger: LINGER_MS },
	);
	host.serve(
		TemplatesList,
		({ machine, folder }, _principal, { kind }, self) => {
			const at = self.get(TemplatesAt, { machine, kind, folder });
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
	sameWatch: coversTemplates,
};

/** The denial of the server itself: the list is for people and agents, by the machine rule. */
const NOT_A_PARTY: Admission<never> = deny("prompt: the prompt templates list is for people and agents");
