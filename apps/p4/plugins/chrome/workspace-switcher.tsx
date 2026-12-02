// `WorkspaceSwitcher` (the token is `/v1/web`'s, `contract.web.ts`): Elanor's project switcher over the person's
// topmost workspaces and Home. The roots are the page's own list (`screen: PAGE_SCREEN`), which the frame holds for
// the page's life, so opening the menu fetches nothing and a navigation keeps the one hold; "More" pages it. A pick
// navigates to the workspace's own address (the page host writes its view in place) or to home.

import { ProjectSwitcher } from "@earendil-works/elanor-react";
import {
	homePath,
	navigate,
	targetPath,
	useAction,
	useMenuPick,
	useMessages,
	useRoots,
} from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import styles from "./workspace-switcher.module.css";

/**
 * The screen the switcher's list belongs to: the page, not a history entry (`useScreenId`'s default), so the frame's
 * hold of the person's roots serves it for the page's life and a navigation opens no new list.
 */
export const PAGE_SCREEN = "p4.page";

/** The switcher: `current` on its trigger, Home and the roots in its menu. */
export function WorkspaceSwitcherPart({ current }: { readonly current: string }) {
	const { t } = useMessages(messages);
	const roots = useRoots({ screen: PAGE_SCREEN });
	const action = useAction();
	const menu = useMenuPick();
	return (
		<ProjectSwitcher.Root {...menu.root}>
			<ProjectSwitcher.Trigger className={styles.trigger} data-switcher="">
				<span className={styles.label}>{current}</span>
			</ProjectSwitcher.Trigger>
			<ProjectSwitcher.Portal>
				<ProjectSwitcher.Positioner align="start" sideOffset={4}>
					<ProjectSwitcher.Popup data-switcher-popup="">
						<ProjectSwitcher.Item data-switcher-home="" onClick={() => menu.pick(() => navigate(homePath([])))}>
							{t("home")}
						</ProjectSwitcher.Item>
						{roots.kind === "ready" && roots.rows.length > 0 ? (
							<>
								<ProjectSwitcher.Separator />
								<ProjectSwitcher.Group>
									<ProjectSwitcher.GroupLabel>{t("workspaces")}</ProjectSwitcher.GroupLabel>
									{roots.rows.map((row) => (
										<ProjectSwitcher.Item
											data-switcher-root={row.workspace}
											key={row.workspace}
											onClick={() =>
												menu.pick(() =>
													navigate(targetPath({ kind: "workspace", workspace: row.workspace })),
												)
											}
										>
											{row.name}
										</ProjectSwitcher.Item>
									))}
									{roots.moreAfter ? (
										<ProjectSwitcher.Item
											closeOnClick={false}
											data-switcher-more=""
											onClick={() => action.run((ctx) => roots.more(ctx))}
										>
											{t("more")}
										</ProjectSwitcher.Item>
									) : null}
								</ProjectSwitcher.Group>
							</>
						) : null}
					</ProjectSwitcher.Popup>
				</ProjectSwitcher.Positioner>
			</ProjectSwitcher.Portal>
		</ProjectSwitcher.Root>
	);
}
