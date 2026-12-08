// Where a new session is made (the start screen's Where, D949): its trigger in the model picker's ghost look (the
// place's kind icon, its name, ▾), opening one searchable list of the places at and below the rail's root where the
// person may make a session (`useRolePlaces` with the session kind's make rule over their role there, inherited too),
// each a row with its kind's icon, its name and its path above it, the chosen one ✓; a popover on a desktop, a sheet on
// a phone (Back closes it first). A pick hands the place on and closes the list.

import { Button, Input, Popover, Stack } from "@earendil-works/elanor-react";
import { type KindName, SessionWorkspace, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	KeyboardArrowDownIcon,
	matchesWords,
	SheetFrame,
	useKindIcon,
	useMessages,
	useNarrowViewport,
	usePopup,
	useRolePlaces,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/** One place on the list: its id, kind, name and the names of the places above it from the root. */
type Place = { readonly workspace: WorkspaceId; readonly kind: KindName; readonly name: string; readonly path: string };

/** The picker (see the file's head): `value` the chosen place, `root` the top of the list. */
export function PlacePicker({
	root,
	value,
	onChange,
}: {
	readonly root: WorkspaceId;
	readonly value: WorkspaceId;
	readonly onChange: (place: WorkspaceId) => void;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const popup = usePopup();
	const sheet = useSheet();
	const places = usePlaces(root);
	const iconOf = useKindIcon();
	const chosen = places.find((place) => place.workspace === value);
	const Icon = chosen === undefined ? undefined : iconOf(chosen.kind);
	const pick = (place: WorkspaceId) => {
		onChange(place);
		if (sheet.isOpen(SHEET)) sheet.close();
		popup.onOpenChange(false);
	};
	const trigger = (
		<Button
			className={styles.whereTrigger}
			data-coding-where={value}
			density="compact"
			hierarchy="tertiary"
			iconEnd={<KeyboardArrowDownIcon />}
			iconStart={Icon === undefined ? undefined : <Icon />}
			onClick={narrow ? () => sheet.open(SHEET) : undefined}
		>
			<span className={styles.whereName}>{chosen?.name ?? ""}</span>
		</Button>
	);
	const list = <PlaceList onPick={pick} places={places} value={value} />;
	if (narrow || sheet.isOpen(SHEET))
		return (
			<>
				{trigger}
				{sheet.isOpen(SHEET) ? (
					<SheetFrame onClose={sheet.close} title={t("whereTitle")}>
						{list}
					</SheetFrame>
				) : null}
			</>
		);
	return (
		<Popover.Root {...popup}>
			<Popover.Trigger render={trigger} />
			<Popover.Portal>
				<Popover.Positioner align="start" sideOffset={4}>
					<Popover.Popup className={styles.wherePopup} data-coding-where-popup="">
						{list}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The picker's sheet on a phone. */
const SHEET = "where";

/**
 * The places at and below `root` where the person may make a session (`useRolePlaces` with the session kind's make
 * rule over their role there), by path and name.
 */
function usePlaces(root: WorkspaceId): readonly Place[] {
	const held = useRolePlaces(root, { makes: SessionWorkspace });
	const rows = held.kind === "ready" ? held.rows : undefined;
	return useMemo(() => {
		const places = (rows ?? []).map((row) => ({
			workspace: row.workspace,
			kind: row.kind,
			name: row.name,
			// The path from Pi down to the place, itself last.
			path: row.path
				.slice(0, -1)
				.map((step) => step.name)
				.join(" › "),
		}));
		return places.sort((a, b) => `${a.path} › ${a.name}`.localeCompare(`${b.path} › ${b.name}`));
	}, [rows]);
}

/** The searchable list: a field, then each place matching it as a row, the chosen one ✓. */
function PlaceList({
	places,
	value,
	onPick,
}: {
	readonly places: readonly Place[];
	readonly value: WorkspaceId;
	readonly onPick: (place: WorkspaceId) => void;
}) {
	const { t } = useMessages(messages);
	const iconOf = useKindIcon();
	const [query, setQuery] = useState("");
	const shown = places.filter((place) => matchesWords(`${place.path} ${place.name}`, query));
	return (
		<Stack gap="small">
			<div className={styles.whereSearch}>
				<Input
					aria-label={t("findPlace")}
					autoFocus
					data-coding-where-query=""
					onValueChange={(next: string) => setQuery(next)}
					placeholder={t("findPlace")}
					value={query}
				/>
			</div>
			<ChoiceList>
				{shown.map((place) => (
					<ChoiceRow
						current={place.workspace === value}
						data={{ "data-coding-where-place": place.workspace }}
						end={
							<>
								<span>{place.path}</span>
								{place.workspace === value ? <CheckIcon /> : null}
							</>
						}
						Icon={iconOf(place.kind)}
						key={place.workspace}
						name={place.name}
						onChoose={() => onPick(place.workspace)}
					/>
				))}
			</ChoiceList>
		</Stack>
	);
}
