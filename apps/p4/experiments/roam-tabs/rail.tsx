// The rail: the sessions and workspaces as vertical tabs, flat in the person's order or grouped by the workspace each
// session is in. A tab is a link to its address in the app, dragged to reorder it and closed with ×; New and each
// group's + start a session; Reopen finds closed ones again. A session's tab shows its status mark (the row's facts,
// as every sidebar draws them), whether it is a chat or a piece of work, and, flat, the workspace it is in.

import { IconButton, SegmentedControl } from "@earendil-works/elanor-react";
import { type ChildRow, mayMake, SessionWorkspace, withTicks } from "@earendil-works/p4/v1";
import {
	AddIcon,
	BuildIcon,
	ChatBubbleIcon,
	CloseIcon,
	FolderIcon,
	followLink,
	SearchIcon,
	SessionMark,
	type SessionMarkProps,
	useComponent,
	useHeld,
	useLinkHref,
	useLive,
	useMessages,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, type DragEvent, useMemo, useRef, useState } from "react";
import { TabsSetup } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Tab, tabKey } from "./tab-state.ts";
import styles from "./tabs.module.css";
import { useTabsApp } from "./tabs-app.tsx";
import type { Tree } from "./tree.tsx";

/** Where a dragged tab would land: before or after a tab. */
type Drop = { readonly key: string; readonly after: boolean };

/** What a tab's drag and drop hand its element. */
type DragHandlers = {
	readonly draggable: true;
	readonly onDragStart: (event: DragEvent) => void;
	readonly onDragEnd: () => void;
	readonly onDragOver: (event: DragEvent) => void;
	readonly onDrop: (event: DragEvent) => void;
};

/** The rail (see the file's head). */
export function Rail() {
	const { t } = useMessages(messages);
	const app = useTabsApp();
	const { tree, tabs } = app;
	return (
		<div className={styles.rail} data-roam-tabs-rail="">
			<div className={styles.railHead}>
				<button
					className={styles.railNew}
					data-roam-tabs-new=""
					data-selected={app.showing.kind === "new" && app.showing.workspace === tree.pi ? "" : undefined}
					onClick={() => app.showNew(tree.pi)}
					type="button"
				>
					<AddIcon />
					{t("newChat")}
				</button>
				<button className={styles.railSearch} data-roam-tabs-reopen="" onClick={app.openReopen} type="button">
					<SearchIcon />
					<span>{t("reopen")}</span>
					<kbd>⌘K</kbd>
				</button>
			</div>
			<SegmentedControl.Root
				aria-label={t("arrange")}
				density="compact"
				onValueChange={(value) => {
					const [picked] = value;
					if (picked !== undefined) tabs.setGrouped(picked === "grouped");
				}}
				value={[tabs.grouped ? "grouped" : "flat"]}
			>
				<SegmentedControl.Item value="flat">{t("flat")}</SegmentedControl.Item>
				<SegmentedControl.Item value="grouped">{t("grouped")}</SegmentedControl.Item>
			</SegmentedControl.Root>
			<div className={styles.railTabs}>{tabs.grouped ? <Groups /> : <TabList list={tabs.open} />}</div>
		</div>
	);
}

/** The open tabs `list`, in order, each draggable onto the others. */
function TabList({ list }: { readonly list: readonly Tab[] }) {
	const app = useTabsApp();
	const Mark = useComponent(SessionMark);
	const href = useLinkHref();
	const dragged = useRef<Tab | undefined>(undefined);
	const [drop, setDrop] = useState<Drop | undefined>(undefined);
	const rows = useMemo(() => rowsOf(app.tree), [app.tree]);
	const dragOf = (tab: Tab): DragHandlers => {
		const key = tabKey(tab);
		const afterOf = (event: DragEvent) => {
			const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
			return event.clientY > box.top + box.height / 2;
		};
		return {
			draggable: true,
			onDragStart: (event) => {
				event.dataTransfer.effectAllowed = "move";
				event.dataTransfer.setData("text/plain", key);
				dragged.current = tab;
			},
			onDragEnd: () => {
				dragged.current = undefined;
				setDrop(undefined);
			},
			onDragOver: (event) => {
				if (dragged.current === undefined) return;
				event.preventDefault();
				const after = afterOf(event);
				if (drop?.key !== key || drop.after !== after) setDrop({ key, after });
			},
			onDrop: (event) => {
				event.preventDefault();
				const from = dragged.current;
				if (from !== undefined && tabKey(from) !== key) app.tabs.move(from, tab, afterOf(event));
				dragged.current = undefined;
				setDrop(undefined);
			},
		};
	};
	return list.map((tab) => {
		const key = tabKey(tab);
		const address = app.addressOf(tab);
		const selected = app.showing.kind === tab.kind && app.showing.id === tab.id;
		const row = tab.kind === "session" ? rows.get(tab.id) : undefined;
		const node = tab.kind === "workspace" ? app.tree.nodes.get(tab.id) : undefined;
		return (
			<div
				className={styles.tabWrap}
				data-drop={drop?.key === key ? (drop.after ? "after" : "before") : undefined}
				key={key}
			>
				{tab.kind === "session" ? (
					<SessionTab
						Mark={Mark}
						drag={dragOf(tab)}
						href={address === undefined ? undefined : href(address)}
						address={address}
						place={app.tabs.grouped || row === undefined ? undefined : placeName(app.tree, row.parent)}
						row={row?.row}
						selected={selected}
						session={tab.id}
						onClose={() => app.close(tab)}
					/>
				) : (
					<WorkspaceTab
						drag={dragOf(tab)}
						href={address === undefined ? undefined : href(address)}
						address={address}
						name={node?.name ?? ""}
						selected={selected}
						onClose={() => app.close(tab)}
					/>
				)}
			</div>
		);
	});
}

