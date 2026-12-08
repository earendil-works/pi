// The picker as the components show it (Share's Add people, a group's Add member): a search field bounded by the
// query's wire bound (`QUERY_MAX`, so a paste never makes a call the host refuses), then the rows on the rows' grid
// (`ChoiceRow`: the party's icon and name, ✓ on the one picked), a failed list's reason. Persons and groups come whole
// and are filtered on the page as typed (the server's word rule, `matchesWords`), sorted by name: no request per
// keystroke. The sessions' agents are read a page at a time (`useAgentsPicker`), the query debounced, More while pages
// follow.

import { Field, Input, Stack } from "@earendil-works/elanor-react";
import { type PickerRow, QUERY_MAX, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	ActionRow,
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	compareNames,
	matchesWords,
	RowNote,
	useAction,
	useAgentsPicker,
	useMessages,
	usePicker,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useMemo, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { useDebounced } from "./debounced.ts";
import type { MoreRows } from "./folded-rows.tsx";
import { page } from "./page-messages.ts";
import { partyIcon, usePartyLabel } from "./party-label.ts";

/**
 * The persons and groups (`people`) or the sessions' agents (`agents`) offered in `workspace`, searched;
 * `parties: "persons"` keeps only the persons (a group's members: a group is never one); `onPick` gets the one chosen,
 * `picked` the one marked chosen; while `disabled` (a single choice's write on its way) no row takes a pick.
 */
export function PartyPicker({
	workspace,
	purpose,
	parties,
	label,
	picked,
	disabled = false,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly purpose: "people" | "agents";
	readonly parties?: "persons";
	readonly label: string;
	readonly picked?: string;
	readonly disabled?: boolean;
	readonly onPick: (row: PickerRow) => void;
}) {
	const [query, setQuery] = useState("");
	const partyLabel = usePartyLabel();
	const render = (row: PickerRow) => (
		<ChoiceRow
			data={{ "data-things-pick": row.partyKey }}
			disabled={disabled}
			end={row.partyKey === picked ? <CheckIcon /> : undefined}
			Icon={partyIcon(row.party)}
			key={row.partyKey}
			name={partyLabel(row.party, row.name)}
			onChoose={() => onPick(row)}
		/>
	);
	return (
		<Stack data-things-picker={purpose} gap="xSmall">
			<Field.Root>
				<Field.Label>{label}</Field.Label>
				<Input
					data-things-picker-query=""
					maxLength={QUERY_MAX}
					onValueChange={(value: string) => setQuery(value)}
					value={query}
				/>
			</Field.Root>
			{purpose === "agents" ? (
				<AgentRows query={query} render={render} workspace={workspace} />
			) : (
				<WholeRows parties={parties} query={query} render={render} workspace={workspace} />
			)}
		</Stack>
	);
}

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
	const agents = useAgentsPicker(workspace, { query: useDebounced(query) });
	return <Rows hold={agents} more={agents.kind === "ready" ? agents : undefined} render={render} />;
}

/** `hold`'s rows as choices, More while a paged list's rows follow, a failed list's reason, "Nothing matches." for none. */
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
	if (hold.kind === "failed") return <ActionError failure={hold.error} />;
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
			<ActionError text={action.error} />
		</>
	);
}
