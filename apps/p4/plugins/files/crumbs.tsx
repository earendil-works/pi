// A path as crumbs (the folder and file pickers, the Files pane): `~` and the folders below the machine's home, else
// the root (`/`, `C:\`) and each folder, each a tap going there, the last where it is (plain); with the words for a
// path below the home (`~/code`, `~\code` on Windows: `full-paths.ts`).

import { Button } from "@earendil-works/elanor-react";
import { fromHome, pathOf, pathParts } from "@earendil-works/p4/v1";
import { ChevronRightIcon } from "@earendil-works/p4/v1/web";
import styles from "./crumbs.module.css";

/** How the home reads. */
export const HOME = "~";

/** `folder` as `~` or `~/…` when it is `home` or below it, else as it is. */
export function shortened(folder: string, home: string | undefined): string {
	return (home === undefined ? undefined : fromHome(folder, home)) ?? folder;
}

/** The path line: `~` and the folders below the home, else the root and each folder; a tap goes there, the last is here. */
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

/** Each folder down to resolved folder `folder` with its name: from the home (`~`) below it, else from the root. */
function stepsOf(
	folder: string,
	home: string | undefined,
): readonly { readonly name: string; readonly path: string }[] {
	const parts = pathParts(folder);
	if (parts === undefined) return [{ name: folder, path: folder }];
	const inHome = home === undefined || fromHome(folder, home) === undefined ? undefined : pathParts(home);
	const from = inHome?.names.length ?? 0;
	// Each a prefix of a resolved full path: resolved too.
	const at = (count: number) => pathOf({ ...parts, names: parts.names.slice(0, count) });
	const steps = [{ name: inHome === undefined ? parts.root : HOME, path: at(from) }];
	for (let count = from + 1; count <= parts.names.length; count++)
		steps.push({ name: parts.names[count - 1]!, path: at(count) });
	return steps;
}
