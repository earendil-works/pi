// The folder picker (`LocationPicker`, `/v1/web/sessions`): where a session works, as its words, a press opening its
// choices in the one picker frame (`PickerShell`). Read-only without `onChange`: the words alone. The icon look is a
// computer icon whose tooltip has the words (a pointer resting on it); the phrase look names the folder alone, its full
// path in a tooltip and in the words' description (a screen reader's, where no pointer rests).

import { Button, type ButtonProps, IconButton, type IconButtonProps, Tooltip } from "@earendil-works/elanor-react";
import type { Location } from "@earendil-works/p4/v1/harness";
import {
	ChevronRightIcon,
	ComputerIcon,
	KeyboardArrowDownIcon,
	PickerShell,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { type ReactElement, type ReactNode, useId } from "react";
import type { LocationPickerProps } from "./contract.web.ts";
import styles from "./location-picker.module.css";
import { LocationChoices } from "./location-sheet.tsx";
import { LocationWords, useLocationFolder } from "./location-words.tsx";
import { messages } from "./messages.ts";

/** The picker (see the file's head). */
export function LocationPickerView({ workspace, value, onChange, empty, look }: LocationPickerProps) {
	const { t } = useMessages(messages);
	const words = <LocationWords empty={empty} look={look} value={value} workspace={workspace} />;
	if (onChange === undefined)
		return look === "phrase" ? (
			<WithPath
				trigger={(described) => (
					<span aria-describedby={described} className={styles.read} data-sessions-location-words="" />
				)}
				value={value}
				workspace={workspace}
			>
				{words}
			</WithPath>
		) : (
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
			<PhraseTrigger data-sessions-location="" location={value} workspace={workspace}>
				<span className={styles.words}>{words}</span>
			</PhraseTrigger>
		) : look === "pill" ? (
			<Pill data-sessions-location="" iconStart={<ComputerIcon />}>
				<span className={styles.words}>{words}</span>
			</Pill>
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

/** The pill and phrase looks' ghost button with its ⌄ (`className` added to the pill's); `rest` as `LocationIcon`'s. */
function Pill({ className, ...rest }: ButtonProps) {
	return (
		<Button
			{...rest}
			className={className === undefined ? styles.pill : `${styles.pill} ${className}`}
			density="compact"
			hierarchy="tertiary"
			iconEnd={<KeyboardArrowDownIcon />}
		/>
	);
}

/** The phrase look's trigger: the pill at the sentence's type, the folder's full path its tooltip and description. */
function PhraseTrigger({
	workspace,
	location,
	children,
	...rest
}: {
	readonly workspace: LocationPickerProps["workspace"];
	readonly location: Location | null;
	readonly children: ReactNode;
} & Omit<ButtonProps, "children">) {
	return (
		<WithPath
			trigger={(described) => <Pill {...rest} aria-describedby={described} className={styles.phrase} />}
			value={location}
			workspace={workspace}
		>
			{children}
		</WithPath>
	);
}

/**
 * `trigger` (made with the id of the description it names) holding `children`, location `value`'s full path in a
 * tooltip while a pointer rests on it and in a hidden description beside it: a tooltip is the pointer's alone (Elanor's
 * Tooltip sets no description, and a touch screen shows none). The path reads left to right in a right-to-left page.
 */
function WithPath({
	workspace,
	value,
	trigger,
	children,
}: {
	readonly workspace: LocationPickerProps["workspace"];
	readonly value: Location | null;
	readonly trigger: (described: string) => ReactElement;
	readonly children: ReactNode;
}) {
	const { path } = useLocationFolder(workspace, value);
	const described = useId();
	return (
		<>
			<WithTip tip={<bdi dir="ltr">{path}</bdi>} trigger={trigger(described)}>
				{children}
			</WithTip>
			<span hidden id={described}>
				{path}
			</span>
		</>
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
