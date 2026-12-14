// The ordinary header of a hosted view. Only workspaces and things have settings.

import { GroupIcon, PersonIcon, type Target, useKindIcon, useLocate, useNames } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import styles from "./coding.module.css";
import { MainHeader } from "./main-header.tsx";

/** The target's own name and, where offered, settings for its kind. */
export function FocusHeader({ target }: { readonly target: Target }) {
	const { name, Icon, scope } = useShown(target);
	return (
		<MainHeader
			data={
				target.kind === "workspace"
					? { "data-coding-place-header": target.workspace }
					: { "data-coding-focus-header": target.kind }
			}
			settingsFor={scope}
			mark={
				Icon === undefined ? null : (
					<span className={styles.titleMark}>
						<Icon />
					</span>
				)
			}
			name={name}
		/>
	);
}

/** What `target` is called and its icon, once located (nothing while it loads or isn't for the reader). */
function useShown(target: Target): {
	readonly name: string;
	readonly scope?: string;
	readonly Icon: ComponentType | undefined;
} {
	const names = useNames();
	const iconOf = useKindIcon();
	const located = useLocate(target);
	if (located.kind !== "ready") return { name: "", Icon: undefined };
	switch (located.placement) {
		case "people":
			return { name: located.row.name, Icon: target.kind === "group" ? GroupIcon : PersonIcon };
		case "group":
			return { name: located.row.name, Icon: GroupIcon };
		case "workspace":
			return {
				name: names.place(located.row.kind, located.row.name),
				scope: names.kind(located.row.kind),
				Icon: undefined,
			};
		default:
			return {
				name: names.thing(located.row.kind, located.row.name),
				scope: names.kind(located.row.kind),
				Icon: iconOf(located.row.kind),
			};
	}
}
