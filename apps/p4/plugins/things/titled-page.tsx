// Settings and pages of rows share a column and header. Only Settings can offer rename and a status line.

import { Text } from "@earendil-works/elanor-react";
import { type ComponentProps, type ComponentType, type ReactNode, useContext } from "react";
import type { TitledPage } from "./contract.web.ts";
import { SettingsDrawerClose } from "./sheet-frame.tsx";
import styles from "./thing-settings.module.css";
import { TitleInPlace } from "./title-in-place.tsx";

/** A page with a fixed name and the same rows a Settings face draws. */
export function TitledPageView({ Icon, title, subtitle, children }: ComponentProps<typeof TitledPage>) {
	return (
		<div className={styles.face}>
			<PageHeader Icon={Icon} title={<TitleInPlace name={title} onRename={undefined} />} subtitle={subtitle} />
			{children}
		</div>
	);
}

/** The page supplies its title so a workspace or thing can handle its own rename permissions. */
export function PageHeader({
	Icon,
	title,
	subtitle,
	children,
}: {
	readonly Icon: ComponentType;
	readonly title: ReactNode;
	readonly subtitle?: string;
	readonly children?: ReactNode;
}) {
	const drawerClose = useContext(SettingsDrawerClose);
	return (
		<div
			className={styles.head}
			data-settings-drawer-head={drawerClose === null ? undefined : ""}
			data-things-head=""
		>
			<span aria-hidden="true" className={styles.kindIcon}>
				<Icon />
			</span>
			<div className={styles.headText}>
				{title}
				{subtitle === undefined ? null : <Text className={styles.line}>{subtitle}</Text>}
				{children}
			</div>
			{drawerClose}
		</div>
	);
}
