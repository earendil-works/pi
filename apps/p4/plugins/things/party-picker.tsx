// The picker as the components show it (Who is here's Add, Who may's Add a party, Invite's group): a search field
// bounded by the query's wire bound (`QUERY_MAX`, so a paste never makes a call the host refuses), its rows a button
// each, "More" while rows follow, a failed list's reason. The query is debounced: each one a search of the one list.

import { Button, Field, Input, Stack } from "@earendil-works/elanor-react";
import { type PickerRow, QUERY_MAX } from "@earendil-works/p4/v1";
import { usePicker } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { useDebounced } from "./debounced.ts";
import { FoldedRows } from "./folded-rows.tsx";
import styles from "./page-parts.module.css";
import { usePartyLabel } from "./party-label.ts";

/**
 * The persons and groups (`people`), the sessions' agents (`agents`) or the invite groups (`inviteGroup`) offered in
 * `workspace`, searched; `onPick` gets the one chosen.
 */
export function PartyPicker({
	workspace,
	purpose,
	label,
	onPick,
}: {
	readonly workspace: string;
	readonly purpose: "people" | "agents" | "inviteGroup";
	readonly label: string;
	readonly onPick: (row: PickerRow) => void;
}) {
	const [query, setQuery] = useState("");
	const picker = usePicker(workspace, { query: useDebounced(query), purpose });
	const partyLabel = usePartyLabel();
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
			<FoldedRows
				empty={undefined}
				hidden={NEVER}
				hold={picker}
				marker={`picker-${purpose}`}
				render={(row) => (
					<li className={styles.row} key={row.key}>
						<Button data-things-pick={row.key} density="compact" hierarchy="tertiary" onClick={() => onPick(row)}>
							{partyLabel(row.party, row.label)}
						</Button>
					</li>
				)}
			/>
		</Stack>
	);
}

/** No picker row is folded. */
const NEVER = () => false;
