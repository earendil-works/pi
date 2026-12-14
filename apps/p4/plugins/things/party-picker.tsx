// The picker as the components show it (Share's Add people, a group's Add member): the one search field (`SearchField`,
// bounded by the query's wire bound, so a paste never makes a call the host refuses), then the rows on the rows' grid
// (`ChoiceRow`: the party's mark and name, ✓ on the one picked), a failed list's reason. Persons and groups come whole
// and are filtered on the page as typed (the server's word rule, `matchesWords`), sorted by name: no request per
// keystroke. The sessions' agents are read a page at a time (`useAgentsPicker`), the query debounced, More while pages
// follow.

import { Stack } from "@earendil-works/elanor-react";
import type { Context, PickerRow, WorkspaceId } from "@earendil-works/p4/v1";
import { compareNames, matchesWords } from "@earendil-works/p4/v1";
import {
	ActionRow,
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	RowNote,
	SearchField,
	useAction,
	useMessages,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import { memo, type ReactNode, useMemo, useState } from "react";
import { useAgentsPicker, usePicker } from "@earendil-works/p4/v1/web/kit";
import { useDebounced } from "./debounced.ts";
import { ErrorLine } from "./error-line.tsx";
import { page } from "./page-messages.ts";
import { usePartyLabel, usePartyMark } from "./party-label.ts";

/**
 * The persons and groups (`people`) or the sessions' agents (`agents`) offered in `workspace`, searched;
 * `parties: "persons"` keeps only the persons (a group's members: a group is never one); `onPick` gets the one chosen,
 * `picked` the one marked chosen; while `disabled` (a single choice's write on its way) no row takes a pick;
 * `onSearch` hears each change of the search (a pick kept by its caller is no longer what the rows show).
 */
export function PartyPicker({
	workspace,
	purpose,
	parties,
	label,
	picked,
	disabled = false,
	onPick,
	onSearch,
}: {
	readonly workspace: WorkspaceId;
	readonly purpose: "people" | "agents";
	readonly parties?: "persons";
	readonly label: string;
	readonly picked?: string;
	readonly disabled?: boolean;
	readonly onPick: (row: PickerRow) => void;
	readonly onSearch?: () => void;
}) {
	const [query, setQuery] = useState("");
	const search = (next: string) => {
		setQuery(next);
		onSearch?.();
	};
	const partyLabel = usePartyLabel();
	const render = (row: PickerRow) => (
		<PartyChoice
			disabled={disabled}
			key={row.partyKey}
			name={partyLabel(row.party, row.name)}
			onPick={onPick}
			picked={row.partyKey === picked}
			row={row}
		/>
	);
	return (
		<Stack data-things-picker={purpose} gap="xSmall">
			<SearchField data={{ "data-things-picker-query": "" }} onChange={search} placeholder={label} value={query} />
			{purpose === "agents" ? (
				<AgentRows query={query} render={render} workspace={workspace} />
			) : (
				<WholeRows parties={parties} query={query} render={render} workspace={workspace} />
			)}
		</Stack>
	);
}

/** A paged list's window: whether more rows follow, and how to load them. */
type MoreRows = { readonly moreAfter: boolean; more(context: Context): Promise<null> };

/** One party as a choice: its mark and name, ✓ when picked; a memo row (its row object stays while unchanged). */
const PartyChoice = memo(function PartyChoice({
	row,
	name,
	picked,
	disabled,
	onPick,
}: {
	readonly row: PickerRow;
	readonly name: string;
	readonly picked: boolean;
	readonly disabled: boolean;
	readonly onPick: (row: PickerRow) => void;
}) {
	return (
		<ChoiceRow
			data={{ "data-things-pick": row.partyKey }}
			disabled={disabled}
			end={picked ? <CheckIcon /> : undefined}
			Icon={usePartyMark(row.party, name)}
			name={name}
			onChoose={() => onPick(row)}
		/>
	);
});

/** The persons and groups (the persons only, `parties: "persons"`) offered: whole, by name. */
function WholeRows({
	workspace,
	parties,
	query,
	render,
}: {
	readonly workspace: WorkspaceId;
	readonly parties: "persons" | undefined;
	readonly query: string;
	readonly render: (row: PickerRow) => ReactNode;
}) {
	const picker = usePicker(workspace, { purpose: "people" });
	const rows = picker.kind === "ready" ? picker.rows : undefined;
	// Filtered and sorted again only when the rows (a new array per change) or the query change.
	const matching = useMemo(
		() =>
			rows
				?.filter((row) => (parties === undefined || row.party.kind === "person") && matchesWords(row.name, query))
				.sort(compareNames),
		[rows, parties, query],
	);
	return <Rows hold={matching === undefined ? picker : { kind: "ready", rows: matching }} render={render} />;
}

/** The sessions' agents offered for `query` (debounced), a page at a time, in the walk's order. */
function AgentRows({
	workspace,
	query,
	render,
}: {
	readonly workspace: WorkspaceId;
	readonly query: string;
	readonly render: (row: PickerRow) => ReactNode;
}) {
	const asked = useDebounced(query);
	const agents = useAgentsPicker(workspace, { query: asked });
	// Each query's More its own: a query's refusal or pending page never shows under the next one's rows.
	return <Rows hold={agents} key={asked} more={agents.kind === "ready" ? agents : undefined} render={render} />;
}

/** `hold`'s rows as choices, More while a paged list's rows follow, a failed list's reason, or "Nothing matches.". */
function Rows({
	hold,
	more,
	render,
}: {
	readonly hold: WholeHold<PickerRow>;
	readonly more?: MoreRows;
	readonly render: (row: PickerRow) => ReactNode;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	if (hold.kind === "failed") return <ErrorLine failure={hold.error} />;
	if (hold.kind !== "ready") return null;
	if (hold.rows.length === 0) return <RowNote data={{ "data-things-picker-none": "" }}>{t("noneFoundHere")}</RowNote>;
	return (
		<>
			<ChoiceList>
				{hold.rows.map(render)}
				{more?.moreAfter === true ? (
					<ActionRow
						data={{ "data-things-more": "picker" }}
						disabled={action.pending}
						label={t("more")}
						onChoose={() => action.run((ctx) => more.more(ctx))}
						plain
					/>
				) : null}
			</ChoiceList>
			<ErrorLine text={action.error} />
		</>
	);
}
