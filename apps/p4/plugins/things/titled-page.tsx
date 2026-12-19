// Settings and pages of rows share a column and header. Only Settings can offer rename and a status line.

import { Text } from "@earendil-works/elanor-react";
import type { ComponentProps, ComponentType, ReactNode } from "react";
import type { TitledPage } from "./contract.web.ts";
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
	readonly subtitle: string;
	readonly children?: ReactNode;
}) {
	return (
		<div className={styles.head} data-things-head="">
			<span aria-hidden="true" className={styles.kindIcon}>
				<Icon />
			</span>
			<div className={styles.headText}>
				{title}
				<Text className={styles.line}>{subtitle}</Text>
				{children}
			</div>
		</div>
	);
}
