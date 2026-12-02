// `WorkspaceSwitcher` (the token is `/v1/web`'s, `contract.web.ts`): Elanor's project switcher over the person's
// topmost workspaces and Home (an interim until the switcher lists the apps the reader can reach, ERNDL-1409). Only
// places that open are listed: Pi's children the person is present in, and below each one they hold inert (a level on
// the way to where they are present, which opens nothing) its own places, walked down a level at a time, each inert
// level held while it is shown (one hold per inert level on the person's paths). Pi's hold (`useWorkspace()`) and its
// `children` are held by the frame for the page's life, so opening the menu holds only the inert levels below and a
// navigation keeps the one hold. A pick navigates to the workspace's own address (the page host writes its view in
// place) or to home.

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
import { Fragment, type ReactNode, useMemo } from "react";
import { messages } from "./messages.ts";
import styles from "./workspace-switcher.module.css";

/** No rows yet (a level's hold or its children loading). */
const NO_ROWS: readonly ChildRow[] = [];

/** `workspace`'s children as the person sees them (Pi's when left out), by name; none while they load. */
export function useLevel(workspace?: string): readonly ChildRow[] {
	const held = useWorkspace(workspace);
	const children = useWatch(held.kind === "ready" ? held.ref.children : undefined);
	const rows = children?.rows;
	// Sorted again only when the rows change (a new array per change).
	return useMemo(() => (rows === undefined ? NO_ROWS : [...rows].sort(compareNames)), [rows]);
}

/**
 * The places the person can open from `workspace` (Pi when left out), each drawn by `place`: its children they are
 * present in, and for each inert one (opening nothing) its own places in its stead, by name at each level.
 */
export function Places({
	workspace,
	place,
}: {
	readonly workspace?: string;
	readonly place: (row: ChildRow) => ReactNode;
}) {
	const rows = useLevel(workspace);
	return (
		<>
			{rows.map((row) =>
				row.presence.kind === "present" ? (
					<Fragment key={row.id}>{place(row)}</Fragment>
				) : (
					<Places key={row.id} place={place} workspace={row.id} />
				),
			)}
		</>
	);
}

/** The switcher: `current` on its trigger, Home and the roots in its menu. */
export function WorkspaceSwitcherPart({ current }: { readonly current: string }) {
	const { t } = useMessages(messages);
	const roots = useLevel();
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
									<Places
										place={(row) => (
											<ProjectSwitcher.Item
												data-switcher-root={row.id}
												onClick={() => navigate(targetPath({ kind: "workspace", workspace: row.id }))}
											>
												{row.name}
											</ProjectSwitcher.Item>
										)}
									/>
								</ProjectSwitcher.Group>
							</>
						) : null}
					</ProjectSwitcher.Popup>
				</ProjectSwitcher.Positioner>
			</ProjectSwitcher.Portal>
		</ProjectSwitcher.Root>
	);
}
