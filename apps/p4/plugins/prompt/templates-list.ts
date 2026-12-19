// `TemplatesList` (`pi.prompt.templates-list`): the prompt templates a person working at one location may pick.
// Live, admitted by the machine rule (a person with Use on the machine at `workspace`, a session's agents with Work).
// Every template either switch could give is listed, also several of one name: the holder keeps those the switches of
// the prompt templates thing in effect turn on and settles a name clash after them (`offered.ts`). A template's text
// is not listed: it is read from its file when a send fills it in.
// Plugin-internal, data only: the server, the worker and the page import it.

import {
	int,
	KindName,
	listOf,
	obj,
	oneOf,
	opt,
	ordered,
	Server,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ListedFolder, ListedMachine } from "./listed-location.ts";
import { LookStatus } from "./look-status.ts";
import { promptPlugin } from "./plugin.ts";

/** The switch a template comes by (`TemplatesSwitches`' names). */
export const TemplateSource = oneOf("user", "project");

/** The switch a template comes by. */
export type TemplateSource = Static<typeof TemplateSource>;

/** A template's fields (`Template`'s; a list's rows add their place). */
const TEMPLATE_FIELDS = {
	name: str(),
	description: str(),
	argumentHint: opt(str()),
	path: str(),
	source: TemplateSource,
};

/**
 * A prompt template: its name (its file's, less `.md`), its description, its argument hint (none when its file gives
 * none), its file's full path, its switch.
 */
export const Template = obj(TEMPLATE_FIELDS);

/** A prompt template (see `Template`). */
export type Template = Static<typeof Template>;

/** The prompt templates found at a location, in the order they were found (project ones first). */
export type FoundTemplates = { readonly kind: "found"; readonly templates: readonly Template[] };

/**
 * A template as the list holds it: its place among those found (the first of a name wins, `offered.ts`), the template.
 */
export const TemplateRow = obj({ position: int(), ...TEMPLATE_FIELDS });

/** A template as the list holds it (see `TemplateRow`). */
export type TemplateRow = Static<typeof TemplateRow>;

/** The order a list's templates are found in. */
export const TemplateOrder = ordered(TemplateRow, { key: ["source", "path"], order: ["position"] });

/**
 * The prompt templates at `machine`'s `folder` (`""`: the machine's home), for a person with Use on the machine at
 * `workspace` (or Read, with `folder` in the place's folders) or a session's agents with Work there, else denied with
 * the words of the rule that refused.
 */
export const TemplatesList = promptPlugin.remote("templates-list", {
	// `templates` is a list, how the look stands `status`; a folder or path in either system's spelling (`FolderPath`:
	// a Windows one too). Version 1's holders are refused.
	// 4: the admission's `generation` (what Read reaches).
	version: 4,
	params: { workspace: WorkspaceId, machine: ListedMachine, folder: ListedFolder },
	hostAddress: () => Server(),
	// The machine's kind, from the server's answer: which connector reaches it.
	admission: obj({ kind: KindName, generation: int({ min: 0 }) }),
	state: { status: LookStatus, templates: listOf(TemplateRow) },
});
