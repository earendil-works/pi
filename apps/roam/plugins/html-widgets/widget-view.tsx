// The widget kind's view: a version in its sandboxed frame, under a bar that steps through the versions.
// The frame follows new versions while the newest is shown.

import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	ErrorIcon,
	type ThingViewProps,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import type { WidgetKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { FramedWidget } from "./widget-frame.tsx";
import type { ShownVersion } from "./widget-route.ts";
import styles from "./widgets.module.css";

/**
 * What the view reads: the newest version, its errors, the widget's state and who has it open, in the hold's first
 * answer.
 */
export const WIDGET_READ = ["newest", "errors", "widgetState", "present"] as const;

/** The widget view (`WidgetView`). */
export function WidgetScreen({
	workspace,
	thing,
	held,
	route,
}: ThingViewProps<typeof WidgetKind, typeof WIDGET_READ, ShownVersion>) {
	const { t } = useMessages(messages);
	const { newest, errors: reported, widgetState: state, present } = held.data;
	const read = held.can.read;
	// A version past the newest (an address from elsewhere, a widget written again) shows the newest.
	const shown = route.value === "newest" || route.value >= newest.version ? newest.version : route.value;
	const go = (version: number) => route.go(version === newest.version ? "newest" : version);
	const errors = shown === newest.version && reported.version === newest.version ? reported.errors.length : 0;
	return (
		<div className={styles.view} data-html-widgets-view={shown}>
			<div className={styles.bar}>
				<IconButton
					aria-label={t("version", shown - 1)}
					data-html-widgets-older=""
					disabled={shown <= 1}
					onClick={() => go(shown - 1)}
				>
					<ChevronLeftIcon />
				</IconButton>
				<Text data-html-widgets-version={shown}>{t("version", shown)}</Text>
				<IconButton
					aria-label={t("version", shown + 1)}
					data-html-widgets-newer=""
					disabled={shown >= newest.version}
					onClick={() => go(shown + 1)}
				>
					<ChevronRightIcon />
				</IconButton>
				{shown === newest.version ? null : (
					<Button
						className={styles.newest}
						data-html-widgets-newest=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => go(newest.version)}
					>
						<span className={styles.full}>{t("goToNewest")}</span>
						<span className={styles.short}>{t("newest")}</span>
					</Button>
				)}
				{errors === 0 ? null : (
					<Text className={styles.errors} data-html-widgets-errors={errors}>
						<ErrorIcon />
						{t("errors", errors)}
					</Text>
				)}
			</div>
			{read === undefined ? null : (
				<FramedWidget
					className={styles.fill}
					present={present}
					read={read}
					state={state}
					version={shown}
					widget={thing}
					workspace={workspace}
				/>
			)}
		</div>
	);
}
