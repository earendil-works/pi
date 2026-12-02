// `WorkspaceSwitcher` (the token is `/v1/web`'s, `contract.web.ts`): Elanor's project switcher over the person's
// topmost workspaces and Home. The roots are Pi's children as the person sees them (present, or inert toward where they
// are present; an interim until the switcher lists the apps the reader can reach, ERNDL-1409): Pi's hold
// (`useWorkspace()`) and its `children`, which the frame holds for the page's life, so opening the menu fetches nothing
// and a navigation keeps the one hold. A pick navigates to the workspace's own address (the page host writes its view
// in place) or to home.

import { ProjectSwitcher } from "@earendil-works/elanor-react";
import type { ChildRow } from "@earendil-works/p4/v1";
import {
	compareNames,
	homePath,
	navigate,
	targetPath,
	useMessages,
	usePopup,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { messages } from "./messages.ts";
import styles from "./workspace-switcher.module.css";

/** No roots yet (Pi's hold or its children loading). */
const NO_ROOTS: readonly ChildRow[] = [];

/** The person's topmost workspaces: Pi's children as they see them, by name (empty while they load). */
export function useRoots(): readonly ChildRow[] {
	const held = useWorkspace();
	const children = useWatch(held.kind === "ready" ? held.ref.children : undefined);
	const rows = children?.rows;
	// Sorted again only when the rows change (a new array per change).
	return useMemo(() => (rows === undefined ? NO_ROOTS : [...rows].sort(compareNames)), [rows]);
}

/** The switcher: `current` on its trigger, Home and the roots in its menu. */
export function WorkspaceSwitcherPart({ current }: { readonly current: string }) {
	const { t } = useMessages(messages);
	const roots = useRoots();
	const popup = usePopup();
	return (
		<ProjectSwitcher.Root {...popup}>
			<ProjectSwitcher.Trigger className={styles.trigger} data-switcher="">
				<span className={styles.label}>{current}</span>
			</ProjectSwitcher.Trigger>
			<ProjectSwitcher.Portal>
				<ProjectSwitcher.Positioner align="start" sideOffset={4}>
					<ProjectSwitcher.Popup data-switcher-popup="">
						<ProjectSwitcher.Item data-switcher-home="" onClick={() => navigate(homePath([]))}>
							{t("home")}
						</ProjectSwitcher.Item>
						{roots.length > 0 ? (
							<>
								<ProjectSwitcher.Separator />
								<ProjectSwitcher.Group>
									<ProjectSwitcher.GroupLabel>{t("workspaces")}</ProjectSwitcher.GroupLabel>
									{roots.map((row) => (
										<ProjectSwitcher.Item
											data-switcher-root={row.id}
											key={row.id}
											onClick={() => navigate(targetPath({ kind: "workspace", workspace: row.id }))}
										>
											{row.name}
										</ProjectSwitcher.Item>
									))}
								</ProjectSwitcher.Group>
							</>
						) : null}
					</ProjectSwitcher.Popup>
				</ProjectSwitcher.Positioner>
			</ProjectSwitcher.Portal>
		</ProjectSwitcher.Root>
	);
}
