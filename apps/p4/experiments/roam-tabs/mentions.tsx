// What `@` suggests from this plugin besides people (the transcript's `MentionSources`), in every composer: the
// workspaces and sessions below Pi as the reader sees them, the models a session there may use and the machines there.
// Each pick is sent as a short tag with what the agent needs to act on it (`referenceTag`): ids, names, where it is.
// The sources render only while `@` is typed; the tree's holds are the page's shared ones (`useHeld`).

import {
	type MentionItem,
	type MentionSource,
	type MentionSourceProps,
	referenceTag,
	useMachines,
	useNewSessionModels,
	useSessionModels,
} from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useMemo, useState } from "react";
import { messages } from "./messages.ts";
import { useNearestDefaults } from "./nearest-defaults.ts";
import { placeOf, sessionsOf, type TreeNode, useTree } from "./tree.tsx";

/** The sources, in the order their groups show. */
export const MENTION_SOURCES: readonly MentionSource[] = [
	{ key: "roam-tabs.workspaces", title: messages.message("mentionWorkspaces"), Source: WorkspacesSource },
	{ key: "roam-tabs.sessions", title: messages.message("mentionSessions"), Source: SessionsSource },
	{ key: "roam-tabs.models", title: messages.message("mentionModels"), Source: ModelsSource },
	{ key: "roam-tabs.machines", title: messages.message("mentionMachines"), Source: MachinesSource },
];

/** Whether `name` matches what was typed after `@`: a part of it, case and spaces aside. */
function matches(name: string, query: string): boolean {
	const squeeze = (text: string) => text.toLowerCase().replaceAll(" ", "");
	return squeeze(name).includes(squeeze(query));
}

/** Reports `items` to `onItems` whenever they change. */
function useReport(items: readonly MentionItem[] | undefined, onItems: (items: readonly MentionItem[]) => void) {
	useEffect(() => {
		if (items !== undefined) onItems(items);
	}, [items, onItems]);
}

/** At most this many workspaces are looked at (the list shows five of a group): each holds its session defaults. */
const WORKSPACES_SHOWN = 5;

/**
 * The workspaces matching what was typed (not Pi, not one the reader is only on the way through). Each tag names the
 * folder its sessions start in (the nearest session defaults'), the one path an agent may use; where the workspace
 * sits in the tree is `in`, its names joined with ` › `, which reads as no file system path.
 */
function WorkspacesSource({ query, onItems }: MentionSourceProps) {
	const { tree, walker } = useTree();
	const [folders, setFolders] = useState<ReadonlyMap<string, string>>(new Map());
	const found = useMemo(
		() =>
			[...tree.nodes.values()]
				.filter((node) => node.id !== tree.pi && !node.inert && matches(node.name, query))
				.slice(0, WORKSPACES_SHOWN),
		[tree, query],
	);
	const items = useMemo(
		() =>
			found.map((node): MentionItem => {
				const above = placeOf(tree, node.parent ?? "");
				return {
					key: node.id,
					kind: "workspace",
					label: node.name,
					hint: above === "" ? undefined : above,
					tag: referenceTag("workspace", {
						id: node.id,
						name: node.name,
						in: above,
						folder: folders.get(node.id),
					}),
				};
			}),
		[found, tree, folders],
	);
	useReport(items, onItems);
	const folderOf = useCallback(
		(id: string, folder: string) =>
			setFolders((now) => (now.get(id) === folder ? now : new Map(now).set(id, folder))),
		[],
	);
	return (
		<>
			{walker}
			{found.map((node) => (
				<FolderOf key={node.id} node={node} onFolder={folderOf} />
			))}
		</>
	);
}

/** Reports the folder sessions made in `node` start in (its nearest session defaults'), once known; none: `""`. */
function FolderOf(props: { readonly node: TreeNode; readonly onFolder: (workspace: string, folder: string) => void }) {
	const defaults = useNearestDefaults(props.node.id);
	const { node, onFolder } = props;
	useEffect(() => {
		if (defaults !== undefined) onFolder(node.id, defaults.location?.folder ?? "");
	}, [defaults, node.id, onFolder]);
	return null;
}

/** The sessions matching what was typed, but the one the message is written in. */
function SessionsSource({ workspace, query, onItems }: MentionSourceProps) {
	const { tree, walker } = useTree();
	const items = useMemo(
		() =>
			sessionsOf(tree)
				.filter(({ row }) => row.id !== workspace && matches(row.name, query))
				.map(({ row, node }): MentionItem => {
					const place = placeOf(tree, node.id);
					return {
						key: row.id,
						kind: "session",
						label: row.name,
						hint: place,
						tag: referenceTag("session", { id: row.id, title: row.name, workspace: node.name }),
					};
				}),
		[tree, query, workspace],
	);
	useReport(items, onItems);
	return walker;
}

/** The models a session in `workspace` may use (the session's own, or a new session's there). */
function ModelsSource({ workspace, query, onItems }: MentionSourceProps) {
	const own = useSessionModels(workspace);
	const fresh = useNewSessionModels(workspace);
	const providers = own ?? fresh;
	const items = useMemo(
		() =>
			providers?.flatMap(({ id, providerName, models }) =>
				models
					.filter((model) => matches(model.name, query) || matches(model.id, query))
					.map(
						(model): MentionItem => ({
							key: `${id}/${model.id}`,
							kind: "model",
							label: model.name,
							hint: providerName,
							tag: referenceTag("model", { id: model.id, name: model.name, provider: id }),
						}),
					),
			),
		[providers, query],
	);
	useReport(items, onItems);
	return null;
}

/** The machines the reader is let in on in `workspace`. */
function MachinesSource({ workspace, query, onItems }: MentionSourceProps) {
	const machines = useMachines(workspace);
	const items = useMemo(
		() =>
			machines
				?.filter((row) => matches(row.name, query))
				.map(
					(row): MentionItem => ({
						key: row.id,
						kind: "machine",
						label: row.name,
						tag: referenceTag("machine", { id: row.id, name: row.name }),
					}),
				),
		[machines, query],
	);
	useReport(items, onItems);
	return null;
}
