// People and agents on the page (target §18): the `@` list's first group, the session's own agent first as `pi`, then
// the people with a role in the session (with a name), ranked by `rankLabel` at each keystroke from the
// session's people list (`usePeople`: held whole, once per page, shared with the senders' names: no request per
// keystroke); its chip is Elanor's `Mention` with the name and whether a person or an agent in the list's one tooltip
// (`ChipProps.WithTooltip`); a click on
// a person opens their page; the agent opens nothing. Only in the composer's own place: a place a chip added holds no
// list and finds nothing; a failed list says why in the suggestions, a refused one is nothing found.

import { Mention } from "@earendil-works/elanor-react";
import type { FacetSelf, WorkspaceId } from "@earendil-works/p4/v1";
import { PersonIcon, SmartToyIcon, useErrorText, useMessages, usePeople } from "@earendil-works/p4/v1/web";
import { createElement, useEffect } from "react";
import { PartyMention, type PartySubject } from "./contract.ts";
import type { ChipProps, SourceItem, SourceProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { NothingFound, registerMentionType } from "./own.web.ts";
import { rankLabel, topItems } from "./rank.ts";

/**
 * How the session's agent is mentioned in the text the model reads. The agent party has no name, and the handle is the
 * same in every language, so it is not a catalog text.
 */
const AGENT_HANDLE = "pi";

/** Registers people and agents on the page: the suggestions' first group. */
export function partyPage(self: FacetSelf): void {
	registerMentionType(
		self,
		PartyMention,
		{
			title: messages.message("peopleAndAgents"),
			icon: PersonIcon,
			source: PartySource,
			chip: PartyChip,
			open: (subject, _label, where) =>
				subject.kind === "person"
					? { kind: "target", target: { kind: "person", workspace: where.workspace, person: subject.person } }
					: undefined,
			describe: (subject) => messages.message(subject.kind === "person" ? "partyPerson" : "partyAgent"),
		},
		"people",
	);
}

/**
 * The people and agents matching the query; only in the composer's own place (`base`): a place a chip added adds none.
 * Exported for its stand-in test.
 */
export function PartySource(props: SourceProps<PartySubject>) {
	return props.base ? createElement(People, props) : createElement(NothingFound, props);
}

/** The people and agents matching the query, from the people list of the session (else the workspace). */
function People({ query, where, report }: SourceProps<PartySubject>) {
	const place: WorkspaceId = where.session ?? where.workspace;
	const list = usePeople(place);
	const rows = list.kind === "ready" ? list.rows : undefined;
	const errorText = useErrorText();
	const error = list.kind === "failed" ? errorText(list.error) : undefined;
	useEffect(() => {
		// While the page's list loads the source reports nothing, so the list waits for it and people come first.
		if (rows === undefined) {
			if (list.kind !== "loading")
				report({ query, items: [], done: true, ...(error === undefined ? {} : { error }) });
			return;
		}
		const items: SourceItem<PartySubject>[] = [];
		const agent = rows.some(({ party }) => party.kind === "agent" && party.session === where.session);
		if (agent && where.session !== undefined) {
			const score = rankLabel(query, AGENT_HANDLE);
			// Ties go to the agent: the session's own comes first.
			if (score > 0)
				items.push({
					key: "agent",
					subject: { kind: "agent", session: where.session },
					label: AGENT_HANDLE,
					icon: SmartToyIcon,
					score: score + 0.5,
				});
		}
		for (const { party, name } of rows) {
			if (party.kind !== "person" || name === "") continue;
			const score = rankLabel(query, name);
			if (score > 0) items.push({ key: party.person, subject: party, label: name, icon: PersonIcon, score });
		}
		report({ query, items: topItems(items), done: true });
	}, [query, rows, list.kind, error, where.session, report]);
	return null;
}

/** A person's or an agent's chip: `@name`, its tooltip (the list's one) the name and which it is. */
function PartyChip({ subject, label, WithTooltip }: ChipProps<PartySubject>) {
	const { t } = useMessages(messages);
	return (
		<WithTooltip
			render={<Mention data-chip-kind="mention" data-mention-type={PartyMention.name} />}
			tooltip={subject.kind === "agent" ? t("mentionedAgent", label) : t("mentionedPerson", label)}
		>
			{`@${label}`}
		</WithTooltip>
	);
}
