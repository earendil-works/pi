// `ComposerParts`' value, as the transcript's web facet composes it (target §18, "The composer's parts").
// A suggestions entry whose trigger character an earlier entry took with a trigger matching other text is reported
// here, once per compose (not by each page's render), and left out. Triggers are compared with Elanor's defaults
// filled in (`word-start`, no spaces). A button or attach entry without a component (a plugin written against an
// earlier version, which named it `button` or `attacher`) is reported and left out too: rendered, it would stop the page.

import type { ComposerSuggestionTrigger } from "@earendil-works/elanor-react";
import type { RegistryConflict, RegistryTable, TableItem } from "@earendil-works/p4/v1";
import { collectedByKey } from "@earendil-works/p4/v1";
import type { ComposerPart } from "./contract.web.ts";

/** A suggestions entry of `ComposerParts`. */
type SuggestionPart = Extract<ComposerPart, { readonly slot: "suggestions" }>;

/**
 * `ComposerParts`' value: every plugin's parts by part name (`collectedByKey`), less a suggestions entry whose
 * character an earlier entry (in plugin order) took with another trigger and an entry with no component, each
 * reported, once per compose.
 */
export function composerParts(
	table: RegistryTable<readonly ComposerPart[]>,
	report: (conflict: RegistryConflict) => void,
): ReadonlyMap<string, TableItem<ComposerPart>> {
	const parts = new Map(collectedByKey<ComposerPart>(table, (entry) => entry.part, report));
	const taken = new Map<string, TableItem<SuggestionPart>>();
	for (const [name, item] of parts) {
		const part = item.value;
		if (part.slot !== "suggestions" && part.component === undefined) {
			report({
				message: `composer part ${name} has no component (version 3 names it component)`,
				plugins: [item.plugin],
			});
			parts.delete(name);
			continue;
		}
		if (part.slot !== "suggestions") continue;
		const first = taken.get(part.trigger.character);
		if (first === undefined) taken.set(part.trigger.character, { ...item, value: part });
		else if (!sameTrigger(first.value.trigger, part.trigger)) {
			report({
				message: `composer part ${name} triggers on "${part.trigger.character}" as ${first.value.part} does, otherwise`,
				plugins: [first.plugin, item.plugin],
			});
			parts.delete(name);
		}
	}
	return parts;
}

/** Whether `a` and `b` match the same text: Elanor's defaults (`word-start`, no spaces) filled in. */
function sameTrigger(a: ComposerSuggestionTrigger, b: ComposerSuggestionTrigger): boolean {
	const spaces = (trigger: ComposerSuggestionTrigger) =>
		trigger.spaces === undefined || trigger.spaces === false ? 0 : trigger.spaces;
	return (a.position ?? "word-start") === (b.position ?? "word-start") && spaces(a) === spaces(b);
}
