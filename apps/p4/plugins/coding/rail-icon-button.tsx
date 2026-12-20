// The rail's icon-only actions use the same accessible name and tooltip, unless the name also carries a count (`tip`).

import { IconButton, type IconButtonProps, Tooltip } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";

/** Place the tip inside the window, including when the sidebar is collapsed. */
export function RailIconButton({
	label,
	tip = label,
	side,
	children,
	...props
}: Omit<IconButtonProps, "children" | "density"> & {
	readonly label: string;
	/** The tooltip, where it differs from the accessible name (the name with a count, the tip without). */
	readonly tip?: string;
	readonly side: "top" | "bottom" | "inline-end";
	readonly children: ReactNode;
}) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={<IconButton aria-label={label} density="compact" {...props} />}>
				{children}
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side={side}>
					<Tooltip.Popup data-coding-tip="">{tip}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
