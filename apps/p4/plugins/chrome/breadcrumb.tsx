// The breadcrumb (target §21 "The chrome"): the address's path rows from Pi down to its workspace, then a thing's,
// person's or group's name. A row the reader is present in is a button to that workspace's address; an inert one (a
// workspace above the reader's presence, named: workspace names on a reader's own path) is text, never clickable.
// While an app draws, a crumb keeps the app (`?app=`) where the app draws its prefix (`keepsApp`: a global app
// everywhere, an anchored one at or below a workspace of its root kind: inside the app it stays in the app); a crumb
// above it, and every crumb with no app, names no choice, so the page host picks the nearest anchored app or the view
// order. Elanor has no breadcrumb: tertiary buttons with a chevron between them. Each crumb truncates its own name with
// an ellipsis when the row is short of room (its text whole, its accessible name), so every crumb stays visible.

import { Button } from "@earendil-works/elanor-react";
import type { PathRow } from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	keepsApp,
	navigate,
	type PageShown,
	type RegisteredApp,
	targetPath,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { Fragment } from "react";
import styles from "./breadcrumb.module.css";
import { messages } from "./messages.ts";

/**
 * What the breadcrumb shows: the path rows from Pi down to the address's workspace, its own name (`end`: a thing's,
 * person's or group's), and the app drawing the page, which a crumb keeps where the app draws its prefix (`keepsApp`).
 */
export type Crumbs = {
	readonly path: readonly PathRow[];
	readonly end: string | undefined;
	readonly app: RegisteredApp | undefined;
};

/** The crumbs of `page` (none at home, `/me`, while it loads, when denied). */
export function crumbsOf(page: PageShown): Crumbs | undefined {
	switch (page.kind) {
		case "app":
			return page.target === undefined ? undefined : { path: page.path, end: page.end, app: page.app };
		case "target":
			return { path: page.path, end: page.end, app: undefined };
		default:
			return undefined;
	}
}

/** The address crumb `at` opens: its workspace's path, keeping the app where it draws it; none for an inert row. */
export function crumbPath(crumbs: Crumbs, at: number): string | undefined {
	const row = crumbs.path[at]!;
	if (!row.present) return undefined;
	const prefix = crumbs.path.slice(0, at + 1);
	const { app } = crumbs;
	return targetPath(
		prefix.map(({ workspace }) => workspace),
		{ kind: "workspace", workspace: row.workspace },
		app !== undefined && keepsApp(app, prefix) ? { kind: "app", app: app.app } : NONE,
	);
}

const NONE = { kind: "none" } as const;

/** The desktop's breadcrumb: each present workspace a button to its address, inert ones text, the last not a link. */
export function Breadcrumb({ crumbs }: { readonly crumbs: Crumbs }) {
	const { t } = useMessages(messages);
	const last = crumbs.end === undefined ? crumbs.path.length - 1 : crumbs.path.length;
	return (
		<nav aria-label={t("breadcrumb")} className={styles.crumbs} data-crumbs="">
			{crumbs.path.map((row, index) => {
				const path = crumbPath(crumbs, index);
				return (
					<Fragment key={row.workspace}>
						{index > 0 ? <ChevronRightIcon aria-hidden="true" className={styles.chevron} /> : null}
						{path === undefined ? (
							<span
								aria-current={index === last ? "page" : undefined}
								className={styles.inert}
								data-crumb-inert={row.workspace}
							>
								{row.name}
							</span>
						) : (
							<Button
								aria-current={index === last ? "page" : undefined}
								className={styles.crumb}
								data-crumb={row.workspace}
								density="compact"
								hierarchy="tertiary"
								onClick={() => navigate(path)}
							>
								<span className={styles.label}>{row.name}</span>
							</Button>
						)}
					</Fragment>
				);
			})}
			{crumbs.end === undefined ? null : (
				<>
					<ChevronRightIcon aria-hidden="true" className={styles.chevron} />
					<span aria-current="page" className={styles.end} data-crumb-end="">
						{crumbs.end}
					</span>
				</>
			)}
		</nav>
	);
}

/** The owner's own name: the last crumb (on a phone, the bar's title). */
export function ownerName(crumbs: Crumbs): string | undefined {
	return crumbs.end ?? crumbs.path.at(-1)?.name;
}
