// The corner button (decision 64): a view that takes the whole page (`area: "page"`) keeps one button no view can
// hide, with the breadcrumb's way up, the View menu's choices and the account's entries: a menu on a wide viewport
// (`DesktopCorner`), the places sheet on a phone (`PhoneCorner`). The frame mounts one of the two by the viewport, so
// the sheet's history entry goes with the phone's button when the viewport widens (no sheet stays open unseen). A
// failed Sign out shows under Sign out, in the menu on a wide viewport (it stays open), in the sheet on a phone.

import { IconButton, Menu } from "@earendil-works/elanor-react";
import {
	MenuIcon,
	navigate,
	type PageShown,
	useAction,
	useMessages,
	usePopup,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { AccountItems } from "./account-menu.tsx";
import { type Crumbs, crumbPath, ownerName } from "./breadcrumb.tsx";
import styles from "./corner-button.module.css";
import { messages } from "./messages.ts";
import { PlacesSheet } from "./page-sheets.tsx";
import { ChoiceItems, type ViewMenuChoices } from "./view-menu.tsx";

/**
 * What the corner button offers: the page (its places sheet's switcher), the way up (none while unknown) and the View
 * menu (none with fewer than two).
 */
export type CornerProps = {
	readonly page: PageShown;
	readonly crumbs: Crumbs | undefined;
	readonly menu: ViewMenuChoices | undefined;
};

/** The corner button on a phone: it opens the places sheet with the View menu's choices and the account's entries. */
export function PhoneCorner({ page, crumbs, menu }: CornerProps) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	return (
		<>
			<div className={styles.corner}>
				<IconButton
					aria-label={t("menu")}
					className={styles.touch}
					data-corner-button="phone"
					hierarchy="secondary"
					onClick={() => sheet.open("places")}
				>
					<MenuIcon />
				</IconButton>
			</div>
			{sheet.isOpen("places") ? (
				<PlacesSheet
					account
					crumbs={crumbs}
					menu={menu}
					page={page}
					sheet={sheet}
					title={(crumbs === undefined ? undefined : ownerName(crumbs)) ?? t("menu")}
				/>
			) : null}
		</>
	);
}

/** The corner button on a wide viewport: a menu of the crumbs, the View menu's choices and the account's entries. */
export function DesktopCorner({ page, crumbs, menu }: CornerProps) {
	const { t } = useMessages(messages);
	const action = useAction();
	const popup = usePopup();
	return (
		<div className={styles.corner}>
			<Menu.Root {...popup}>
				<Menu.Trigger
					data-corner-button="desktop"
					render={<IconButton aria-label={t("menu")} hierarchy="secondary" />}
				>
					<MenuIcon />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup data-corner-popup="">
							{crumbs === undefined ? null : (
								<Menu.Group>
									<Menu.GroupLabel>{t("breadcrumb")}</Menu.GroupLabel>
									{crumbs.path.map((row, index) => {
										const path = crumbPath(crumbs, index);
										// An inert crumb is named, never opened: a disabled item.
										return (
											<Menu.Item
												data-crumb={path === undefined ? undefined : row.workspace}
												data-crumb-inert={path === undefined ? row.workspace : undefined}
												disabled={path === undefined}
												key={row.workspace}
												onClick={path === undefined ? undefined : () => navigate(path)}
											>
												{row.name}
											</Menu.Item>
										);
									})}
								</Menu.Group>
							)}
							{menu === undefined ? null : (
								<>
									<Menu.Separator />
									<Menu.Group>
										<Menu.GroupLabel>{t("view")}</Menu.GroupLabel>
										<ChoiceItems menu={menu} />
									</Menu.Group>
								</>
							)}
							<Menu.Separator />
							<AccountItems action={action} page={page} />
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
		</div>
	);
}
