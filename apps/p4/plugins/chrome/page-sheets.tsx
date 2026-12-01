// The phone's sheets (target §21 "The chrome", phone): the places sheet (where the page is, and the switcher: Home and
// the person's topmost workspaces; from the corner button also the View menu's choices and the account's entries) and
// the View sheet ("This tab", what the top view put into `TopBarSlot`; "This workspace", the View menu's choices). Each opens through `useSheet`, so Back closes it first; a pick pops the sheet's
// entry, then navigates (`finish`). Lists are Elanor's side navigation, each entry a link to its address.

import { Button, SideNavigation } from "@earendil-works/elanor-react";
import {
	homePath,
	navigate,
	type Sheet,
	SheetFrame,
	signOut,
	targetPath,
	useAction,
	useMessages,
	useRoots,
} from "@earendil-works/p4/v1/web";
import type { MouseEvent, ReactNode } from "react";
import type { Crumbs } from "./breadcrumb.tsx";
import { messages } from "./messages.ts";
import styles from "./page-sheets.module.css";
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
	const go = (path: string) => () => sheet.finish(() => navigate(path));
	return (
		<SheetFrame onClose={() => sheet.close()} title={props.title}>
			<SideNavigation.Root data-places-sheet="">
				{crumbs === undefined ? null : (
					<SideNavigation.Group>
						<SideNavigation.GroupLabel>{t("breadcrumb")}</SideNavigation.GroupLabel>
						<SideNavigation.List>
							{crumbs.path.map((row) => (
								<Entry
									data={{ "data-crumb": row.workspace }}
									key={row.workspace}
									path={targetPath({ kind: "workspace", workspace: row.workspace })}
									onPick={go}
								>
									{row.name}
								</Entry>
							))}
						</SideNavigation.List>
					</SideNavigation.Group>
				)}
				<SideNavigation.Group>
					<SideNavigation.GroupLabel>{t("workspaces")}</SideNavigation.GroupLabel>
					<SideNavigation.List>
						<Entry data={{ "data-switcher-home": "" }} path={homePath([])} onPick={go}>
							{t("home")}
						</Entry>
						{roots.kind === "ready"
							? roots.rows.map((row) => (
									<Entry
										data={{ "data-switcher-root": row.workspace }}
										key={row.workspace}
										path={targetPath({ kind: "workspace", workspace: row.workspace })}
										onPick={go}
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
				{menu === undefined ? null : <Choices menu={menu} sheet={sheet} />}
				{props.account === true ? (
					<SideNavigation.Group>
						<SideNavigation.GroupLabel>{t("account")}</SideNavigation.GroupLabel>
						<SideNavigation.List>
							<Entry data={{ "data-account-me": "" }} path="/me" onPick={go}>
								{t("me")}
							</Entry>
						</SideNavigation.List>
						<Button
							data-account-sign-out=""
							density="compact"
							disabled={action.pending}
							hierarchy="tertiary"
							onClick={() => action.run((ctx) => signOut(ctx))}
						>
							{t("signOut")}
						</Button>
					</SideNavigation.Group>
				) : null}
				{action.error === undefined ? null : (
					<p className={styles.error} data-sheet-error="" role="alert">
						{action.error}
					</p>
				)}
			</SideNavigation.Root>
		</SheetFrame>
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
					<SideNavigation.Root data-view-sheet-tab="">
						<SideNavigation.Group>
							<SideNavigation.GroupLabel>{t("thisTab")}</SideNavigation.GroupLabel>
							<div ref={props.onSlot} />
						</SideNavigation.Group>
					</SideNavigation.Root>
				) : null}
				{menu === undefined ? null : (
					<SideNavigation.Root data-view-sheet-workspace="">
						<Choices menu={menu} sheet={sheet} />
					</SideNavigation.Root>
				)}
			</div>
		</SheetFrame>
	);
}

/** "This workspace": the View menu's choices as links, the shown one active; a pick pops the sheet, then navigates. */
function Choices({ menu, sheet }: { readonly menu: ViewMenuChoices; readonly sheet: Sheet }) {
	const { t } = useMessages(messages);
	const title = useChoiceTitle();
	return (
		<SideNavigation.Group>
			<SideNavigation.GroupLabel>{t("thisWorkspace")}</SideNavigation.GroupLabel>
			<SideNavigation.List>
				{menu.choices.map((choice) => (
					<SideNavigation.Item key={choiceKey(choice)}>
						<SideNavigation.Link
							active={choice === menu.shown}
							data-view-choice={choiceKey(choice)}
							href={choicePath(menu.owner, choice)}
							onClick={(event) => {
								event.preventDefault();
								sheet.finish(() => choose(menu.owner, choice));
							}}
						>
							{title(choice)}
						</SideNavigation.Link>
					</SideNavigation.Item>
				))}
			</SideNavigation.List>
		</SideNavigation.Group>
	);
}

/** One entry of a sheet's list: a link to `path`, which a pick follows through `onPick` (the sheet popped first). */
function Entry(props: {
	readonly path: string;
	readonly onPick: (path: string) => () => void;
	readonly data: Readonly<Record<string, string>>;
	readonly children: ReactNode;
}) {
	const pick = props.onPick(props.path);
	return (
		<SideNavigation.Item>
			<SideNavigation.Link
				{...props.data}
				href={props.path}
				onClick={(event: MouseEvent) => {
					event.preventDefault();
					pick();
				}}
			>
				{props.children}
			</SideNavigation.Link>
		</SideNavigation.Item>
	);
}
