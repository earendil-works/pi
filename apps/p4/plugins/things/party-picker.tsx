// The picker as the components show it (Share's Add people, Invite's group, a group's Add member): a search field
// bounded by the query's wire bound (`QUERY_MAX`, so a paste never makes a call the host refuses), its rows a button
// each, a failed list's reason. Persons and groups come whole and are filtered on the page as typed (the server's word
// rule, `matchesWords`), sorted by name: no request per keystroke. The sessions' agents are read a page at a time
// (`useAgentsPicker`), the query debounced, "More" while pages follow.

import { Button, Field, Input, Stack } from "@earendil-works/elanor-react";
import { type PickerRow, QUERY_MAX, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	compareNames,
	matchesWords,
	useAgentsPicker,
	useNarrowViewport,
	usePicker,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useMemo, useState } from "react";
import { useDebounced } from "./debounced.ts";
import { FoldedRows } from "./folded-rows.tsx";
import styles from "./page-parts.module.css";
import { usePartyLabel } from "./party-label.ts";

/**
 * The persons and groups (`people`), the sessions' agents (`agents`) or the invite groups (`inviteGroup`) offered in
 * `workspace`, searched; `parties: "persons"` keeps only the persons (a group's members: a group is never one);
 * `onPick` gets the one chosen; while `disabled` (a single choice's write on its way) no row takes a pick.
 */
export function PartyPicker({
	workspace,
	purpose,
	parties,
	label,
	disabled = false,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly purpose: "people" | "agents" | "inviteGroup";
	readonly parties?: "persons";
	readonly label: string;
	readonly disabled?: boolean;
	readonly onPick: (row: PickerRow) => void;
}) {
	const [query, setQuery] = useState("");
	const partyLabel = usePartyLabel();
	const narrow = useNarrowViewport();
	const render = (row: PickerRow) => (
		<li className={styles.row} key={row.partyKey}>
			<Button
				className={narrow ? styles.touch : undefined}
				data-things-pick={row.partyKey}
				density={narrow ? undefined : "compact"}
				disabled={disabled}
				hierarchy="tertiary"
				onClick={() => onPick(row)}
			>
				{partyLabel(row.party, row.name)}
			</Button>
		</li>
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
				<WholeRows parties={parties} purpose={purpose} query={query} render={render} workspace={workspace} />
			)}
		</Stack>
	);
}

/** The persons and groups (the persons only, `parties: "persons"`), or the invite groups, offered: whole, by name. */
function WholeRows({
	workspace,
	purpose,
	parties,
	query,
	render,
}: {
	readonly workspace: WorkspaceId;
	readonly purpose: "people" | "inviteGroup";
	readonly parties: "persons" | undefined;
	readonly query: string;
	readonly render: (row: PickerRow) => ReactNode;
}) {
	const picker = usePicker(workspace, { purpose });
	const rows = picker.kind === "ready" ? picker.rows : undefined;
	// Filtered again only when the rows (a new array per change) or the query change.
	const matching = useMemo(
		() =>
			rows?.filter((row) => (parties === undefined || row.party.kind === "person") && matchesWords(row.name, query)),
		[rows, parties, query],
	);
	const shown: WholeHold<PickerRow> = matching === undefined ? picker : { kind: "ready", rows: matching };
	return (
		<FoldedRows
			empty={undefined}
			hidden={NEVER}
			hold={shown}
			marker={`picker-${purpose}`}
			order={compareNames}
			render={render}
		/>
	);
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
	return (
		<FoldedRows
			empty={undefined}
			hidden={NEVER}
			hold={agents}
			marker="picker-agents"
			more={agents.kind === "ready" ? agents : undefined}
			render={render}
		/>
	);
}

/** No picker row is folded. */
const NEVER = () => false;
