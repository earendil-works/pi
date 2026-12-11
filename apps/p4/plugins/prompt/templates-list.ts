// `TemplatesList` (`pi.prompt.templates-list`): the prompt templates a person working at one location may pick, as the
// server finds them on the location's machine (`templates-found.ts`), for the page (the Settings part, the `/` source,
// also before a session exists) and a session's worker (filling a template in at a send). Served on the server
// (`templates-object.ts`), admitted by the machine rule (a person with Use on the machine at `workspace`, a session's
// agents with Work), live: a template created, changed or removed changes the list. Every template either switch could
// give is listed with its source; the holder keeps those the switches of the prompt templates thing in effect turn on.
// A template's text is not listed: it is read from its file when a send fills it in. Plugin-internal, data only: the
// server, the worker and the page import it.

import {
	arr,
	KindName,
	lit,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ListedFolder, ListedMachine } from "./listed-location.ts";
import { promptPlugin } from "./plugin.ts";

/** The switch a template comes by (`TemplatesSwitches`' names). */
export const TemplateSource = oneOf("user", "project");

/** The switch a template comes by. */
export type TemplateSource = Static<typeof TemplateSource>;

/**
 * A prompt template: its name (its file's, less `.md`), its description, its argument hint (none when its file gives
 * none), its file's full path, its switch.
 */
export const Template = obj({
	name: str(),
	description: str(),
	argumentHint: opt(str()),
	path: str(),
	source: TemplateSource,
});

/** A prompt template (see `Template`). */
export type Template = Static<typeof Template>;

/** A template file left out: its full path, its switch, and the path of the template found before it with its name. */
export const LeftOutTemplate = obj({ path: str(), source: TemplateSource, by: str() });

/** A template file left out (see `LeftOutTemplate`). */
export type LeftOutTemplate = Static<typeof LeftOutTemplate>;

/**
 * The prompt templates found at a location: `reading` until the first look; `failed` when the machine can't be reached
 * now; `found` with the templates in the order they were found (project ones first) and the files left out.
 */
export const TemplatesFound = union([
	obj({ kind: lit("reading") }),
	obj({ kind: lit("failed") }),
	obj({ kind: lit("found"), templates: arr(Template), skipped: arr(LeftOutTemplate) }),
]);

/** The prompt templates found at a location (see `TemplatesFound`). */
export type TemplatesFound = Static<typeof TemplatesFound>;

/** A look that found the templates (see `TemplatesFound`). */
export type FoundTemplates = Extract<TemplatesFound, { readonly kind: "found" }>;

/**
 * The prompt templates at `machine`'s `folder` (`""`: the machine's home), for a person with Use on the machine at
 * `workspace` or a session's agents with Work there, else denied with the machine rule's message.
 */
export const TemplatesList = promptPlugin.remote("templates-list", {
	version: 1,
	params: { workspace: WorkspaceId, machine: ListedMachine, folder: ListedFolder },
	hostAddress: () => Server(),
	// The machine's kind, from the server's answer: which connector reaches it.
	admission: obj({ kind: KindName }),
	state: { templates: TemplatesFound },
});
