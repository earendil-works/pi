// An act is a panel beside the map on desktop. On phones Elanor owns the modal surface, Pi's sheet owns Back.
// A stand-alone act opens on mount. Home can change acts inside one opening (Models → Session defaults → Models).

import { Drawer, IconButton } from "@earendil-works/elanor-react";
import { ExpandLessIcon, ExpandMoreIcon, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { CommandScopeProvider, useDialog, useOverlayCommandScope } from "@earendil-works/pi-roam/v1/web/kit";
import { Fragment, type ReactElement, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./act.module.css";
import { messages } from "./messages.ts";
import { EASE_OUT, M, reducedMotion, rise } from "./motion.ts";

/**
 * The keyboard handling of a phone drawer with fields; none on Android (ERNDL-1987, until Base UI 1.10): the page resizes
 * with the keyboard there, which the provider misses, so it refocused a held field and closed its Paste menu.
 */
const DrawerKeyboard = /Android/.test(navigator.userAgent) ? Fragment : Drawer.VirtualKeyboardProvider;

/** The act's head: its mini square (the thing's look), its title and where the thing lives. */
export type ActHead = { readonly mini: ReactNode; readonly title: string; readonly meta: string | undefined };

/** A content-sized drawer (fit or modal), an expandable provider list (sizes), or an in-page panel (inline). */
export type SheetKind = "fit" | "sizes" | "modal" | "inline";

/** What the act takes (see `Act`). */
export type ActProps = {
	readonly name: string;
	readonly head: ActHead;
	readonly sheet: SheetKind;
	/** Escape on desktop, or the end of a stand-alone drawer on a phone. */
	readonly onClose?: () => void;
	readonly children: ReactNode;
};

/** Home owns the opening: the entrance, tiles and provider landing can all open or close it. */
export type ActDrawer = {
	readonly open: boolean;
	readonly onOpenChange: (open: boolean) => void;
	readonly trigger?: ReactElement;
};

/** The act (see the file's head). */
export function Act({ drawer, ...props }: ActProps & { readonly drawer?: ActDrawer }) {
	const narrow = useNarrowViewport();
	if (!narrow || props.sheet === "inline") return <ActPanel {...props} />;
	if (drawer === undefined) return <StandaloneAct {...props} />;
	return <HomeDrawer {...props} drawer={drawer} />;
}

/** The act beside the map. */
function ActPanel({ name, head, sheet, onClose, children }: ActProps) {
	const panel = useRef<HTMLElement>(null);
	useEscape(onClose);
	const shown = useRef<string | undefined>(undefined);
	useLayoutEffect(() => {
		const element = panel.current;
		if (element === null) return;
		const before = shown.current;
		shown.current = name;
		if (before === name) return;
		// A new act takes the panel back from the last one's exit (it sank, its end filling forwards).
		for (const animation of element.getAnimations()) animation.cancel();
		// An inline act is there from the start (the returning Home's, drawn as the page opens); it rises as it changes.
		if (before === undefined && sheet === "inline") return;
		if (before === undefined) enterFromSide(element);
		else void rise(element, { y: 6, duration: sheet === "inline" ? 350 : M.actIn });
	}, [name, sheet]);
	return (
		<section aria-labelledby="home-act-title" className={styles.act} data-act={name} data-act-panel="" ref={panel}>
			<Head head={head} />
			{children}
		</section>
	);
}

/**
 * Escape calls `onClose` (none: nothing), unless a dialog opened over the act takes it (the add dialog of All model
 * providers closes itself on Escape).
 */
function useEscape(onClose: (() => void) | undefined): void {
	const close = useRef(onClose);
	close.current = onClose;
	const closes = onClose !== undefined;
	useEffect(() => {
		if (!closes) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]") !== null)
				return;
			close.current?.();
		};
		addEventListener("keydown", onKey);
		return () => removeEventListener("keydown", onKey);
	}, [closes]);
}

