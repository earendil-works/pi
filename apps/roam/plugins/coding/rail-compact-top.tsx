// The compact rail's top (the collapsed desktop sidebar, target §20, "The rail"): New and Search as icons alone, where
// the expanded rail has their rows; Inbox is the foot's in both forms (`rail-foot-view.tsx`).

import { Stack } from "@earendil-works/elanor-react";
import { CommandMenuButton } from "@earendil-works/pi-roam/v1/web/commands";
import styles from "./coding.module.css";
import rail from "./rail.module.css";
import type { RailModel } from "./rail-model.ts";
import { RailNewIcon } from "./rail-new.tsx";

/** New (left out where the reader can make nothing at the root) above Search. */
export function RailCompactTop({ model }: { readonly model: RailModel }) {
	return (
		<Stack
			align="center"
			className={`${rail.controls} ${styles.compactTop}`}
			data-coding-compact-top=""
			direction="column"
			gap="small"
		>
			<RailNewIcon model={model} />
			<CommandMenuButton tipSide="inline-end" />
		</Stack>
	);
}
