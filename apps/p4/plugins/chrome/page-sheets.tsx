// The phone's sheets (target §21 "The chrome", phone): the places sheet (where the page is, and the switcher: Home and
// the person's topmost workspaces; from the corner button also the View menu's choices and the account's entries) and
// the View sheet ("This tab", what the top view put into `TopBarSlot`; "This workspace", the View menu's choices, at
// home "Home" with the home views and an owner's "Use as home for everyone") and the account sheet (the phone's account
// button: the person's own page and Sign out). Each opens through `useSheet`, so Back closes it first; a pick
// navigates, the new page taking the sheet's entry. Lists are Elanor's side navigation, each entry a link to its
// address.

import { Button, Separator, SideNavigation } from "@earendil-works/elanor-react";
import {
	type Action,
	homePath,
	LogoutIcon,
	navigate,
	type Sheet,
	SheetFrame,
	targetPath,
	useAction,
	useMe,
	useMessages,
	useRoots,
} from "@earendil-works/p4/v1/web";
import type { MouseEvent, ReactNode } from "react";
import type { Crumbs } from "./breadcrumb.tsx";
import { ErrorLine } from "./error-line.tsx";
import { messages } from "./messages.ts";
import styles from "./page-sheets.module.css";
import { signingOut } from "./sign-out.ts";
import { choiceKey, choicePath, choose, useChoiceTitle, type ViewMenuChoices } from "./view-menu.tsx";
import { PAGE_SCREEN } from "./workspace-switcher.tsx";

/**
 * The places sheet: where the page is, then Home and the person's topmost workspaces; with `menu`, the View menu's
 * choices, and with `account`, the person's own page and Sign out (the corner button's, on a phone).
 */
export function PlacesSheet(props: {
	readonly sheet: Sheet;
	readonly title: string;
	readonly crumbs: Crumbs | undefined;
	readonly menu?: ViewMenuChoices | undefined;
	readonly account?: boolean;
}) {
	const { t } = useMessages(messages);
	const { sheet, crumbs, menu } = props;
	const roots = useRoots({ screen: PAGE_SCREEN });
	const action = useAction();
	return (
		<SheetFrame onClose={() => sheet.close()} title={props.title}>
			<SideNavigation.Root className={styles.list} data-places-sheet="">
				{crumbs === undefined ? null : (
					<SideNavigation.Group>
						<SideNavigation.GroupLabel>{t("breadcrumb")}</SideNavigation.GroupLabel>
						<SideNavigation.List>
							{crumbs.path.map((row) => (
								<Entry
									data={{ "data-crumb": row.workspace }}
									key={row.workspace}
									path={targetPath({ kind: "workspace", workspace: row.workspace })}
								>
									{row.name}
								</Entry>
							))}
						</SideNavigation.List>
						<Separator />
					</SideNavigation.Group>
				)}
				<SideNavigation.Group>
					<SideNavigation.GroupLabel>{t("workspaces")}</SideNavigation.GroupLabel>
					<SideNavigation.List>
						<Entry data={{ "data-switcher-home": "" }} path={homePath([])}>
							{t("home")}
						</Entry>
						{roots.kind === "ready"
							? roots.rows.map((row) => (
									<Entry
										data={{ "data-switcher-root": row.workspace }}
										key={row.workspace}
										path={targetPath({ kind: "workspace", workspace: row.workspace })}
									>
										{row.name}
									</Entry>
								))
							: null}
					</SideNavigation.List>
					{roots.kind === "ready" && roots.moreAfter ? (
						<Button
							data-switcher-more=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => action.run((ctx) => roots.more(ctx))}
						>
							{t("more")}
						</Button>
					) : null}
				</SideNavigation.Group>
				{menu === undefined ? null : (
					<>
						<Separator />
						<Choices menu={menu} />
					</>
				)}
				{props.account === true ? (
					<>
						<Separator />
						<AccountGroup action={action} />
					</>
				) : null}
				<ErrorLine text={action.error} />
			</SideNavigation.Root>
		</SheetFrame>
	);
}

/**
 * The account sheet (the phone's account button): who is signed in, their own page and Sign out, its failure under it
 * (the page stays signed in, Sign out offered again).
 */
export function AccountSheet({ sheet }: { readonly sheet: Sheet }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const action = useAction();
	return (
		<SheetFrame onClose={() => sheet.close()} title={me?.kind === "person" ? me.name : t("account")}>
			<SideNavigation.Root className={styles.list} data-account-sheet="">
				<AccountGroup action={action} />
				<ErrorLine text={action.error} />
			</SideNavigation.Root>
		</SheetFrame>
	);
}

