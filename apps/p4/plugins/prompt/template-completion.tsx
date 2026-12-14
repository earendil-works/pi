// The prompt templates' `/` completion (target §18, "Completions"): typed at the very start of a message, `/` lists the
// templates an agent of the composer gets, where `composer-place.tsx` says it works. The list comes from the server
// (`TemplatesList`, held as the person: the machine rule decides), kept by the switches of the prompt templates thing
// in effect at the place (none in effect: no templates). Ranked as `found-search.ts` says; an item's hint is the
// template's argument hint and description. A pick inserts `/<name> ` as plain text, the arguments typed after it; the
// worker fills the template in at the send.

import type { FacetSelf } from "@earendil-works/p4/v1";
import { useHeld, useMessages } from "@earendil-works/p4/v1/web";
import { composerPart, type TextItem, type TextSourceProps } from "@earendil-works/p4/v1/web/transcript";
import { type ListedProps, LocatedSource, useListed, useReportListed, useSwitchesInEffect } from "./composer-place.tsx";
import { TemplatesKind } from "./contract.ts";
import { matchingTemplates, offeredTemplates } from "./found-search.ts";
import { messages } from "./messages.ts";
import { promptPlugin } from "./plugin.ts";
import { TemplatesList } from "./templates-list.ts";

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
	const hold = useHeld(
		TemplatesList,
		{ workspace: scope.workspace, machine: at.machine, folder: at.folder },
		TEMPLATES,
	);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const switches = useSwitchesInEffect(scope.workspace, TemplatesKind);
	const listed = useListed(hold, data?.status, data?.templates.rows, switches, offeredTemplates, t("templatesFailed"));
	useReportListed(props, listed, matchingTemplates);
	return null;
}

/** What the source reads of the list: how the look stands, and the templates. */
const TEMPLATES = ["status", "templates"] as const;
