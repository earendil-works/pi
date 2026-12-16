// The group's Add member picker and the rows and name filtering shared with Add access.

import { ScrollArea, Stack } from "@earendil-works/elanor-react";
import type { PickerRow, WorkspaceId } from "@earendil-works/p4/v1";
import { compareNames, matches, wordsOf } from "@earendil-works/p4/v1";
import {
	ActionRow,
	ChoiceRow,
	type PagedHold,
	RowList,
	RowNote,
	SearchField,
	useAction,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { usePicker } from "@earendil-works/p4/v1/web/kit";
import { memo, type ReactNode, useMemo, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import { HoldError } from "./hold-error.tsx";
import { page } from "./page-messages.ts";
import { usePartyLabel, usePartyMark } from "./party-label.ts";
import styles from "./party-picker.module.css";
import { usePeopleTexts } from "./people-lines.ts";

type PickParty = (row: PickerRow, description?: string) => void;

/** Searches potential group members and passes the chosen person to the caller. */
export function PartyPicker({
	workspace,
	label,
	disabled = false,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly label: string;
	readonly disabled?: boolean;
	readonly onPick: (row: PickerRow) => void;
}) {
	const [query, setQuery] = useState("");
	return (
		<Stack align="stretch" data-things-picker="members" gap="xSmall">
			<SearchField data={{ "data-things-picker-query": "" }} onChange={setQuery} placeholder={label} value={query} />
			<DirectoryChoices disabled={disabled} kind="person" onPick={onPick} query={query} workspace={workspace} />
		</Stack>
	);
}

/** The live people or groups directory, shared by Add access and Add member. */
export function DirectoryChoices({
	workspace,
	query,
	kind,
	disabled,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly query: string;
	readonly kind: "person" | "group";
	readonly disabled?: boolean;
	readonly onPick: PickParty;
}) {
	const held = usePicker(workspace, { purpose: "people" });
	const directory = held.kind === "ready" ? held.rows : undefined;
	const rows = useMemo(() => {
		const words = wordsOf(query);
		return directory?.filter((row) => row.party.kind === kind && matches(row.name, words)).sort(compareNames);
	}, [directory, kind, query]);
	const { t } = useMessages(page);
	const label = usePartyLabel();
	const texts = usePeopleTexts();
	if (rows === undefined) return <HoldError hold={held} />;
	return (
		<PickerResults empty={rows.length === 0}>
			<RowList>
				{rows.map((row) => (
					<PartyChoice
						description={row.members === undefined ? undefined : t("pickerMemberCount", row.members)}
						disabled={disabled}
						end={row.rosterPlugin === undefined ? undefined : texts.groupKind(row.rosterPlugin)}
						key={row.partyKey}
						name={label(row.party, row.name)}
						onPick={onPick}
						row={row}
					/>
				))}
			</RowList>
		</PickerResults>
	);
}

/** One party as a choice with its mark, name and available context. */
export const PartyChoice = memo(function PartyChoice({
	row,
	name,
	end,
	description,
	disabled,
	onPick,
}: {
	readonly row: PickerRow;
	readonly name: string;
	readonly end?: string;
	readonly description?: string;
	readonly disabled?: boolean;
	readonly onPick: PickParty;
}) {
	return (
		<ChoiceRow
			data={{ "data-things-pick": row.partyKey }}
			description={description}
			disabled={disabled}
			end={end}
			Icon={usePartyMark(row.party, name)}
			name={name}
			onChoose={() => onPick(row, description)}
		/>
	);
});

/** The choices, with More at the end of a paged list. The search stays visible while the rows scroll. */
export function PickerResults({
	children,
	empty,
	more,
}: {
	readonly children: ReactNode;
	readonly empty?: boolean;
	readonly more?: Extract<PagedHold<PickerRow>, { kind: "ready" }>;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	if (empty && more?.moreAfter !== true)
		return <RowNote data={{ "data-things-picker-none": "" }}>{t("noneFoundHere")}</RowNote>;
	return (
		<>
			<ScrollArea.Root>
				<ScrollArea.Viewport className={styles.results}>
					{children}
					{more?.moreAfter === true ? (
						<RowList>
							<ActionRow
								data={{ "data-things-more": "picker" }}
								disabled={action.pending}
								label={t("more")}
								onChoose={() => action.run((ctx) => more.more(ctx))}
								plain
							/>
						</RowList>
					) : null}
				</ScrollArea.Viewport>
				<ScrollArea.Scrollbar>
					<ScrollArea.Thumb />
				</ScrollArea.Scrollbar>
			</ScrollArea.Root>
			<ErrorLine text={action.error} />
		</>
	);
}
