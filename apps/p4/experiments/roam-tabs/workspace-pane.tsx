// A workspace as a tab (the mockup's): where it sits and where its sessions start, a composer that starts one there,
// its sessions (open and closed tabs), and beside them the things here and from above, and who is here.

import {
	ChatBubbleIcon,
	compareNames,
	FolderIcon,
	followLink,
	useLinkHref,
	useMessages,
	usePeople,
	useThings,
} from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { RailButton } from "./frame.tsx";
import { messages } from "./messages.ts";
import { useNearestDefaults } from "./nearest-defaults.ts";
import { NewChat } from "./new-chat.tsx";
import { shortFolder } from "./session-pane.tsx";
import styles from "./tabs.module.css";
import { useTabsApp } from "./tabs-app.tsx";

/** Workspace `workspace`'s tab. */
export function WorkspacePane({ workspace }: { readonly workspace: string }) {
	const { t } = useMessages(messages);
	const app = useTabsApp();
	const href = useLinkHref();
	const node = app.tree.nodes.get(workspace);
	const above = (node?.path ?? []).slice(0, -1).map((id) => app.tree.nodes.get(id)?.name ?? "");
	const defaults = useNearestDefaults(workspace);
	const closed = new Set(app.tabs.closed);
	return (
		<div className={styles.wsPane} data-roam-tabs-workspace={workspace}>
			<header className={styles.paneHead}>
				<RailButton />
				<span className={styles.titleIcon}>
					<FolderIcon />
				</span>
				<div className={styles.headText}>
					<div className={styles.crumb}>{above.join(" › ")}</div>
					<h1 className={styles.title}>{node?.name ?? ""}</h1>
					<div className={styles.meta}>
						<span className={styles.metaKind}>{t("workspace")}</span>
						{defaults?.location == null ? null : (
							<>
								<span className={styles.metaSep}>·</span>
								<code className={styles.metaCwd}>{shortFolder(defaults.location.folder)}</code>
							</>
						)}
						{defaults?.model == null ? null : (
							<>
								<span className={styles.metaSep}>·</span>
								<span>{defaults.model.model}</span>
							</>
						)}
					</div>
				</div>
			</header>
			<div className={styles.wsBody}>
				<div className={styles.wsMain}>
					{node?.inert === false ? <NewChat compact workspace={workspace} /> : null}
					<h2 className={styles.wsSub}>
						{t("sessions")} <span className={styles.count}>{node?.sessions.length ?? 0}</span>
					</h2>
					<ul className={styles.wsList}>
						{(node?.sessions ?? []).map((row) => {
							const address = app.addressOf({ kind: "session", id: row.id });
							return (
								<li key={row.id}>
									<a
										href={address === undefined ? undefined : href(address)}
										onClick={(event) => (address === undefined ? undefined : followLink(event, address))}
									>
										<ChatBubbleIcon />
										<span className={styles.wsListTitle}>{row.name === "" ? t("newName") : row.name}</span>
										<span className={styles.wsListMeta}>{closed.has(row.id) ? t("closed") : t("open")}</span>
									</a>
								</li>
							);
						})}
						{node !== undefined && node.sessions.length === 0 ? (
							<li className={styles.empty}>{t("noSessionsHere")}</li>
						) : null}
					</ul>
				</div>
				<aside className={styles.wsSide}>
					<ThingsHere workspace={workspace} />
					<PeopleHere workspace={workspace} />
				</aside>
			</div>
		</div>
	);
}

/** The things linked in `workspace` and those coming from above, by name. */
function ThingsHere({ workspace }: { readonly workspace: string }) {
	const { t } = useMessages(messages);
	const app = useTabsApp();
	const listed = useThings(workspace);
	const rows = useMemo(
		() => (listed.kind === "ready" ? listed.rows.filter((row) => !row.hidden).sort(compareNames) : []),
		[listed],
	);
	const here = rows.filter((row) => row.from === null);
	const above = rows.filter((row) => row.from !== null);
	return (
		<>
			<h2 className={styles.wsSub}>{t("here")}</h2>
			<ul className={styles.wsThings}>
				{here.map((row) => (
					<li key={row.id}>
						<span className={styles.thingName}>{row.name}</span>
					</li>
				))}
				{here.length === 0 ? <li className={styles.empty}>{t("nothingHere")}</li> : null}
			</ul>
			<h2 className={styles.wsSub}>{t("fromAbove")}</h2>
			<ul className={styles.wsThings}>
				{above.map((row) => (
					<li key={row.id}>
						<span className={styles.thingName}>{row.name}</span>
						<span className={styles.thingDetail}>
							{row.from === null ? "" : (app.tree.nodes.get(row.from)?.name ?? "")}
						</span>
					</li>
				))}
			</ul>
		</>
	);
}

/** Who is present in `workspace`, by name. */
function PeopleHere({ workspace }: { readonly workspace: string }) {
	const { t } = useMessages(messages);
	const listed = usePeople(workspace);
	const rows = useMemo(
		() =>
			listed.kind === "ready"
				? listed.rows.filter((row) => !row.hidden && row.party.kind === "person").sort(compareNames)
				: [],
		[listed],
	);
	return (
		<>
			<h2 className={styles.wsSub}>{t("people")}</h2>
			<ul className={styles.wsThings}>
				{rows.map((row) => (
					<li key={row.id}>
						<span className={styles.thingName}>{row.name}</span>
					</li>
				))}
			</ul>
		</>
	);
}
