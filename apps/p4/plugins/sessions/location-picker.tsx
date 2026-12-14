// The folder picker (`LocationPicker`, `/v1/web`; the start screen's pill is `StartLocationPicker` over it): where a
// session works, as its words ("🖥 This device · ~/code/pi ▾" in the model picker's ghost look, a settings row's
// value "~/code/pi · This device ›", or a session header's line "slayer · ~/code/pi"), a press opening its choices
// (`location-sheet.tsx`) in the one picker frame (`PickerShell`: a popover on a desktop, a sheet on a phone that Back
// closes first, staying a sheet across a rotation while open; each opening at the choosing step). A folder picked
// there is handed on and closes it. Read-only without `onChange`: the words alone (`location-words.tsx`).

import { Button } from "@earendil-works/elanor-react";
import type { Location } from "@earendil-works/p4/v1/harness";
import {
	ChevronRightIcon,
	ComputerIcon,
	KeyboardArrowDownIcon,
	PickerShell,
	useMessages,
} from "@earendil-works/p4/v1/web";
import type { LocationPickerProps } from "./contract.web.ts";
import styles from "./location-picker.module.css";
import { LocationChoices } from "./location-sheet.tsx";
import { LocationWords } from "./location-words.tsx";
import { messages } from "./messages.ts";

/** The picker (see the file's head). */
export function LocationPickerView({ workspace, value, onChange, empty, look }: LocationPickerProps) {
	const { t } = useMessages(messages);
	const words = <LocationWords empty={empty} look={look} value={value} workspace={workspace} />;
	if (onChange === undefined)
		return (
			<span className={styles.read} data-sessions-location-words="">
				{words}
			</span>
		);
	const trigger =
		look === "line" ? (
			<button className={styles.line} data-sessions-location="" type="button">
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
			>
				<span className={styles.words}>{words}</span>
			</Button>
		) : (
			<button className={styles.row} data-sessions-location="" type="button">
				<span className={styles.words}>{words}</span>
				<ChevronRightIcon className={styles.chevron} />
			</button>
		);
	return (
		<PickerShell
			align={look === "row" ? "end" : "start"}
			data={{ "data-sessions-location-popup": "" }}
			title={t("whereItWorks")}
			trigger={trigger}
		>
			{(close) => (
				<LocationChoices
					nullIsHome={empty === undefined}
					onPick={(location) => {
						onChange(location);
						close();
					}}
					value={value}
					workspace={workspace}
				/>
			)}
		</PickerShell>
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
