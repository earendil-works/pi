// The header of a thing, a person or a group in the coding app's main area (target §20): on a phone the rail's ☰ first,
// then what is shown named, its icon and name (a thing's kind icon and its name, as the rail draws it; a person's or a
// group's own icon), on a phone in the chrome's menu (`ChromeMenu`, with ▾: the app's one bar); the caller's gear,
// then, on a phone, the chrome's menu icon. As a session's header and a place's, so every header names what it shows.

import { Heading } from "@earendil-works/elanor-react";
import {
	ChromeMenu,
	GroupIcon,
	PersonIcon,
	type Target,
	useKindIcon,
	useLocate,
	useNames,
} from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactNode } from "react";
import { RailButton } from "./app-frame.tsx";
import styles from "./coding.module.css";

/** The header of `target` (see the file's head), with `gear` (none: nothing beside the title). */
export function FocusHeader({
	target,
	gear,
}: {
	readonly target: Exclude<Target, { readonly kind: "workspace" }>;
	readonly gear: ReactNode;
}) {
	const { name, Icon } = useShown(target);
	return (
		<div className={styles.header} data-coding-focus-header={target.kind}>
			<RailButton />
			<ChromeMenu>
				<span className={styles.titleLine}>
					{Icon === undefined ? null : (
						<span className={styles.titleMark}>
							<Icon />
						</span>
					)}
					<Heading className={styles.title} level={2}>
						{name}
					</Heading>
				</span>
			</ChromeMenu>
			<span className={styles.fill} />
			{gear}
			<ChromeMenu />
		</div>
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
		case "workspace":
			return { name: located.row.name, Icon: undefined };
		default:
			return { name: names.thing(located.row.kind, located.row.name), Icon: iconOf(located.row.kind) };
	}
}
