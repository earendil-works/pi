// The composer's `@` suggestions: the workspace's people and, in a session, its agent, filtered by name prefix; picking
// one replaces what was typed with a mention. The people come from the workspace's people list (`usePeople`: present,
// not hidden, read whole), held only while a trigger is typed: the list mounts with the match. Ported from p3's
// transcript plugin.

import { Composer, type ComposerSuggestionTrigger } from "@earendil-works/elanor-react";
import type { Party, WorkspaceId } from "@earendil-works/p4/v1";
import { PersonIcon, SmartToyIcon, useMessages, usePeople } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import type { MessageChip } from "./chips.tsx";
import styles from "./composer.module.css";
import { messages } from "./messages.ts";

type Mentionable = { readonly key: string; readonly party: "person" | "agent"; readonly name: string };

/** The triggers the list opens at, one array for the module: Elanor compares it by identity. */
const TRIGGERS: readonly ComposerSuggestionTrigger[] = [{ character: "@" }];

/**
 * How the session's agent is mentioned in the text the model reads. The agent party has no name, and the handle is the
 * same in every language, so it is not a catalog text.
 */
const AGENT_HANDLE = "pi";

/** The `@` suggestions for workspace `workspace`; renders inside a `Composer.Root`. */
export function MessageSuggestions(props: { readonly workspace: WorkspaceId }) {
	const match = Composer.useSuggestionMatch(TRIGGERS);
	// p4's people list follows whenever it is held (p3 watched a held list only while a trigger was typed): it is held
	// only while one is.
	return match === null ? null : <Matching match={match} workspace={props.workspace} />;
}

/** The suggestions while `match` (a typed `@` and what follows it) holds. */
function Matching(props: {
	readonly match: NonNullable<ReturnType<typeof Composer.useSuggestionMatch>>;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const { insert } = Composer.useActions<MessageChip>();
	const { match, workspace } = props;
	const list = usePeople(workspace);
	const people = useMemo(
		() => (list.kind === "ready" ? mentionable(list.rows, workspace) : undefined),
		[list, workspace],
	);
	const results = useMemo(() => {
		if (people === undefined) return undefined;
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

/** The fields of a people row that this list reads. */
type PeopleRow = { readonly party: Party; readonly name: string; readonly hidden: boolean };

/** Who in `rows` can be mentioned: the agent of session `workspace` first, then the visible people, in list order. */
function mentionable(rows: readonly PeopleRow[], workspace: WorkspaceId): readonly Mentionable[] {
	const people = rows.flatMap(({ party, name, hidden }): Mentionable[] =>
		!hidden && party.kind === "person" && name !== "" ? [{ key: party.person, party: "person", name }] : [],
	);
	const agent = rows.some(({ party, hidden }) => !hidden && party.kind === "agent" && party.session === workspace);
	return agent ? [{ key: "agent", party: "agent", name: AGENT_HANDLE }, ...people] : people;
}
