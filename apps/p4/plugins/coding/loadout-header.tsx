// The heading and parent navigation shared by the session's Settings details.

import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { ChevronLeftIcon } from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactNode } from "react";
import styles from "./loadout-pane.module.css";

/** A detail's icon, title and its way back to the parent screen. */
export function LoadoutHeader({
	Icon,
	backLabel,
	onBack,
	title,
	subtitle,
	status,
}: {
	readonly Icon: ComponentType;
	readonly backLabel?: string;
	readonly onBack?: () => void;
	readonly title: string;
	readonly subtitle?: ReactNode;
	readonly status?: ReactNode;
}) {
	return (
		<>
			{backLabel === undefined || onBack === undefined ? null : <LoadoutBack label={backLabel} onBack={onBack} />}
			<Stack align="start" className={styles.head} data-loadout-header="" direction="row" gap="medium">
				<span aria-hidden="true" className={styles.icon}>
					<Icon />
				</span>
				<Stack className={styles.headText} gap="xxSmall">
					<Heading level={2} size={6}>
						{title}
					</Heading>
					{subtitle === undefined ? null : <Text className={styles.subtitle}>{subtitle}</Text>}
					{status === undefined ? null : <div className={styles.status}>{status}</div>}
				</Stack>
			</Stack>
		</>
	);
}

/** The parent navigation when a reused settings part draws its own title. */
export function LoadoutBack({ label, onBack }: { readonly label: string; readonly onBack: () => void }) {
	return (
		<div>
			<Button
				data-loadout-back=""
				density="compact"
				hierarchy="tertiary"
				iconStart={<ChevronLeftIcon />}
				onClick={onBack}
			>
				{label}
			</Button>
		</div>
	);
}
