// The folder picker (`LocationPicker`, `/v1/web/sessions`): where a session works, as its words, a press opening its
// choices in the one picker frame (`PickerShell`). Read-only without `onChange`: the words alone. The icon look is a
// computer icon whose tooltip has the words (a pointer resting on it).

import { Button, type ButtonProps, IconButton, type IconButtonProps, Tooltip } from "@earendil-works/elanor-react";
import {
	ChevronRightIcon,
	ComputerIcon,
	KeyboardArrowDownIcon,
	PickerShell,
	useMessages,
} from "@earendil-works/p4/v1/web";
import type { ReactElement, ReactNode } from "react";
import type { LocationPickerProps } from "./contract.web.ts";
import styles from "./location-picker.module.css";
import { LocationChoices } from "./location-sheet.tsx";
import { LocationPath, LocationWords } from "./location-words.tsx";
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
		) : look === "icon" ? (
			<LocationIcon data-sessions-location="" label={t("whereItWorks")} tip={words} />
		) : look === "phrase" ? (
			// The phrase's words name the folder alone and carry the computer icon before the machine; its full path in
			// the tooltip.
			<PhraseTrigger data-sessions-location="" tip={<LocationPath value={value} workspace={workspace} />}>
				<span className={styles.words}>{words}</span>
			</PhraseTrigger>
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

/**
 * The icon look's trigger: a ghost computer icon named `label`, its tooltip `tip` (where it is); `rest` the props a
 * picker's trigger hands its element.
 */
export function LocationIcon({
	label,
	tip,
	...rest
}: { readonly label: string; readonly tip: ReactNode } & Omit<IconButtonProps, "children">) {
	return (
		<WithTip
			tip={tip}
			trigger={<IconButton {...rest} aria-label={label} className={styles.icon} hierarchy="tertiary" />}
		>
			<ComputerIcon />
		</WithTip>
	);
}

/** The phrase look's trigger: a ghost pill with its ⌄, its tooltip `tip` (the full path); `rest` as `LocationIcon`'s. */
function PhraseTrigger({
	tip,
	children,
	...rest
}: { readonly tip: ReactNode; readonly children: ReactNode } & Omit<ButtonProps, "children">) {
	return (
		<WithTip
			tip={tip}
			trigger={
				<Button
					{...rest}
					className={styles.pill}
					density="compact"
					hierarchy="tertiary"
					iconEnd={<KeyboardArrowDownIcon />}
				/>
			}
		>
			{children}
		</WithTip>
	);
}

/** `trigger` holding `children`, with `tip` in a tooltip while a pointer rests on it. */
function WithTip({
	tip,
	trigger,
	children,
}: {
	readonly tip: ReactNode;
	readonly trigger: ReactElement;
	readonly children: ReactNode;
}) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={trigger}>{children}</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup data-sessions-location-tip="">{tip}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
