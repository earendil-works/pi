// The phone's apps sheet (target §21 "The chrome", phone), the corner button's: Home, the apps, the person's own
// modal route and an owner's Plugins (the Plugins page is no listed app). It opens through `useSheet`, so Back closes
// it first; a pick navigates, the new page taking the sheet's entry.

import { Text } from "@earendil-works/elanor-react";
import {
	Apps,
	CheckIcon,
	ChoiceRow,
	homePath,
	PersonIcon,
	PiMark,
	RowList,
	ShapesIcon,
	type Sheet,
	SheetFrame,
	useLinkHref,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { type PageShown, useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { MeModalRoute } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./page-sheets.module.css";
import { PLUGINS_PAGE, useOwner } from "./plugins-chip.tsx";
import { useSwitcherEntries } from "./switcher.ts";

/**
 * The apps sheet (the corner button's, on a phone, where no bar is drawn): Home, the page's apps (`switcher.ts`), the
 * drawing one ✓, then the person's own modal route over the page shown and an owner's Plugins.
 */
export function AppsSheet({ sheet, page }: { readonly sheet: Sheet; readonly page: PageShown }) {
	const { t } = useMessages(messages);
	const entries = useSwitcherEntries(page, useRegistry(Apps));
	const text = useMessageText();
	const linkHref = useLinkHref();
	const modalRouteHref = useModalRouteHref();
	const drawing = page.kind === "app" ? page.app.id : undefined;
	const owner = useOwner();
	return (
		<SheetFrame onClose={() => sheet.close()} title={t("menu")}>
			<div className={styles.groups} data-apps-sheet="">
				<section className={styles.group}>
					<Text className={styles.label}>{t("apps")}</Text>
					<RowList>
						<ChoiceRow
							data={{ "data-switcher-home": "" }}
							href={linkHref(homePath([]))}
							Icon={HomeMark}
							name={t("home")}
						/>
						{entries.map((entry) => (
							<ChoiceRow
								current={entry.app.id === drawing}
								data={{ "data-switcher-app": entry.app.id }}
								end={entry.app.id === drawing ? <CheckIcon /> : undefined}
								href={entry.href}
								Icon={entry.app.icon}
								key={entry.app.id}
								name={text(entry.app.title)}
							/>
						))}
					</RowList>
				</section>
				<section className={styles.group}>
					<RowList>
						<ChoiceRow
							data={{ "data-account-me": "" }}
							href={modalRouteHref(MeModalRoute)}
							Icon={PersonIcon}
							name={t("me")}
						/>
						{owner ? (
							<ChoiceRow
								data={{ "data-sheet-plugins": "" }}
								href={linkHref(PLUGINS_PAGE)}
								Icon={ShapesIcon}
								name={t("plugins")}
							/>
						) : null}
					</RowList>
				</section>
			</div>
		</SheetFrame>
	);
}

/** Home's icon in a row: the Pi mark at an icon's size. */
function HomeMark() {
	return <PiMark size={20} />;
}
