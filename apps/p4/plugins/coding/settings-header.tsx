// The Settings title: a path through the places the reader can visit, then the editable name of the current target.
// The path is the app's own, so neither the links nor their overflow menu need a hold per ancestor.

import { IconButton, Menu } from "@earendil-works/elanor-react";
import { type PathRow, Pi } from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	CloseIcon,
	locatedThing,
	MoreHorizIcon,
	type SettingsTarget,
	ThingTitle,
	useKindIcon,
	useLinks,
	useLocate,
	useMessages,
	useNames,
	usePopup,
	WorkspaceTitle,
} from "@earendil-works/p4/v1/web";
import { TitleBarTitle } from "@earendil-works/p4/v1/web/chrome";
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import styles from "./coding.module.css";
import { BarActions } from "./main-header.tsx";
import { messages } from "./messages.ts";

/** A Settings screen's path and its exit, independent of how deep the reader has gone. */
export function SettingsHeader({
	target,
	path,
	close,
}: {
	readonly target: SettingsTarget;
	readonly path: readonly PathRow[];
	readonly close: () => void;
}) {
	const { t } = useMessages(messages);
	const row = locatedThing(useLocate(target.kind === "thing" ? target : undefined));
	const kind = target.kind === "thing" ? row?.kind : path.at(-1)?.kind;
	const icon = useKindIcon();
	const Icon = kind === undefined || kind === Pi.name ? undefined : icon(kind);
	const parents = (target.kind === "thing" ? path : path.slice(0, -1)).filter((place) => place.present);
	return (
		<>
			<TitleBarTitle
				title={
					<span className={styles.trail} data-coding-settings-path="">
						<span>{t("settings")}</span>
						<ChevronRightIcon />
						{parents.length === 0 ? null : <Ancestors parents={parents} />}
						{Icon === undefined ? null : (
							<span className={styles.titleMark}>
								<Icon />
							</span>
						)}
						<span aria-current="page" className={styles.titleName}>
							{target.kind === "thing" ? (
								<ThingTitle thing={target.thing} workspace={target.workspace} />
							) : (
								<WorkspaceTitle workspace={target.workspace} />
							)}
						</span>
					</span>
				}
			/>
			<BarActions>
				<IconButton
					aria-label={t("closeView", t("settings"))}
					className={styles.gear}
					data-coding-settings-close=""
					hierarchy="tertiary"
					onClick={close}
				>
					<CloseIcon />
				</IconButton>
			</BarActions>
		</>
	);
}

function Ancestors({ parents }: { readonly parents: readonly PathRow[] }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const names = useNames();
	const icon = useKindIcon();
	const popup = usePopup();
	const full = useRef<HTMLSpanElement>(null);
	const [folded, setFolded] = useState(false);
	// The full path stays at its natural width even when folded. Measuring the menu instead would make it oscillate.
	useLayoutEffect(() => {
		const path = full.current!;
		const trail = path.parentElement!.parentElement!;
		// Reserve half the title for Settings and the current name.
		const measure = () => setFolded(path.offsetWidth > trail.clientWidth / 2);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(trail);
		observer.observe(path);
		return () => observer.disconnect();
	}, []);
	const crumbs = parents.map(({ workspace, kind, name }) => ({
		workspace,
		label: names.place(kind, name),
		Icon: kind === Pi.name ? undefined : icon(kind),
		href: links.href({ kind: "workspace", workspace }, { kind: "settings" }),
	}));
	return (
		<span className={styles.parents}>
			<span className={styles.fullPath} ref={full} data-folded={folded ? "" : undefined}>
				{crumbs.map(({ workspace, label, Icon, href }) => (
					<Fragment key={workspace}>
						<a className={styles.crumb} data-coding-ancestor={folded ? undefined : workspace} href={href}>
							{Icon === undefined ? null : <Icon />}
							{label}
						</a>
						<ChevronRightIcon />
					</Fragment>
				))}
			</span>
			{folded ? (
				<Menu.Root {...popup}>
					<Menu.Trigger
						render={
							<IconButton
								aria-label={t("settingsPath")}
								className={styles.overflow}
								data-coding-settings-more=""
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
										data-coding-ancestor={workspace}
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
			) : null}
		</span>
	);
}
