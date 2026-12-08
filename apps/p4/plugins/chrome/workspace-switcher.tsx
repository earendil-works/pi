// `WorkspaceSwitcher` (the token is `/v1/web`'s, `contract.web.ts`): Elanor's project switcher as the app switcher
// (`switcher.ts`): Home, then one "Apps" group with every app by its title, in plugin order, each a link to its
// destination (Pi settings and "Use as home for everyone" are not the switcher's). Everything it reads is a page-wide
// hold, so opening it fetches nothing.

import { ProjectSwitcher } from "@earendil-works/elanor-react";
import {
	homePath,
	type PageShown,
	useLinkHref,
	useMessages,
	useMessageText,
	usePopup,
} from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { messages } from "./messages.ts";
import { useSwitcher } from "./switcher.ts";
import styles from "./workspace-switcher.module.css";

/** The switcher of `page`: its trigger names where the page is, its menu Home and the apps. */
export function WorkspaceSwitcherPart({ page }: { readonly page: PageShown }) {
	const { t } = useMessages(messages);
	const switcher = useSwitcher(page);
	const text = useMessageText();
	const popup = usePopup();
	const href = useLinkHref();
	const apps =
		switcher.entries.length === 0 ? null : (
			<>
				<ProjectSwitcher.Separator />
				<ProjectSwitcher.Group data-switcher-group="group:apps">
					<ProjectSwitcher.GroupLabel>{t("apps")}</ProjectSwitcher.GroupLabel>
					{switcher.entries.map((entry) => (
						<SwitcherLink
							data={{ "data-switcher-app": entry.app.app }}
							href={href(entry.path)}
							key={entry.app.app}
						>
							{text(entry.app.title)}
						</SwitcherLink>
					))}
				</ProjectSwitcher.Group>
			</>
		);
	return (
		<ProjectSwitcher.Root {...popup}>
			<ProjectSwitcher.Trigger className={styles.trigger} data-switcher="">
				<span className={styles.label}>{switcher.current}</span>
			</ProjectSwitcher.Trigger>
			<ProjectSwitcher.Portal>
				<ProjectSwitcher.Positioner align="start" sideOffset={4}>
					<ProjectSwitcher.Popup data-switcher-popup="">
						<SwitcherLink data={{ "data-switcher-home": "" }} href={href(homePath([]))}>
							{t("home")}
						</SwitcherLink>
						{apps}
					</ProjectSwitcher.Popup>
				</ProjectSwitcher.Positioner>
			</ProjectSwitcher.Portal>
		</ProjectSwitcher.Root>
	);
}

/**
 * A menu entry that is a link at `href` (the owner's `useLinkHref()` of its path: under the host's link base in a frame
 * that gives one, so what Copy Link copies is what a Ctrl click opens): the base's listener follows a plain pick on the
 * page, any other click is the browser's.
 */
function SwitcherLink(props: {
	readonly href: string;
	readonly data: Readonly<Record<string, string>>;
	readonly children: ReactNode;
}) {
	return (
		<ProjectSwitcher.LinkItem {...props.data} closeOnClick href={props.href}>
			{props.children}
		</ProjectSwitcher.LinkItem>
	);
}
