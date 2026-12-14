// A path as crumbs (the folder and file pickers, the Files pane): `~` and the folders below the machine's home, else
// `/` and each folder, each a tap going there, the last where it is (plain); with the words for a path below the home
// (`~/code`).

import { Button } from "@earendil-works/elanor-react";
import { ChevronRightIcon } from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import styles from "./crumbs.module.css";

/** How the home reads. */
export const HOME = "~";

/** `folder` as `~` or `~/…` when it is `home` or below it, else as it is. */
export function shortened(folder: string, home: string | undefined): string {
	if (home === undefined) return folder;
	if (folder === home) return HOME;
	return folder.startsWith(`${home}/`) ? `${HOME}${folder.slice(home.length)}` : folder;
}

/** The path line: `~` and the folders below the home, else `/` and each folder; a tap goes there, the last is here. */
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
							{...PANE_OPENS}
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

/** Each folder down to resolved folder `folder` with its name: from the home (`~`) below it, else from the root (`/`). */
function stepsOf(
	folder: string,
	home: string | undefined,
): readonly { readonly name: string; readonly path: string }[] {
	const below = home !== undefined && (folder === home || folder.startsWith(`${home}/`));
	const first = below ? { name: HOME, path: home } : { name: "/", path: "/" };
	const names = (below ? folder.slice(home.length) : folder).split("/").filter((name) => name !== "");
	// Each a prefix of a resolved full path: resolved too.
	const steps = [first];
	let at = first.path;
	for (const name of names) {
		at = at === "/" ? `/${name}` : `${at}/${name}`;
		steps.push({ name, path: at });
	}
	return steps;
}
