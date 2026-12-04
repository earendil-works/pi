// Reopen (⌘K): finds a closed session, a workspace or an open tab by name and shows it, a closed one back as a tab at
// the top of the rail. A sheet (`SheetFrame`: a modal on a desktop, a drawer on a phone), so Back closes it; a pick
// navigates while it is open, which takes the sheet's history entry.

import { Input } from "@earendil-works/elanor-react";
import { ChatBubbleIcon, FolderIcon, SheetFrame, useMessages } from "@earendil-works/p4/v1/web";
import { type KeyboardEvent, useMemo, useState } from "react";
import { messages } from "./messages.ts";
import { type Tab, tabKey } from "./tab-state.ts";
import styles from "./tabs.module.css";
import { useTabsApp } from "./tabs-app.tsx";
import { placeOf, sessionsOf } from "./tree.tsx";

/** One hit: the tab it shows, its words, where it is and its group. */
type Hit = { readonly tab: Tab; readonly title: string; readonly where: string; readonly group: Group };

/** The groups, in the order they show. */
type Group = "closedSessions" | "workspaces" | "openTabs";

const GROUPS: readonly Group[] = ["closedSessions", "workspaces", "openTabs"];

/** The Reopen sheet; `onClose` closes it. */
export function Reopen({ onClose }: { readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const app = useTabsApp();
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const all = useMemo(() => {
		const { tree, tabs } = app;
		const open = new Set(tabs.open.map(tabKey));
		const closed = new Set(tabs.closed);
		const hits: Hit[] = [];
		for (const { row, node } of sessionsOf(tree)) {
			const tab: Tab = { kind: "session", id: row.id };
			const group = closed.has(row.id) ? "closedSessions" : open.has(tabKey(tab)) ? "openTabs" : undefined;
			if (group !== undefined) hits.push({ tab, title: row.name, where: placeOf(tree, node.id), group });
		}
		for (const node of tree.nodes.values()) {
			if (node.id === tree.pi || node.inert) continue;
			const tab: Tab = { kind: "workspace", id: node.id };
			const group = open.has(tabKey(tab)) ? "openTabs" : "workspaces";
			hits.push({ tab, title: node.name, where: placeOf(tree, node.id), group });
		}
		return hits.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
	}, [app]);
	const wanted = query.trim().toLowerCase();
	const hits = all.filter((hit) => wanted === "" || `${hit.title} ${hit.where}`.toLowerCase().includes(wanted));
	const pick = (hit: Hit | undefined) => {
		if (hit === undefined) return;
		app.tabs.reopen(hit.tab);
		app.show(hit.tab);
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === "ArrowDown") {
			event.preventDefault();
			setActive((at) => Math.min(hits.length - 1, at + 1));
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			setActive((at) => Math.max(0, at - 1));
		} else if (event.key === "Enter") {
			event.preventDefault();
			pick(hits[active]);
		}
	};
	return (
		<SheetFrame onClose={onClose} title={t("reopen")}>
			<div className={styles.reopen} data-roam-tabs-reopen-sheet="">
				<Input
					aria-label={t("find")}
					autoFocus
					onChange={(event) => {
						setQuery(event.currentTarget.value);
						setActive(0);
					}}
					onKeyDown={onKeyDown}
					placeholder={t("find")}
					value={query}
				/>
				<ul className={styles.reopenList}>
					{hits.map((hit, index) => (
						<li key={tabKey(hit.tab)}>
							{index === 0 || hits[index - 1]?.group !== hit.group ? (
								<div className={styles.reopenGroup}>{t(hit.group)}</div>
							) : null}
							<button
								data-active={index === active ? "" : undefined}
								data-roam-tabs-hit={hit.tab.id}
								onClick={() => pick(hit)}
								onMouseEnter={() => setActive(index)}
								type="button"
							>
								{hit.tab.kind === "session" ? <ChatBubbleIcon /> : <FolderIcon />}
								<span className={styles.reopenTitle}>{hit.title === "" ? t("newName") : hit.title}</span>
								<span className={styles.reopenWhere}>{hit.where}</span>
							</button>
						</li>
					))}
					{hits.length === 0 ? <li className={styles.empty}>{t("nothingFound")}</li> : null}
				</ul>
			</div>
		</SheetFrame>
	);
}
