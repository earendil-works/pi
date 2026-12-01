// The corner button (decision 64): a view that takes the whole page (`area: "page"`) keeps one button no view can
// hide, with the breadcrumb's way up, the View menu's choices and the account's entries: a menu on a wide viewport, the
// places sheet on a phone.

import { IconButton, Menu } from "@earendil-works/elanor-react";
import {
	CheckIcon,
	LogoutIcon,
	MenuIcon,
	navigate,
	PersonIcon,
	signOut,
	targetPath,
	useAction,
	useMessages,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { type Crumbs, ownerName } from "./breadcrumb.tsx";
import styles from "./corner-button.module.css";
import { messages } from "./messages.ts";
import { PlacesSheet } from "./page-sheets.tsx";
import { choiceKey, choose, useChoiceTitle, type ViewMenuChoices } from "./view-menu.tsx";

/** The corner button over a whole-page view. */
export function CornerButton(props: {
	readonly crumbs: Crumbs | undefined;
	readonly menu: ViewMenuChoices | undefined;
	readonly narrow: boolean;
}) {
	const { t } = useMessages(messages);
	const title = useChoiceTitle();
	const sheet = useSheet();
	const action = useAction();
	const { crumbs, menu } = props;
	if (props.narrow) {
		return (
			<>
				<IconButton
					aria-label={t("menu")}
					className={styles.corner}
					data-corner-button=""
					onClick={() => sheet.open("places")}
				>
					<MenuIcon />
				</IconButton>
				{sheet.isOpen("places") ? (
					<PlacesSheet
						account
						crumbs={crumbs}
						menu={menu}
						sheet={sheet}
						title={(crumbs === undefined ? undefined : ownerName(crumbs)) ?? t("menu")}
					/>
				) : null}
			</>
		);
	}
	return (
		<Menu.Root>
			<Menu.Trigger className={styles.corner} data-corner-button="" render={<IconButton aria-label={t("menu")} />}>
				<MenuIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup data-corner-popup="">
						{crumbs === undefined ? null : (
							<Menu.Group>
								<Menu.GroupLabel>{t("breadcrumb")}</Menu.GroupLabel>
								{crumbs.path.map((row) => (
									<Menu.Item
										data-crumb={row.workspace}
										key={row.workspace}
										onClick={() => navigate(targetPath({ kind: "workspace", workspace: row.workspace }))}
									>
										{row.name}
									</Menu.Item>
								))}
							</Menu.Group>
						)}
						{menu === undefined ? null : (
							<>
								<Menu.Separator />
								<Menu.Group>
									<Menu.GroupLabel>{t("view")}</Menu.GroupLabel>
									{menu.choices.map((choice) => (
										<Menu.Item
											data-view-choice={choiceKey(choice)}
											icon={choice === menu.shown ? <CheckIcon /> : undefined}
											key={choiceKey(choice)}
											onClick={() => choose(menu.owner, choice)}
										>
											{title(choice)}
										</Menu.Item>
									))}
								</Menu.Group>
							</>
						)}
						<Menu.Separator />
						<Menu.Item data-account-me="" icon={<PersonIcon />} onClick={() => navigate("/me")}>
							{t("me")}
						</Menu.Item>
						<Menu.Item
							data-account-sign-out=""
							disabled={action.pending}
							icon={<LogoutIcon />}
							onClick={() => action.run((ctx) => signOut(ctx))}
						>
							{t("signOut")}
						</Menu.Item>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