/**
 * The act's first arrival: from the side, after `delay` (by default the map's making room; none with reduced motion,
 * a fade in place).
 */
export function enterFromSide(element: HTMLElement, delay: number = M.actInDelay): Animation {
	const reduced = reducedMotion();
	return element.animate(
		reduced
			? [{ opacity: 0 }, { opacity: 1 }]
			: [
					{ opacity: 0, transform: "translateX(16px)", filter: "blur(4px)" },
					{ opacity: 1, transform: "none", filter: "blur(0px)" },
				],
		{ duration: reduced ? M.fade : M.actIn, delay: reduced ? 0 : delay, easing: EASE_OUT, fill: "backwards" },
	);
}

/** The act's head row (the panel's; a sheet draws its own). */
function Head({ head }: { readonly head: ActHead }) {
	return (
		<div className={styles.head} data-act-head="">
			<span aria-hidden="true" className={styles.miniBox} data-act-mini="">
				{head.mini}
			</span>
			<h2 className={styles.title} id="home-act-title">
				{head.title}
			</h2>
			{head.meta === undefined ? null : <span className={styles.meta}>{head.meta}</span>}
		</div>
	);
}

function StandaloneAct(props: ActProps) {
	const { sheet, open } = useDialog(() => props.onClose?.());
	return <HomeDrawer {...props} drawer={{ open, onOpenChange: () => sheet.close() }} />;
}

function HomeDrawer({ drawer, ...props }: ActProps & { readonly drawer: ActDrawer }) {
	return (
		<Drawer.Root open={drawer.open} onOpenChange={drawer.onOpenChange}>
			{drawer.trigger === undefined ? null : <Drawer.Trigger render={drawer.trigger} />}
			<DrawerKeyboard>
				<Drawer.Portal>
					<Drawer.Backdrop data-act-backdrop="" />
					<Drawer.Viewport className={styles.viewport}>
						<ActPopup {...props} />
					</Drawer.Viewport>
				</Drawer.Portal>
			</DrawerKeyboard>
		</Drawer.Root>
	);
}

/** Only an open drawer holds a command scope. Keep its header in place as the rows scroll or change. */
function ActPopup({ name, head, sheet, children }: ActProps) {
	const { t } = useMessages(messages);
	const scope = useOverlayCommandScope();
	// Short phones start with the featured cards in view. All rows scroll into reach at either size.
	const [expanded, setExpanded] = useState(() => matchMedia("(min-height: 48rem)").matches);
	const title = useRef<HTMLHeadingElement>(null);
	const previous = useRef(name);
	useLayoutEffect(() => {
		// Elanor handles focus on open and close. When a row replaces the contents, announce the new title.
		if (previous.current !== name) title.current?.focus();
		previous.current = name;
	}, [name]);
	return (
		<Drawer.Popup className={styles.sheet} data-act={name} data-act-sheet="" ref={scope.ref}>
			<CommandScopeProvider scope={scope}>
				<div className={styles.sheetHead} data-act-head="">
					<span aria-hidden="true" className={styles.miniBox} data-act-mini="">
						{head.mini}
					</span>
					<Drawer.Title className={styles.title} ref={title} tabIndex={-1}>
						{head.title}
					</Drawer.Title>
					{sheet === "sizes" ? (
						<IconButton
							aria-label={expanded ? t("showFewerProviders") : t("showAllProviders")}
							className={styles.action}
							density="default"
							hierarchy="tertiary"
							onClick={() => setExpanded(!expanded)}
						>
							{expanded ? <ExpandMoreIcon /> : <ExpandLessIcon />}
						</IconButton>
					) : null}
				</div>
				<div
					className={styles.sheetBody}
					data-featured={sheet === "sizes" && !expanded ? "" : undefined}
					key={name}
				>
					{children}
				</div>
			</CommandScopeProvider>
		</Drawer.Popup>
	);
}
