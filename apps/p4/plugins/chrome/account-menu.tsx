// The account menu (target §21 "The chrome"): who is signed in, their own page (`/me`), "Pi settings" for a reader
// present at Pi and, at home, an owner's "Use as home for everyone" (`useSwitcher`'s), and Sign out. Signing out ends
// the page's sign-in on the server and loads the page signed out (`signingOut`); a failure (the server down or
// refusing) shows in the menu under Sign out, the page stays signed in and Sign out stays offered. A wide viewport's:
// its trigger the person's name, at most a sidebar's width and truncating when the bar is short of room (a phone has
// the account sheet, `page-sheets.tsx`). `AccountItems` are its entries, which the corner button's menu shows too.

import { Button, Menu } from "@earendil-works/elanor-react";
import {
	type Action,
	AppsIcon,
	KeyboardArrowDownIcon,
	LogoutIcon,
	navigate,
	type PageShown,
	PersonIcon,
	SettingsIcon,
	useAction,
	useMe,
	useMessages,
	usePopup,
} from "@earendil-works/p4/v1/web";
import styles from "./account-menu.module.css";
import { ErrorLine } from "./error-line.tsx";
import { messages } from "./messages.ts";
import { signingOut } from "./sign-out.ts";
import { useSwitcher } from "./switcher.ts";

/** The account menu of a wide viewport's bar: the person's name. */
export function AccountMenu({ page }: { readonly page: PageShown }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const action = useAction();
	const popup = usePopup();
	if (me?.kind !== "person") return null;
	return (
		<Menu.Root {...popup}>
			<Menu.Trigger
				data-account-menu=""
				render={
					<Button
						className={styles.trigger}
						density="compact"
						hierarchy="tertiary"
						iconEnd={<KeyboardArrowDownIcon />}
					/>
				}
			>
				<span className={styles.name}>{me.name}</span>
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup data-account-popup="">
						<Menu.Group>
							<Menu.GroupLabel>{t("signedInAs", me.name)}</Menu.GroupLabel>
						</Menu.Group>
						<AccountItems action={action} page={page} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/**
 * The account's entries in a menu: the person's own page, Pi settings and "Use as home for everyone" where the page
 * offers them, and Sign out, these two calls through `action`. Sign out leaves the menu open (a success loads the page
 * anew), so its failure shows under it, whole, with Sign out beside it to try again; reopened, the menu still shows it.
 */
export function AccountItems({ action, page }: { readonly action: Action; readonly page: PageShown }) {
	const { t } = useMessages(messages);
	const switcher = useSwitcher(page);
	const { piSettings, setHome } = switcher;
	return (
		<>
			<Menu.Item data-account-me="" icon={<PersonIcon />} onClick={() => navigate("/me")}>
				{t("me")}
			</Menu.Item>
			{piSettings === undefined ? null : (
				<Menu.Item data-switcher-pi="" icon={<SettingsIcon />} onClick={() => navigate(piSettings)}>
					{t("piSettings")}
				</Menu.Item>
			)}
			{setHome === undefined ? null : (
				<Menu.Item
					closeOnClick={false}
					data-switcher-set-home=""
					disabled={action.pending}
					icon={<AppsIcon />}
					onClick={() => action.run(setHome)}
				>
					{t("useAsHome")}
				</Menu.Item>
			)}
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
