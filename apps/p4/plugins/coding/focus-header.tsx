// The header of a thing, a person or a group in the coding app's main area (target §20; `MainHeader`): what is shown
// named, its icon and name (a thing's kind icon and its name, as the rail draws it; a person's or a group's own icon),
// and its gear: a thing with a view of its own toggles its Settings face in the main area, a thing whose only face is
// Settings shows it on and inert, a person or a group has none. While a thing's Settings face shows, the face draws no
// head (`titled: "host"`): the header's name is its title, renamed in place there (`ThingTitle`). As a session's header
// and a place's, so every header names what it shows.

import {
	GroupIcon,
	PersonIcon,
	type Target,
	ThingTitle,
	useKindIcon,
	useLocate,
	useNames,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useContext } from "react";
import styles from "./coding.module.css";
import { MainHeader } from "./main-header.tsx";
import { SettingsRoute } from "./settings-route.tsx";

/** The header of `target` (see the file's head), with its `gear`. */
export function FocusHeader({
	target,
	gear,
}: {
	readonly target: Exclude<Target, { readonly kind: "workspace" }>;
	readonly gear: "toggle" | "only" | "none";
}) {
	const { name, Icon } = useShown(target);
	const settings = useContext(SettingsRoute).shown || gear === "only";
	return (
		<MainHeader
			data={{ "data-coding-focus-header": target.kind }}
			gear={gear}
			mark={
				Icon === undefined ? null : (
					<span className={styles.titleMark}>
						<Icon />
					</span>
				)
			}
			name={name}
			title={
				settings && target.kind === "thing" ? (
					<ThingTitle thing={target.thing} workspace={target.workspace} />
				) : undefined
			}
		/>
	);
}

/** What `target` is called and its icon, once located (nothing while it loads or isn't for the reader). */
function useShown(target: Exclude<Target, { readonly kind: "workspace" }>): {
	readonly name: string;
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
			return { name: names.place(located.row.kind, located.row.name), Icon: undefined };
		default:
			return { name: names.thing(located.row.kind, located.row.name), Icon: iconOf(located.row.kind) };
	}
}
