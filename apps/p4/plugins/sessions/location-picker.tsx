// The folder picker (`LocationPicker`, `/v1/web`; the start screen's pill is `StartLocationPicker` over it): where a
// session works, as its words ("🖥 This device · ~/code/pi ▾" in the model picker's ghost look, a settings row's
// value "~/code/pi · This device ›", or a session header's line "slayer · ~/code/pi"), a press opening its choices (`location-sheet.tsx`) in a popover on a desktop and a
// sheet on a phone (Back closes it first; it stays a sheet across a rotation while open: its entry is in the history).
// A folder picked there is handed on and closes it. Read-only without `onChange`: the words alone
// (`location-words.tsx`).

import { Button, Popover } from "@earendil-works/elanor-react";
import type { Location } from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	ComputerIcon,
	KeyboardArrowDownIcon,
	SheetFrame,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import type { LocationPickerProps } from "./contract.web.ts";
import styles from "./location-picker.module.css";
import { LocationChoices } from "./location-sheet.tsx";
import { LocationWords } from "./location-words.tsx";
import { messages } from "./messages.ts";

/** The picker (see the file's head). */
export function LocationPickerView({ workspace, value, onChange, empty, look }: LocationPickerProps) {
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const popup = usePopup();
	// Each opening of the popover starts at the choosing state: one reopened while its last close still fades keeps its
	// choices mounted, so they are keyed by the opening.
	const [opening, setOpening] = useState(0);
	const { t } = useMessages(messages);
	const words = <LocationWords empty={empty} look={look} value={value} workspace={workspace} />;
	if (onChange === undefined)
		return (
			<span className={styles.read} data-sessions-location-words="">
				{words}
			</span>
		);
	const pick = (location: Location) => {
		onChange(location);
		if (sheet.isOpen(SHEET)) sheet.close();
		popup.onOpenChange(false);
	};
	const inSheet = narrow || sheet.isOpen(SHEET);
	const trigger =
		look === "line" ? (
			<button
				className={styles.line}
				data-sessions-location=""
				onClick={inSheet ? () => sheet.open(SHEET) : undefined}
				type="button"
			>
				{words}
			</button>
		) : look === "pill" ? (
			<Button
				className={styles.pill}
				data-sessions-location=""
				density="compact"
				hierarchy="tertiary"
				iconEnd={<KeyboardArrowDownIcon />}
				iconStart={<ComputerIcon />}
				onClick={inSheet ? () => sheet.open(SHEET) : undefined}
			>
				<span className={styles.words}>{words}</span>
			</Button>
		) : (
			<button
				className={styles.row}
				data-sessions-location=""
				onClick={inSheet ? () => sheet.open(SHEET) : undefined}
				type="button"
			>
				<span className={styles.words}>{words}</span>
				<ChevronRightIcon className={styles.chevron} />
			</button>
		);
	const choices = (
		<LocationChoices
			key={opening}
			nullIsHome={empty === undefined}
			onPick={pick}
			value={value}
			workspace={workspace}
		/>
	);
	if (inSheet)
		return (
			<>
				{trigger}
				{sheet.isOpen(SHEET) ? (
					<SheetFrame onClose={sheet.close} title={t("whereItWorks")}>
						<div className={styles.sheet}>{choices}</div>
					</SheetFrame>
				) : null}
			</>
		);
	return (
		<Popover.Root
			// A row the choices replace at its own press (Browse…, a folder) is gone from the page when Base UI looks:
			// that press is inside, not outside.
			onOpenChange={(open, details) => {
				if (open) setOpening((count) => count + 1);
				if (open || !pressedReplaced(details)) popup.onOpenChange(open);
			}}
			open={popup.open}
		>
			<Popover.Trigger render={trigger} />
			<Popover.Portal>
				<Popover.Positioner align={look === "row" ? "end" : "start"} sideOffset={4}>
					<Popover.Popup aria-label={t("whereItWorks")} className={styles.popup} data-sessions-location-popup="">
						{choices}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The start screen's pill (`StartLocationPicker`): the picker as a pill, for one new session's make. */
export function StartLocationPill(props: {
	readonly workspace: LocationPickerProps["workspace"];
	readonly value: Location | null;
	readonly onChange: (location: Location | null) => void;
}) {
	return <LocationPickerView {...props} look="pill" />;
}

/** Whether a close is a press "outside" on an element no longer in the page (see its caller). */
function pressedReplaced(details: { readonly reason: string; readonly event: Event }): boolean {
	// A DOM event's target: a trust boundary of the browser's.
	return (
		details.reason === "outside-press" && details.event.target instanceof Node && !details.event.target.isConnected
	);
}

/** The picker's sheet on a phone. */
const SHEET = "location";
