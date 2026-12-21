// An icon button of the Terminals pane (the list's + and ×, its menus' triggers): Elanor's ghost icon button, named by
// its label, which its tooltip shows too (a pointer resting on it); on a phone a full touch target around the icon.

import { IconButton, type IconButtonProps, Tooltip } from "@earendil-works/elanor-react";
import { useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import styles from "./pane.module.css";

/** What a pane button takes: its label, its icon, what a press (and a key on it) does, and its test hooks. */
export type PaneButtonProps = {
	readonly label: string;
	readonly children: ReactNode;
	readonly onClick?: (event: MouseEvent) => void;
	readonly onKeyDown?: (event: KeyboardEvent) => void;
	readonly disabled?: boolean;
	readonly data: Readonly<Record<`data-${string}`, string>>;
};

/** A pane button with its tooltip (see the file's head). */
export function PaneButton({ label, children, onClick, onKeyDown, disabled, data }: PaneButtonProps) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<PaneIconButton data={data} disabled={disabled} label={label} onClick={onClick} onKeyDown={onKeyDown} />
				}
			>
				{children}
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/**
 * A pane button without a tooltip (a menu's trigger: its menu says what it offers); `rest` the props a trigger hands
 * its element.
 */
export function PaneIconButton({
	label,
	data,
	...rest
}: Omit<PaneButtonProps, "children"> & Omit<IconButtonProps, "children" | "onClick" | "onKeyDown">) {
	const narrow = useNarrowViewport();
	return (
		<IconButton
			{...rest}
			aria-label={label}
			className={styles.touch}
			data-narrow={narrow ? "" : undefined}
			hierarchy="tertiary"
			{...data}
		/>
	);
}
