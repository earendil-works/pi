// `TemplatesList` served on the server, and behind it one server-local object per location (`TemplatesAt`) that finds
// the location's prompt templates once for every holder (`templates-found.ts`), following the location as every list
// of the plugin does (`location-lists.ts`): the machine reached through the keeper, its templates folders watched
// before a look (where its environment can), a look again after each report and each change of the keeper's machines.
// The list admits a person with Use on the machine at the workspace and a session's agents with Work there (the machine
// rule), with the machine's kind as its admission.

import { type Admission, deny, type FacetHost, KindName, type P4Principal } from "@earendil-works/p4/v1";
import { MachineConnections } from "@earendil-works/p4/v1/server/environments";
import { ListedFolder, ListedMachine } from "./listed-location.ts";
import { admitPartiesByMachineRule, followLocation, LINGER_MS, type Look, READING, watchOn } from "./location-lists.ts";
import { promptPlugin } from "./plugin.ts";
import { foundTemplates, templatesWatchTargets } from "./templates-found.ts";
import {
	type FoundTemplates,
	type LeftOutTemplate,
	type Template,
	TemplatesFound,
	TemplatesList,
} from "./templates-list.ts";

/** The prompt templates at one location, found once for every holder (see the file's head). Server only. */
export const TemplatesAt = promptPlugin.local("templates-at", {
	version: 1,
	params: { machine: ListedMachine, kind: KindName, folder: ListedFolder },
	members: { templates: TemplatesFound },
});

/** Serves `TemplatesList` and `TemplatesAt` on `host`. */
export function serveTemplatesList(host: FacetHost<P4Principal>): void {
	host.serve(
		TemplatesAt,
		({ machine, kind, folder }, self) => {
			const shown = self.writable<TemplatesFound>(READING);
			const keep = self.registry(MachineConnections);
			self.onLive((ctx) => followLocation({ machine, kind, folder, keep, shown }, TEMPLATES_LOOK, ctx));
			// A writable is a native value: the member is its JSON derive.
			return { templates: self.derive([shown], ([found]) => found) };
		},
		{ linger: LINGER_MS },
	);
	host.serve(
		TemplatesList,
		({ machine, folder }, _principal, { kind }, self) => {
			const at = self.get(TemplatesAt, { machine, kind, folder });
			return { templates: at.templates };
		},
		{ admit: (params, principal, self) => admitPartiesByMachineRule(params, principal, self, NOT_A_PARTY) },
	);
}

/** How the templates at a location are looked at: on its machine alone. */
const TEMPLATES_LOOK: Look<FoundTemplates> = {
	watch: async (host, folder, poke, context) =>
		watchOn(
			host.env,
			await templatesWatchTargets({ env: host.env, home: host.home, folder }, context),
			poke,
			context,
		),
	look: (host, folder, context) => foundTemplates({ env: host.env, home: host.home, folder }, context),
	same: (a, b) =>
		a.templates.length === b.templates.length &&
		a.skipped.length === b.skipped.length &&
		a.templates.every((template, i) => sameTemplate(template, b.templates[i]!)) &&
		a.skipped.every((skipped, i) => sameLeftOut(skipped, b.skipped[i]!)),
};

/** Whether two templates are the same, field by field. */
function sameTemplate(a: Template, b: Template): boolean {
	return (
		a.name === b.name &&
		a.description === b.description &&
		a.argumentHint === b.argumentHint &&
		a.path === b.path &&
		a.source === b.source
	);
}

/** Whether two template files left out are the same, field by field. */
function sameLeftOut(a: LeftOutTemplate, b: LeftOutTemplate): boolean {
	return a.path === b.path && a.source === b.source && a.by === b.by;
}

/** The denial of the server itself: the list is for people and agents, by the machine rule. */
const NOT_A_PARTY: Admission<never> = deny("prompt: the prompt templates list is for people and agents");
