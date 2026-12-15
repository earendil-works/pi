// `SettingsPath`, behind `/v1/web`'s token: the title of a Settings face in a host's header, "Settings ›", the places
// above the target the reader can visit, then the target's name, renamed in place. The path comes from the host, so
// neither the links nor their overflow menu need a hold per ancestor.

import { IconButton } from "@earendil-works/elanor-react";
import { type PathRow, Pi } from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	locatedThing,
	Menu,
	MoreHorizIcon,
	type SettingsTarget,
	useKindIcon,
	useLinks,
	useLocate,
	useMessages,
	useNames,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { page } from "./page-messages.ts";
import styles from "./settings-path.module.css";
import { ThingTitle, WorkspaceTitle } from "./thing-title.tsx";

/** The Settings path of `target` along `path`, Pi down to the target's workspace (see the file's head). */
export function SettingsPath({ target, path }: { readonly target: SettingsTarget; readonly path: readonly PathRow[] }) {
	const { t } = useMessages(page);
	const row = locatedThing(useLocate(target.kind === "thing" ? target : undefined));
	const kind = target.kind === "thing" ? row?.kind : path.at(-1)?.kind;
	const icon = useKindIcon();
	const Icon = kind === undefined || kind === Pi.name ? undefined : icon(kind);
	const parents = (target.kind === "thing" ? path : path.slice(0, -1)).filter((place) => place.present);
	return (
		<span className={styles.trail} data-things-settings-path="">
			<span className={styles.word}>{t("settings")}</span>
			<ChevronRightIcon />
			{parents.length === 0 ? null : <Ancestors parents={parents} />}
			{Icon === undefined ? null : (
				<span className={styles.mark}>
					<Icon />
				</span>
			)}
			<span aria-current="page" className={styles.name}>
				{target.kind === "thing" ? (
					<ThingTitle thing={target.thing} workspace={target.workspace} />
				) : (
					<WorkspaceTitle workspace={target.workspace} />
				)}
			</span>
		</span>
	);
}

const SETTINGS = { kind: "settings" } as const;

/**
 * The places above the target, each a link to its Settings: whole while they take at most half the title, else behind
 * ⋯ while that takes at most half, else none, and the path is the target's name alone (a phone's bar beside the
 * switcher leaves it little room).
 */
function Ancestors({ parents }: { readonly parents: readonly PathRow[] }) {
	const { t } = useMessages(page);
	const links = useLinks();
	const names = useNames();
	const icon = useKindIcon();
	const popup = usePopup();
	const full = useRef<HTMLSpanElement>(null);
	const menu = useRef<HTMLSpanElement>(null);
	// ⋯'s width with its chevron, once drawn.
	const menuWidth = useRef(0);
	const [fold, setFold] = useState<"whole" | "folded" | "none">("whole");
	// Measures again once ⋯ is drawn: its width decides whether it stays.
	const remeasure = useRef<(() => void) | undefined>(undefined);
	// The full path stays at its natural width even when folded, and ⋯'s width is kept while it isn't drawn: neither
	// depends on what shows, so the choice never oscillates.
	useLayoutEffect(() => {
		const path = full.current!;
		const trail = path.parentElement!.parentElement!;
		const measure = () => {
			if (menu.current !== null) menuWidth.current = menu.current.offsetWidth;
			// Reserve half the title for Settings and the current name.
			const room = trail.clientWidth / 2;
			setFold(path.offsetWidth <= room ? "whole" : menuWidth.current <= room ? "folded" : "none");
		};
		remeasure.current = measure;
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(trail);
		observer.observe(path);
		return () => observer.disconnect();
	}, []);
	useLayoutEffect(() => {
		if (fold === "folded") remeasure.current?.();
	}, [fold]);
	const folded = fold !== "whole";
	const crumbs = parents.map(({ workspace, kind, name }) => ({
		workspace,
		label: names.place(kind, name),
		Icon: kind === Pi.name ? undefined : icon(kind),
		href: links.href({ kind: "workspace", workspace }, SETTINGS),
	}));
	return (
		<span className={styles.parents} data-fold={fold}>
			<span className={styles.fullPath} ref={full} data-folded={folded ? "" : undefined}>
				{crumbs.map(({ workspace, label, Icon, href }) => (
					<Fragment key={workspace}>
						<a className={styles.crumb} data-things-ancestor={folded ? undefined : workspace} href={href}>
							{Icon === undefined ? null : <Icon />}
							{label}
						</a>
						<ChevronRightIcon />
					</Fragment>
				))}
			</span>
			{fold === "folded" ? (
				<span className={styles.menu} ref={menu}>
					<Menu.Root popup={popup}>
						<Menu.Trigger
							render={
								<IconButton
									aria-label={t("settingsPath")}
									className={styles.overflow}
									data-things-settings-more=""
									hierarchy="tertiary"
								/>
							}
						>
							<MoreHorizIcon />
						</Menu.Trigger>
						<Menu.Portal>
							<Menu.Positioner align="start">
								<Menu.Popup>
									{crumbs.map(({ workspace, label, Icon, href }) => (
										<Menu.LinkItem
											key={workspace}
											closeOnClick
											data-things-ancestor={workspace}
											href={href}
											icon={Icon === undefined ? undefined : <Icon />}
										>
											{label}
										</Menu.LinkItem>
									))}
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
						<ChevronRightIcon />
					</Menu.Root>
				</span>
			) : null}
		</span>
	);
}
