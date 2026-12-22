// The prompt templates' `/` completion (target §18, "Completions"), typed at the very start of a message.
// The list is held as the person: the machine rule decides. A pick inserts `/<name> ` as plain text; the worker fills
// the template in at the send.

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { composerPart, type TextItem, type TextSourceProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ListedProps, LocatedSource, useListed, useReportListed, useSwitchesInEffect } from "./composer-place.tsx";
import { TemplatesKind } from "./contract.ts";
import { matchingTemplates, offeredTemplates } from "./found-search.ts";
import { messages } from "./messages.ts";
import type { Switches } from "./offered.ts";
import { promptPlugin } from "./plugin.ts";
import { type FoundTemplates, TemplatesList } from "./templates-list.ts";

/** Contributes the `/` completion of prompt templates to the composer. */
export function templateCompletion(self: FacetSelf): void {
	composerPart(self, {
		slot: "suggestions",
		part: promptPlugin.id("templates"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("templatesTitle"), source: TemplateSource },
	});
}

/** The templates matching the query where an agent of the composer works. */
function TemplateSource(props: TextSourceProps) {
	return <LocatedSource {...props} Listed={ListedTemplates} />;
}

/** The templates the server finds at `at`, kept by the switches in effect at the scope's workspace. */
function ListedTemplates(props: ListedProps<TextItem>) {
	const { scope, at } = props;
	const { t } = useMessages(messages);
	const hold = useHeld(TemplatesList, { workspace: scope.workspace, machine: at.machine, folder: at.folder }, LOOKED);
	const looked = hold.kind === "ready" ? hold.held.data.looked : undefined;
	const switches = useSwitchesInEffect(scope.workspace, TemplatesKind);
	const listed = useListed(hold, looked, switches, offeredOf, t("templatesFailed"));
	useReportListed(props, listed, matchingTemplates);
	return null;
}

/** The templates of a find that `switches` offer. */
const offeredOf = ({ templates }: FoundTemplates, switches: Switches) => offeredTemplates(templates, switches);

/** What the source reads of the list: its look. */
const LOOKED = ["looked"] as const;