/** Each session's row and the workspace it is in, by session id. */
function rowsOf(tree: Tree): ReadonlyMap<string, { readonly row: ChildRow; readonly parent: string }> {
	const rows = new Map<string, { readonly row: ChildRow; readonly parent: string }>();
	for (const node of tree.nodes.values()) for (const row of node.sessions) rows.set(row.id, { row, parent: node.id });
	return rows;
}

/** Workspace `id`'s name where a flat tab names its place: nothing for Pi (where most sessions are). */
function placeName(tree: Tree, id: string): string | undefined {
	return id === tree.pi ? undefined : tree.nodes.get(id)?.name;
}

/** A session's tab: its kind (chat or work), its title, its status mark and, flat, the workspace it is in. */
function SessionTab(props: {
	readonly session: string;
	readonly row: ChildRow | undefined;
	readonly place: string | undefined;
	readonly selected: boolean;
	readonly href: string | undefined;
	readonly address: string | undefined;
	readonly Mark: ComponentType<SessionMarkProps> | undefined;
	readonly drag: DragHandlers;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { row, Mark } = props;
	const setup = useWatch(withTicks(useLive(useHeld(TabsSetup, { session: props.session })), "read")?.setup);
	const name = row?.name === undefined || row.name === "" ? t("newName") : row.name;
	return (
		<div
			className={styles.tab}
			data-roam-tabs-tab={props.session}
			data-selected={props.selected ? "" : undefined}
			{...props.drag}
		>
			<a
				className={styles.tabMain}
				href={props.href}
				onClick={(event) => (props.address === undefined ? undefined : followLink(event, props.address))}
			>
				<span className={styles.tabIcon}>{setup?.use === "work" ? <BuildIcon /> : <ChatBubbleIcon />}</span>
				<span className={styles.tabTitle}>{name}</span>
				{row?.presence.kind === "present" && Mark !== undefined ? <Mark row={row.presence} /> : null}
				{setup !== undefined && !setup.configured ? (
					<span className={styles.tabPlace} data-unset="">
						{t("unset")}
					</span>
				) : props.place === undefined ? null : (
					<span className={styles.tabPlace}>{props.place}</span>
				)}
			</a>
			<CloseButton name={name} onClose={props.onClose} />
		</div>
	);
}

/** A workspace's tab: its name. */
function WorkspaceTab(props: {
	readonly name: string;
	readonly selected: boolean;
	readonly href: string | undefined;
	readonly address: string | undefined;
	readonly drag: DragHandlers;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.tab} data-selected={props.selected ? "" : undefined} {...props.drag}>
			<a
				className={styles.tabMain}
				href={props.href}
				onClick={(event) => (props.address === undefined ? undefined : followLink(event, props.address))}
			>
				<span className={styles.tabIcon}>
					<FolderIcon />
				</span>
				<span className={styles.tabTitle}>{props.name}</span>
				<span className={styles.tabPlace}>{t("workspaceTab")}</span>
			</a>
			<CloseButton name={props.name} onClose={props.onClose} />
		</div>
	);
}

/** A tab's ×. */
function CloseButton(props: { readonly name: string; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	return (
		<IconButton
			aria-label={t("close", props.name)}
			className={styles.tabClose}
			data-roam-tabs-close=""
			density="compact"
			hierarchy="tertiary"
			onClick={props.onClose}
		>
			<CloseIcon />
		</IconButton>
	);
}

/** The tabs grouped by workspace: every workspace of the tree, depth first from Pi, with its open sessions. */
function Groups() {
	const app = useTabsApp();
	const order = useMemo(() => depthFirst(app.tree), [app.tree]);
	return order.map((id) => <Group id={id} key={id} />);
}

/** The workspaces of `tree`, depth first from Pi. */
function depthFirst(tree: Tree): readonly string[] {
	const order: string[] = [];
	const walk = (id: string) => {
		const node = tree.nodes.get(id);
		if (node === undefined) return;
		order.push(id);
		for (const child of node.workspaces) walk(child);
	};
	walk(tree.pi);
	return order;
}

/** One workspace's group: its name (opens its tab), its + where a session may start, its open sessions. */
function Group({ id }: { readonly id: string }) {
	const { t } = useMessages(messages);
	const app = useTabsApp();
	const node = app.tree.nodes.get(id);
	// The tree holds every workspace already: this is the same reference.
	const held = useWorkspace(id);
	const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
	if (node === undefined) return null;
	const here = new Set(node.sessions.map((row) => row.id));
	const open = app.tabs.open.filter((tab) => tab.kind === "session" && here.has(tab.id));
	const tab: Tab = { kind: "workspace", id };
	return (
		<section className={styles.group} data-roam-tabs-group={id}>
			<div className={styles.groupHead}>
				<button
					className={styles.groupName}
					data-selected={app.showing.kind === "workspace" && app.showing.id === id ? "" : undefined}
					disabled={node.inert}
					onClick={() => app.show(tab)}
					type="button"
				>
					<FolderIcon />
					<span>{node.name}</span>
				</button>
				{makes !== undefined && mayMake(makes, SessionWorkspace) ? (
					<IconButton
						aria-label={t("newSessionIn", node.name)}
						data-roam-tabs-plus={id}
						density="compact"
						hierarchy="tertiary"
						onClick={() => app.showNew(id)}
					>
						<AddIcon />
					</IconButton>
				) : null}
			</div>
			{open.length === 0 ? <div className={styles.groupEmpty}>{t("noOpenSessions")}</div> : <TabList list={open} />}
		</section>
	);
}
