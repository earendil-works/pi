// The composer's `@` suggestions: the workspace's people and, in a session, its agent, filtered by name prefix; picking
// one replaces what was typed with a mention. The people come from `WorkspacePeople` (present, not hidden; read whole,
// the list has no further pages), held while the composer is mounted and watched only while a trigger is typed.

import { Composer, type ComposerSuggestionTrigger } from "@earendil-works/elanor-react";
import { type Party, WorkspacePeople } from "@earendil-works/p3/v1";
import { PersonIcon, SmartToyIcon, useHold, useLive, useMessages, useWatch } from "@earendil-works/p3/v1/web";
import { useMemo } from "react";
// Other plugins' web contracts by path, never through `/v1/web` (see `session-view.tsx`).
import { useScreenId } from "../things/contract.web.tsx";
import type { MessageChip } from "./chips.tsx";
import styles from "./composer.module.css";
import { messages } from "./messages.ts";

type Mentionable = { readonly key: string; readonly party: "person" | "agent"; readonly name: string };

/** The triggers the list opens at, one array for the module: Elanor compares it by identity. */
const TRIGGERS: readonly ComposerSuggestionTrigger[] = [{ character: "@" }];

/**
 * How the session's agent is mentioned in the text the model reads. The agent party has no name, and the handle is the
 * same in every language, so it is not a catalog text (the placeholder's "Pi" is one).
 */
const AGENT_HANDLE = "pi";

/** The `@` suggestions for workspace `workspace`; renders inside a `Composer.Root`. */
export function MessageSuggestions(props: { readonly workspace: string }) {
	const { t } = useMessages(messages);
	const { insert } = Composer.useActions<MessageChip>();
	const match = Composer.useSuggestionMatch(TRIGGERS);
	const live = useLive(useHold(WorkspacePeople, { workspace: props.workspace, view: useScreenId() }));
	// Watched only while a trigger is typed: an unwatched list does not run.
	const list = useWatch(match === null ? undefined : live?.list);
	const people = useMemo(
		() => (list === undefined ? undefined : mentionable(list.rows, props.workspace)),
		[list, props.workspace],
	);
	const results = useMemo(() => {
		if (match === null || people === undefined) return undefined;
		const query = match.query.toLowerCase();
		return { match, items: people.filter((one) => one.name.toLowerCase().startsWith(query)) };
	}, [match, people]);
	return (
		<Composer.Suggestions
			match={match}
			onItemPick={(item, picked, { event }) => {
				const chip: MessageChip = { kind: "mention", id: crypto.randomUUID(), label: item.name, party: item.party };
				insert(chip, { at: picked.range, reason: "item-press", event, space: true });
			}}
			results={results}
		>
			<Composer.SuggestionStatus />
			<Composer.SuggestionPortal>
				<Composer.SuggestionPositioner>
					<Composer.SuggestionPopup data-suggestions="">
						<Composer.SuggestionList aria-label={t("suggestions")}>
							<Composer.SuggestionGroup>
								<Composer.SuggestionGroupLabel>{t("peopleAndAgents")}</Composer.SuggestionGroupLabel>
								{(results?.items ?? []).map((item, index) => (
									<Composer.SuggestionItem
										className={styles.suggestion}
										data-suggestion={item.name}
										index={index}
										key={item.key}
									>
										{item.party === "agent" ? <SmartToyIcon /> : <PersonIcon />}
										{item.name}
									</Composer.SuggestionItem>
								))}
							</Composer.SuggestionGroup>
						</Composer.SuggestionList>
						<Composer.SuggestionEmpty>{t("nobodyFound")}</Composer.SuggestionEmpty>
					</Composer.SuggestionPopup>
				</Composer.SuggestionPositioner>
			</Composer.SuggestionPortal>
		</Composer.Suggestions>
	);
}

/** The fields of a `WorkspacePeople` row that this list reads. */
type PeopleRow = { readonly party: Party; readonly name: string; readonly hidden: boolean };

/** Who in `rows` can be mentioned: the agent of session `workspace` first, then the visible people, in list order. */
function mentionable(rows: readonly PeopleRow[], workspace: string): readonly Mentionable[] {
	const people = rows.flatMap(({ party, name, hidden }): Mentionable[] =>
		!hidden && party.kind === "person" && name !== "" ? [{ key: party.person, party: "person", name }] : [],
	);
	const agent = rows.some(({ party, hidden }) => !hidden && party.kind === "agent" && party.session === workspace);
	return agent ? [{ key: "agent", party: "agent", name: AGENT_HANDLE }, ...people] : people;
}
