// The account menu (target §21 "The chrome"): who is signed in, their own page (`/me`) and Sign out. Signing out ends
// the page's sign-in on the server and loads the page signed out (`signingOut`); a failure (the server down or
// refusing) shows in the menu under Sign out, the page stays signed in and Sign out stays offered. On a phone its
// trigger is an icon; on a wide viewport the person's name, at most a sidebar's width and truncating when the bar is
// short of room. `AccountItems` are its entries, which the corner button's menu shows too.

import { Button, IconButton, Menu } from "@earendil-works/elanor-react";
import {
	type Action,
	KeyboardArrowDownIcon,
	LogoutIcon,
	type MenuPick,
	navigate,
	PersonIcon,
	useAction,
	useMe,
	useMenuPick,
	useMessages,
} from "@earendil-works/p4/v1/web";
import styles from "./account-menu.module.css";
import { ErrorLine } from "./error-line.tsx";
import { messages } from "./messages.ts";
import { signingOut } from "./sign-out.ts";

/** The account menu: a name on a wide viewport, an icon on a phone. */
export function AccountMenu({ narrow }: { readonly narrow: boolean }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const action = useAction();
	const menu = useMenuPick();
	if (me?.kind !== "person") return null;
	return (
		<Menu.Root {...menu.root}>
			<Menu.Trigger
				data-account-menu=""
				render={
					narrow ? (
						<IconButton aria-label={t("account")} />
					) : (
						<Button
							className={styles.trigger}
							density="compact"
							hierarchy="tertiary"
							iconEnd={<KeyboardArrowDownIcon />}
						/>
					)
				}
			>
				{narrow ? <PersonIcon /> : <span className={styles.name}>{me.name}</span>}
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup data-account-popup="">
						<Menu.Group>
							<Menu.GroupLabel>{t("signedInAs", me.name)}</Menu.GroupLabel>
						</Menu.Group>
						<AccountItems action={action} pick={menu.pick} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/**
 * The account's entries in a menu: the person's own page, and Sign out through `action`. Sign out leaves the menu open
 * (a success loads the page anew), so its failure shows under it, whole, with Sign out beside it to try again;
 * reopened, the menu still shows it.
 */
export function AccountItems({ action, pick }: { readonly action: Action; readonly pick: MenuPick["pick"] }) {
	const { t } = useMessages(messages);
	return (
		<>
			<Menu.Item data-account-me="" icon={<PersonIcon />} onClick={() => pick(() => navigate("/me"))}>
				{t("me")}
			</Menu.Item>
			<Menu.Item
				closeOnClick={false}
				data-account-sign-out=""
				disabled={action.pending}
				icon={<LogoutIcon />}
				onClick={() => action.run(signingOut)}
			>
				{t("signOut")}
			</Menu.Item>
			<ErrorLine text={action.error} />
		</>
	);
}
