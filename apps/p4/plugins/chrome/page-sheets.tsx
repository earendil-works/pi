// The phone's sheets (target §21 "The chrome", phone), every row in the one row look (`ChoiceRow`): the account sheet
// (the account button: the Plugins chip and the connection when there is something to say, the person's own page, an
// owner's Admin, Sign out), the apps sheet (the corner button's on a whole-page view, its one way in: the switcher's
// Home and apps, then the account's rows) and the View sheet ("This tab", what the top view put into `TopBarSlot`). No
// entry is in two sheets the same bar opens. Each opens through `useSheet`, so Back closes it first; a pick navigates,
// the new page taking the sheet's entry.

import { SideNavigation, Text } from "@earendil-works/elanor-react";
import {
	AccountTreeIcon,
	type Action,
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	homePath,
	LogoutIcon,
	type PageShown,
	PersonIcon,
	PiMark,
	type Sheet,
	SheetFrame,
	useAction,
	useMe,
	useMessages,
	useMessageText,
} from "@earendil-works/p4/v1/web";
import { useAdminPath } from "./account-menu.tsx";
import type { ChipState } from "./chip-state.ts";
import { ConnectionStatus } from "./connection.tsx";
import { ErrorLine } from "./error-line.tsx";
import { messages } from "./messages.ts";
import styles from "./page-sheets.module.css";
import { PluginsChip } from "./plugins-chip.tsx";
import { signingOut } from "./sign-out.ts";
import { useSwitcher } from "./switcher.ts";

/**
 * The apps sheet (the corner button's, on a phone): the app switcher's Home and apps, the drawing one ✓, then the
 * account's rows.
 */
export function AppsSheet({ sheet, page }: { readonly sheet: Sheet; readonly page: PageShown }) {
	const { t } = useMessages(messages);
	const switcher = useSwitcher(page);
	const text = useMessageText();
	const action = useAction();
	const drawing = page.kind === "app" && !switcher.atHome ? page.app.app : undefined;
	return (
		<SheetFrame onClose={() => sheet.close()} title={t("menu")}>
			<div className={styles.groups} data-apps-sheet="">
				<section className={styles.group}>
					<Text className={styles.label}>{t("apps")}</Text>
					<ChoiceList>
						<ChoiceRow
							current={switcher.atHome}
							data={{ "data-switcher-home": "" }}
							end={switcher.atHome ? <CheckIcon /> : undefined}
							href={homePath([])}
							Icon={HomeMark}
							name={t("home")}
						/>
						{switcher.entries.map((entry) => (
							<ChoiceRow
								current={entry.app.app === drawing}
								data={{ "data-switcher-app": entry.app.app }}
								end={entry.app.app === drawing ? <CheckIcon /> : undefined}
								href={entry.path}
								Icon={entry.app.Icon}
								key={entry.app.app}
								name={text(entry.app.title)}
							/>
						))}
					</ChoiceList>
				</section>
				<AccountRows action={action} />
				<ErrorLine text={action.error} />
			</div>
		</SheetFrame>
	);
}

/** Home's icon in a row: the Pi mark at an icon's size. */
function HomeMark() {
	return <PiMark size={20} />;
}

/**
 * The account sheet (the phone's account button, an app's own bar's 👤): who is signed in as its title; the Plugins
 * chip and the connection when there is something to say; their own page, Admin for an owner and Sign out; a failure
 * under them (the page stays signed in, Sign out offered again).
 */
export function AccountSheet({ sheet, chip }: { readonly sheet: Sheet; readonly chip: ChipState }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const action = useAction();
	return (
		<SheetFrame onClose={() => sheet.close()} title={me?.kind === "person" ? me.name : t("account")}>
			<div className={styles.groups} data-account-sheet="">
				<div className={styles.status}>
					{chip.kind === "none" ? null : <PluginsChip compact={false} state={chip} />}
					<ConnectionStatus narrow />
				</div>
				<AccountRows action={action} />
				<ErrorLine text={action.error} />
			</div>
		</SheetFrame>
	);
}

/** The account's rows: the person's own page, Admin for an owner, and Sign out (only what is about the person). */
function AccountRows({ action }: { readonly action: Action }) {
	const { t } = useMessages(messages);
	const admin = useAdminPath();
	return (
		<section className={styles.group}>
			<ChoiceList>
				<ChoiceRow data={{ "data-account-me": "" }} href="/me" Icon={PersonIcon} name={t("me")} />
				{admin === undefined ? null : (
					<ChoiceRow data={{ "data-account-admin": "" }} href={admin} Icon={AccountTreeIcon} name={t("admin")} />
				)}
				<ChoiceRow
					data={{ "data-account-sign-out": "" }}
					Icon={LogoutIcon}
					name={t("signOut")}
					onChoose={() => {
						if (!action.pending) action.run(signingOut);
					}}
				/>
			</ChoiceList>
		</section>
	);
}

/** The View sheet: "This tab", an element `TopBarSlot`s portal into while the sheet is open, given to `onSlot`. */
export function ViewSheet(props: { readonly sheet: Sheet; readonly onSlot: (element: HTMLElement | null) => void }) {
	const { t } = useMessages(messages);
	return (
		<SheetFrame onClose={() => props.sheet.close()} title={t("view")}>
			<SideNavigation.Root className={styles.list} data-view-sheet="">
				<SideNavigation.Group>
					<SideNavigation.GroupLabel>{t("thisTab")}</SideNavigation.GroupLabel>
					<div ref={props.onSlot} />
				</SideNavigation.Group>
			</SideNavigation.Root>
		</SheetFrame>
	);
}
