// A path as crumbs, each a tap going there (the folder and file pickers, the Files pane).

import { Button, IconButton } from "@earendil-works/elanor-react";
import { pathBelow, pathOf, pathParts } from "@earendil-works/p4/v1";
import { ChevronRightIcon, FolderOpenIcon, Menu, useMessages, usePopup } from "@earendil-works/p4/v1/web";
import styles from "./crumbs.module.css";
import { messages } from "./messages.ts";

/** How the home reads. */
export const HOME = "~";

/**
 * The path line: `~` and the folders below the home, else the root and each folder; a tap goes there, the last is
 * here.
 */
export function Crumbs({
	folder,
	home,
	onGo,
}: {
	readonly folder: string | undefined;
	readonly home: string | undefined;
	readonly onGo: (folder: string) => void;
}) {
	if (folder === undefined) return null;
	const steps = stepsOf(folder, home);
	return (
		<nav aria-label={folder} className={styles.crumbs} data-files-crumbs="">
			{steps.map((step, at) =>
				at === steps.length - 1 ? (
					<span aria-current="location" className={styles.crumbHere} key={step.path}>
						{step.name}
					</span>
				) : (
					<span className={styles.crumbStep} key={step.path}>
						<Button
							data-files-crumb={step.path}
							density="compact"
							hierarchy="tertiary"
							onClick={() => onGo(step.path)}
						>
							{step.name}
						</Button>
						<ChevronRightIcon className={styles.crumbGap} />
					</span>
				),
			)}
		</nav>
	);
}

/**
 * The pane's one-line path. The parent stays in the menu even when there's room for its shortcut. Below the home the
 * parents go on above `~` to the root, so the home has a way up too. With `top` (a folder holding `folder`: the
 * farthest up the reader may go) neither offers a folder above it.
 */
export function PaneCrumbs({
	folder,
	home,
	top,
	onGo,
}: {
	readonly folder: string;
	readonly home: string;
	readonly top?: string | undefined;
	readonly onGo: (folder: string) => void;
}) {
	const all = [...stepsAbove(folder, home), ...stepsOf(folder, home)];
	// The folder itself always shows: what the pane names, whatever the steps above it.
	const steps =
		top === undefined
			? all
			: all.filter((step, at) => at === all.length - 1 || pathBelow(top, step.path) !== undefined);
	const parents = steps.slice(0, -1).reverse();
	const parent = parents[0];
	return (
		<nav aria-label={folder} className={styles.path} data-files-crumbs="">
			<ol className={styles.trail}>
				{/* The full path's menu always leads, at the root too: the line starts the same in every folder. */}
				<li className={styles.trigger}>
					<Parents folder={folder} parents={parents} onGo={onGo} />
				</li>
				{parent !== undefined && (
					<>
						<li className={styles.parent}>
							<Button
								className={styles.up}
								data-files-crumb={parent.path}
								hierarchy="tertiary"
								onClick={() => onGo(parent.path)}
								title={parent.path}
							>
								<span className={styles.name}>{parent.name}</span>
							</Button>
							<ChevronRightIcon aria-hidden className={styles.crumbGap} />
						</li>
					</>
				)}
				<li aria-current="location" className={styles.name} title={folder}>
					{steps.at(-1)!.name}
				</li>
			</ol>
		</nav>
	);
}

type Crumb = { readonly name: string; readonly path: string };

/** The full path and every parent, nearest first. */
function Parents({
	folder,
	parents,
	onGo,
}: {
	readonly folder: string;
	readonly parents: readonly Crumb[];
	readonly onGo: (folder: string) => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger render={<IconButton aria-label={t("parentFolders")} data-files-parents="" density="default" />}>
				<FolderOpenIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup className={styles.folders}>
						<Menu.Group>
							<Menu.GroupLabel className={styles.fullPath}>{folder}</Menu.GroupLabel>
							{parents.map(({ path, name }) => (
								<Menu.Item
									aria-label={path}
									className={styles.ancestor}
									data-files-ancestor={path}
									key={path}
									onClick={() => onGo(path)}
									title={path}
								>
									{name}
								</Menu.Item>
							))}
						</Menu.Group>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/**
 * The folders above home `home` (the root first, its own name each) when resolved folder `folder` is at or below it;
 * none otherwise: the steps then start at the root already.
 */
function stepsAbove(folder: string, home: string): readonly Crumb[] {
	const parts = pathParts(home);
	if (parts === undefined || parts.names.length === 0 || pathBelow(home, folder) === undefined) return [];
	// Each a prefix of a resolved full path: resolved too.
	return parts.names.map((_, count) => ({
		name: count === 0 ? parts.root : parts.names[count - 1]!,
		path: pathOf({ ...parts, names: parts.names.slice(0, count) }),
	}));
}

/** Each folder down to resolved folder `folder` with its name: from the home (`~`) below it, else from the root. */
function stepsOf(folder: string, home: string | undefined): readonly Crumb[] {
	const parts = pathParts(folder);
	if (parts === undefined) return [{ name: folder, path: folder }];
	// Below a home that is no root (one at a root would start every path at `~`), the steps start at `~`.
	const below = home === undefined ? undefined : pathBelow(home, folder);
	const from = below === undefined ? 0 : parts.names.length - below.length;
	// Each a prefix of a resolved full path: resolved too.
	const at = (count: number) => pathOf({ ...parts, names: parts.names.slice(0, count) });
	const steps = [{ name: from === 0 ? parts.root : HOME, path: at(from) }];
	for (let count = from + 1; count <= parts.names.length; count++)
		steps.push({ name: parts.names[count - 1]!, path: at(count) });
	return steps;
}