/** The account's entries in a sheet: the person's own page, and Sign out through `action`. */
function AccountGroup({ action }: { readonly action: Action }) {
	const { t } = useMessages(messages);
	return (
		<SideNavigation.Group>
			<SideNavigation.GroupLabel>{t("account")}</SideNavigation.GroupLabel>
			<SideNavigation.List>
				<Entry data={{ "data-account-me": "" }} path="/me">
					{t("me")}
				</Entry>
			</SideNavigation.List>
			<Button
				className={styles.action}
				data-account-sign-out=""
				disabled={action.pending}
				hierarchy="tertiary"
				iconStart={<LogoutIcon />}
				onClick={() => action.run(signingOut)}
			>
				{t("signOut")}
			</Button>
		</SideNavigation.Group>
	);
}

/**
 * The View sheet: "This tab" (an element `TopBarSlot`s portal into while the sheet is open, given to `onSlot`) when a
 * slot is mounted, and "This workspace" when the page has a View menu.
 */
export function ViewSheet(props: {
	readonly sheet: Sheet;
	readonly slot: boolean;
	readonly onSlot: (element: HTMLElement | null) => void;
	readonly menu: ViewMenuChoices | undefined;
}) {
	const { t } = useMessages(messages);
	const { sheet, menu } = props;
	return (
		<SheetFrame onClose={() => sheet.close()} title={t("view")}>
			<div className={styles.sections} data-view-sheet="">
				{props.slot ? (
					<SideNavigation.Root className={styles.list} data-view-sheet-tab="">
						<SideNavigation.Group>
							<SideNavigation.GroupLabel>{t("thisTab")}</SideNavigation.GroupLabel>
							<div ref={props.onSlot} />
						</SideNavigation.Group>
					</SideNavigation.Root>
				) : null}
				{menu === undefined ? null : (
					<SideNavigation.Root className={styles.list} data-view-sheet-workspace="">
						<Choices menu={menu} />
					</SideNavigation.Root>
				)}
			</div>
		</SheetFrame>
	);
}

/**
 * "This workspace" ("Home" at home): the View menu's choices as links, the shown one active; a pick navigates, leaving
 * the sheet. At home an owner's "Use as home for everyone" follows.
 */
function Choices({ menu }: { readonly menu: ViewMenuChoices }) {
	const { t } = useMessages(messages);
	const title = useChoiceTitle();
	return (
		<SideNavigation.Group>
			<SideNavigation.GroupLabel>
				{menu.owner.kind === "home" ? t("home") : t("thisWorkspace")}
			</SideNavigation.GroupLabel>
			<SideNavigation.List>
				{menu.choices.map((choice) => (
					<SideNavigation.Item key={choiceKey(choice)}>
						<SideNavigation.Link
							active={choice === menu.shown}
							data-view-choice={choiceKey(choice)}
							href={choicePath(menu.owner, choice)}
							onClick={(event) => {
								event.preventDefault();
								choose(menu.owner, choice);
							}}
						>
							{title(choice)}
						</SideNavigation.Link>
					</SideNavigation.Item>
				))}
			</SideNavigation.List>
			{menu.setHome === undefined ? null : <SetHomeButton setHome={menu.setHome} />}
		</SideNavigation.Group>
	);
}

/** "Use as home for everyone" in a sheet: the sheet stays open, its failure under it; once it succeeded it goes. */
function SetHomeButton({ setHome }: { readonly setHome: NonNullable<ViewMenuChoices["setHome"]> }) {
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<>
			<Button
				className={styles.action}
				data-view-set-home=""
				disabled={action.pending}
				hierarchy="tertiary"
				onClick={() => action.run(setHome)}
			>
				{t("useAsHome")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

/** One entry of a sheet's list: a link to `path`, which a pick follows (`navigate`: the sheet left first). */
function Entry(props: {
	readonly path: string;
	readonly data: Readonly<Record<string, string>>;
	readonly children: ReactNode;
}) {
	return (
		<SideNavigation.Item>
			<SideNavigation.Link
				{...props.data}
				href={props.path}
				onClick={(event: MouseEvent) => {
					event.preventDefault();
					navigate(props.path);
				}}
			>
				{props.children}
			</SideNavigation.Link>
		</SideNavigation.Item>
	);
}
