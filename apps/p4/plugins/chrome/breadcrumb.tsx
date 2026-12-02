// The breadcrumb (target §21 "The chrome"): the View menu's owner and the workspaces above it, from `Locate`'s path:
// the unbroken chain of workspaces the reader is present in, so it never names one they aren't (the hidden-names
// rule) and a guest of one session sees only that session. A thing, person or group owner ends it with its own name
// (none for a denied one). Each workspace crumb navigates to that workspace's own address, which the page host
// resolves to its view in place. Elanor has no breadcrumb: tertiary buttons with a chevron between them. Each crumb
// truncates its own name with an ellipsis when the row is short of room (its text whole, its accessible name), so
// every crumb stays visible and clickable.

import { Button } from "@earendil-works/elanor-react";
import type { ChildRow } from "@earendil-works/p4/v1";
import { ChevronRightIcon, navigate, type Target, targetPath, useLocate, useMessages } from "@earendil-works/p4/v1/web";
import { Fragment } from "react";
import styles from "./breadcrumb.module.css";
import { messages } from "./messages.ts";

/**
 * What the breadcrumb shows: the workspaces from the reader's highest present one down to the owner's, and its name.
 */
export type Crumbs = {
	readonly path: readonly ChildRow[];
	/** A thing's, person's or group's name ending the path; none for a workspace owner. */
	readonly end: string | undefined;
};

/** The crumbs of `owner` (none at home, `/me` and while it loads or is denied). */
export function useCrumbs(owner: Target | undefined): Crumbs | undefined {
	const located = useLocate(owner === undefined ? undefined : locateOf(owner));
	if (located.kind !== "ready") return undefined;
	switch (located.placement) {
		case "workspace":
			return { path: located.path, end: undefined };
		case "people":
			return { path: located.path, end: located.row.label };
		default:
			return { path: located.path, end: located.row.name };
	}
}

/** What `Locate` is asked for `target`. */
function locateOf(target: Target): {
	readonly workspace: string;
	readonly thing?: string;
	readonly person?: string;
	readonly group?: string;
} {
	switch (target.kind) {
		case "workspace":
			return { workspace: target.workspace };
		case "thing":
			return { workspace: target.workspace, thing: target.thing };
		case "person":
			return { workspace: target.workspace, person: target.person };
		case "group":
			return { workspace: target.workspace, group: target.group };
	}
}

/** The desktop's breadcrumb: each workspace a button to its own address, the last part not a link. */
export function Breadcrumb({ crumbs }: { readonly crumbs: Crumbs }) {
	const { t } = useMessages(messages);
	const last = crumbs.end === undefined ? crumbs.path.length - 1 : crumbs.path.length;
	return (
		<nav aria-label={t("breadcrumb")} className={styles.crumbs} data-crumbs="">
			{crumbs.path.map((row, index) => (
				<Fragment key={row.workspace}>
					{index > 0 ? <ChevronRightIcon aria-hidden="true" className={styles.chevron} /> : null}
					<Button
						aria-current={index === last ? "page" : undefined}
						className={styles.crumb}
						data-crumb={row.workspace}
						density="compact"
						hierarchy="tertiary"
						onClick={() => navigate(targetPath({ kind: "workspace", workspace: row.workspace }))}
					>
						<span className={styles.label}>{row.name}</span>
					</Button>
				</Fragment>
			))}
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
