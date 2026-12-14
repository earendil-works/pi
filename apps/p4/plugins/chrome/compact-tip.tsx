// The tooltip naming a compact control (a collapsed sidebar's π, app switcher and account): the control's name, at its
// inline end, while the control shows no words of its own. Drawn disabled otherwise, never left out, so the control
// stays the same element across both forms and a focus on it stays (Elanor's Sidebar keeps its trigger so).

import { Tooltip } from "@earendil-works/elanor-react";
import type { ReactElement } from "react";

/** `children`, the control, with its name `label` as a tooltip while `shown`. */
export function CompactTip({
	label,
	shown,
	children,
}: {
	readonly label: string;
	readonly shown: boolean;
	readonly children: ReactElement;
}) {
	return (
		<Tooltip.Root disabled={!shown}>
			<Tooltip.Trigger render={children} />
			<Tooltip.Portal>
				<Tooltip.Positioner side="inline-end">
					<Tooltip.Popup data-compact-tip="">{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
