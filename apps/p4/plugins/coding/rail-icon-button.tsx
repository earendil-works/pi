// The coding app's icon-only actions (the rail's, Inbox in the title bar) use the same accessible name and tooltip,
// unless the name also carries a count.

import { IconButton, type IconButtonProps, Tooltip } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";

/** Place the tip inside the window, including when the sidebar is collapsed. */
export function RailIconButton({
	label,
	side,
	children,
	...props
}: Omit<IconButtonProps, "children" | "density"> & {
	readonly label: string;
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
					<Tooltip.Popup data-coding-tip="">{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
