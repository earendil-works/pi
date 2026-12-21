// An icon button at the foot of a file in the File pane (Download): Elanor's ghost icon button, named by its label,
// which its tooltip shows too; on a phone a full touch target around the icon.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import styles from "./files.module.css";

/** A file button labelled `label` showing `children`, its press `onClick`, its test hooks `data`. */
export function FileButton({
	label,
	children,
	onClick,
	disabled,
	data,
}: {
	readonly label: string;
	readonly children: ReactNode;
	readonly onClick: () => void;
	readonly disabled?: boolean;
	readonly data: Readonly<Record<`data-${string}`, string>>;
}) {
	const narrow = useNarrowViewport();
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<IconButton
						aria-label={label}
						className={styles.fileButton}
						data-narrow={narrow ? "" : undefined}
						density="compact"
						disabled={disabled}
						hierarchy="tertiary"
						onClick={onClick}
						{...data}
					/>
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
