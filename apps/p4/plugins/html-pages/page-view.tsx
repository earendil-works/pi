// The page kind's view: the version shown (the newest, or one the address names) in its sandboxed frame filling the
// area, under a bar that steps to the version before and after it, back to the newest, and says how many errors the
// newest version reported. The frame follows new versions while the newest is shown.

import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	ErrorIcon,
	type ThingViewProps,
	useMessages,
} from "@earendil-works/p4/v1/web";
import type { HtmlPagesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { PageFrame } from "./page-frame.tsx";
import type { ShownVersion } from "./page-route.ts";
import styles from "./pages.module.css";

/** What the view reads: the newest version and its errors, in the hold's first answer. */
export const PAGE_READ = ["newest", "errors"] as const;

/** The page view (`PageView`). */
export function PageScreen({ held, route }: ThingViewProps<typeof HtmlPagesKind, typeof PAGE_READ, ShownVersion>) {
	const { t } = useMessages(messages);
	const { newest, errors: reported } = held.data;
	const read = held.can.read;
	// A version past the newest (an address from elsewhere, a page written again) shows the newest.
	const shown = route.value === "newest" || route.value >= newest.version ? newest.version : route.value;
	const go = (version: number) => route.go(version === newest.version ? "newest" : version);
	const errors = shown === newest.version && reported.version === newest.version ? reported.errors.length : 0;
	return (
		<div className={styles.view} data-html-pages-view={shown}>
			<div className={styles.bar}>
				<IconButton
					aria-label={t("version", shown - 1)}
					data-html-pages-older=""
					disabled={shown <= 1}
					onClick={() => go(shown - 1)}
				>
					<ChevronLeftIcon />
				</IconButton>
				<Text data-html-pages-version={shown}>{t("version", shown)}</Text>
				<IconButton
					aria-label={t("version", shown + 1)}
					data-html-pages-newer=""
					disabled={shown >= newest.version}
					onClick={() => go(shown + 1)}
				>
					<ChevronRightIcon />
				</IconButton>
				{shown === newest.version ? null : (
					<Button
						data-html-pages-newest=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => go(newest.version)}
					>
						{t("newest")}
					</Button>
				)}
				{errors === 0 ? null : (
					<Text className={styles.errors} data-html-pages-errors={errors}>
						<ErrorIcon />
						{t("errors", errors)}
					</Text>
				)}
			</div>
			{read === undefined ? null : <PageFrame className={styles.fill} read={read} version={shown} />}
		</div>
	);
}
