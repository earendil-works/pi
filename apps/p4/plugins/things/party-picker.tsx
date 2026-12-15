// The picker for Share's Add access and a group's Add member.
// The search field is bounded by the query's wire bound, so a paste never makes a call the host refuses. Persons and
// groups come whole and are filtered on the page as typed (the server's word rule): no request per keystroke. The
// sessions' agents are read a page at a time, the query debounced. A list that failed or was refused says why.

import { ScrollArea, Stack } from "@earendil-works/elanor-react";
import type { PickerRow, WorkspaceId } from "@earendil-works/p4/v1";
import { compareNames, foldName, matches, wordsOf } from "@earendil-works/p4/v1";
import {
	ActionRow,
	ChoiceRow,
	type PagedHold,
	RowList,
	RowNote,
	SearchField,
	useAction,
	useMessages,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import { useAgentsPicker, usePicker } from "@earendil-works/p4/v1/web/kit";
import { memo, type ReactNode, useMemo, useState } from "react";
import { useDebounced } from "./debounced.ts";
import { ErrorLine } from "./error-line.tsx";
import { HoldError } from "./hold-error.tsx";
import { page } from "./page-messages.ts";
import { usePartyLabel, usePartyMark } from "./party-label.ts";
import styles from "./party-picker.module.css";
import { usePeopleTexts } from "./people-lines.ts";

/** Searches Share recipients or potential group members and passes the chosen row to the caller. */
export function PartyPicker({
	workspace,
	purpose,
	label,
	autoFocus,
	disabled = false,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly purpose: "members" | "recipients";
	readonly label: string;
	readonly autoFocus?: boolean;
	readonly disabled?: boolean;
	readonly onPick: (row: PickerRow) => void;
}) {
	const [query, setQuery] = useState("");
	const { t } = useMessages(page);
	const people = useMatchingPeople(workspace, query, purpose);
	const partyLabel = usePartyLabel();
	const texts = usePeopleTexts();
	const render = (row: PickerRow) => (
		<PartyChoice
			disabled={disabled}
			groupLabel={row.party.kind === "group" ? texts.groupKind(row.rosterPlugin) : undefined}
			key={row.partyKey}
			name={partyLabel(row.party, row.name)}
			onPick={onPick}
			row={row}
		/>
	);
	return (
		<Stack align="stretch" data-things-picker={purpose} gap="xSmall">
			<SearchField
				autoFocus={autoFocus}
				clearLabel={purpose === "recipients" ? t("clearRecipientSearch") : undefined}
				data={{ "data-things-picker-query": "" }}
				onChange={setQuery}
				placeholder={label}
				value={query}
			/>
			{purpose === "recipients" ? (
				<RecipientRows people={people} query={query} render={render} workspace={workspace} />
			) : people.kind === "ready" ? (
				<Rows render={render} rows={people.rows} />
			) : (
				<HoldError hold={people} />
			)}
		</Stack>
	);
}

/** One party as a choice with its mark, name and a group's type at the end. */
const PartyChoice = memo(function PartyChoice({
	row,
	name,
	groupLabel,
	disabled,
	onPick,
}: {
	readonly row: PickerRow;
	readonly name: string;
	readonly groupLabel: string | undefined;
	readonly disabled: boolean;
	readonly onPick: (row: PickerRow) => void;
}) {
	return (
		<ChoiceRow
			data={{ "data-things-pick": row.partyKey }}
			disabled={disabled}
			end={groupLabel}
			Icon={usePartyMark(row.party, name)}
			name={name}
			onChoose={() => onPick(row)}
		/>
	);
});

/** Local name filtering, with only people offered for group membership. */
function useMatchingPeople(
	workspace: WorkspaceId,
	query: string,
	purpose: "members" | "recipients",
): WholeHold<PickerRow> {
	const picker = usePicker(workspace, { purpose: "people" });
	const rows = picker.kind === "ready" ? picker.rows : undefined;
	// Filtered and sorted again only when the rows (a new array per change) or the query change.
	const matching = useMemo(() => {
		const words = wordsOf(query);
		return rows
			?.filter((row) => (purpose === "recipients" || row.party.kind === "person") && matches(row.name, words))
			.sort(compareNames);
	}, [rows, purpose, query]);
	return matching === undefined ? picker : { kind: "ready", rows: matching };
}

/** Share searches both sources. A read failure leaves results from the other source available. */
function RecipientRows({
	workspace,
	people,
	query,
	render,
}: {
	readonly workspace: WorkspaceId;
	readonly people: WholeHold<PickerRow>;
	readonly query: string;
	readonly render: (row: PickerRow) => ReactNode;
}) {
	const asked = useDebounced(query);
	const agents = useAgentsPicker(workspace, { query: asked });
	const prefix = foldName(query.trim());
	const rows = [
		...(people.kind === "ready" ? people.rows : []),
		// The previous agent page can still be visible while the next query is loading.
		...(agents.kind === "ready" ? agents.rows.filter((row) => foldName(row.name).startsWith(prefix)) : []),
	];
	const more = agents.kind === "ready" && asked === query ? agents : undefined;
	const ready = (people.kind === "ready" && more !== undefined) || rows.length > 0 || more?.moreAfter === true;
	return (
		<>
			{ready ? <Rows key={asked} more={more} render={render} rows={rows} /> : null}
			<HoldError hold={people} />
			<HoldError hold={agents} />
		</>
	);
}

/** The choices, with More at the end of a paged list. The search stays visible while the rows scroll. */
function Rows({
	rows,
	more,
	render,
}: {
	readonly rows: readonly PickerRow[];
	readonly more?: Extract<PagedHold<PickerRow>, { kind: "ready" }>;
	readonly render: (row: PickerRow) => ReactNode;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	if (rows.length === 0 && more?.moreAfter !== true)
		return <RowNote data={{ "data-things-picker-none": "" }}>{t("noneFoundHere")}</RowNote>;
	return (
		<>
			<ScrollArea.Root>
				<ScrollArea.Viewport className={styles.results}>
					<RowList>
						{rows.map(render)}
						{more?.moreAfter === true ? (
							<ActionRow
								data={{ "data-things-more": "picker" }}
								disabled={action.pending}
								label={t("more")}
								onChoose={() => action.run((ctx) => more.more(ctx))}
								plain
							/>
						) : null}
					</RowList>
				</ScrollArea.Viewport>
				<ScrollArea.Scrollbar>
					<ScrollArea.Thumb />
				</ScrollArea.Scrollbar>
			</ScrollArea.Root>
			<ErrorLine text={action.error} />
		</>
	);
}
