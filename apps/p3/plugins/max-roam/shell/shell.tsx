// The page's frame, ported from p2 Elanor's plugins/web-shell/web.tsx as a presentational component: the sidebar (Pi's
// symbol, the collapse button, the sessions list, Settings at its foot) and the main area (`children`).
// PORT: all p2 data and routing (useRoute/navigate, Slots, RouteOverride, setParkedRoute, the settings overlay) is
// replaced by props (shell/data.ts's `ShellData`) and `children`; the sidebar's collapse and width are page-local
// (localStorage), kept as in p2 Elanor.
// PORT: p2 Elanor's narrow-screen swipe navigation (useSwipeForward/useSwipeBack, the parked screen,
// `pictureOf`/`crossFade`, the `.peek` button) is dropped: it hangs off p2 Elanor's routes and parked-route store,
// which are data wiring. Narrow, the main area simply covers the list, as p2 Elanor draws a non-home screen; bringing
// the list back needs wiring beyond `ShellData`.
// PORT: the "background:<name>" slots (`SlotList`) and the settings sheet content are not ported; only the Settings
// button remains, wired to `onSettings` (absent: not shown).

import { Layout, Separator, Sidebar, SideNavigation } from "@earendil-works/elanor-react";
import { DockToRightIcon, SettingsIcon } from "@earendil-works/p3/v1/web";
import {
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { IconButton } from "../ui/index.ts";
import type { ShellData } from "./data.ts";
import { SessionsSidebar } from "./sessions.tsx";
import styles from "./shell.module.css";

/** Elanor's medium breakpoint (`semantic.dimension.breakpoint.medium`): asides sit beside the main area from here. */
const WIDE = "(min-width: 64rem)";

function useWide(): boolean {
	return useSyncExternalStore(
		(change) => {
			const query = matchMedia(WIDE);
			query.addEventListener("change", change);
			return () => query.removeEventListener("change", change);
		},
		() => matchMedia(WIDE).matches,
	);
}

/**
 * Pi's symbol (Elanor's brand files: `pi-logo-on-light.svg`, the same artwork on dark), as supplied: not recoloured.
 * It names the app at the sidebar's top.
 */
function PiLogo() {
	return (
		<svg className={styles.logo} viewBox="0 0 560 560" role="img" aria-label="Pi">
			<path fill="#f1be58" d="M560 560H420V280H560V560Z" />
			<path fill="#f08f88" d="M420 0V280H280V140H0V0H420Z" />
			<path fill="#4d9abf" d="M140 560H0V140H140V280H280V420H140V560Z" />
		</svg>
	);
}

/**
 * The sidebar's regions: Pi's symbol and the button that closes the sidebar (`onToggle`; on a desktop it opens it
 * again from the rail, `collapsed`), in one line, centred on each other; below them the list, not in the rail.
 */
function SidebarRegions({
	data,
	collapsed,
	onToggle,
}: {
	data: ShellData;
	collapsed: boolean;
	onToggle: (() => void) | undefined;
}) {
	return (
		<>
			<Sidebar.Header>
				<div className={styles.header}>
					<PiLogo />
					{onToggle && (
						<IconButton
							size="medium"
							className={styles.toggle}
							aria-label={collapsed ? "Open the sidebar" : "Close the sidebar"}
							aria-expanded={!collapsed}
							onClick={onToggle}
						>
							<DockToRightIcon />
						</IconButton>
					)}
				</div>
			</Sidebar.Header>
			{/* Closed, the list is not shown (it stays drawn, unseen and inert). */}
			<Sidebar.Content className={styles.list} inert={collapsed} aria-hidden={collapsed || undefined}>
				<SessionsSidebar {...data} />
			</Sidebar.Content>
			{/* Settings, at the sidebar's foot whatever the list's length, set off by a line; in the rail its icon. */}
			{data.onSettings && (
				<Sidebar.Footer>
					<Separator />
					<SideNavigation.Root aria-label="App" variant={collapsed ? "compact" : "default"}>
						<SideNavigation.List>
							<SideNavigation.Item>
								<SideNavigation.Link
									href="#"
									iconStart={<SettingsIcon />}
									onClick={(event) => {
										event.preventDefault();
										data.onSettings?.();
									}}
								>
									Settings
								</SideNavigation.Link>
							</SideNavigation.Item>
						</SideNavigation.List>
					</SideNavigation.Root>
				</Sidebar.Footer>
			)}
		</>
	);
}

/** Whether the sidebar is closed to its rail on a desktop, as the reader left it in this browser. */
const COLLAPSED = "max-roam.sidebar-collapsed";

function keptCollapsed(): boolean {
	try {
		return localStorage.getItem(COLLAPSED) === "1";
	} catch {
		return false;
	}
}

/** The sidebar's width on a desktop (px): as the reader left it, between these. */
const SIDEBAR = { least: 200, most: 480, key: "max-roam.sidebar-width" };

function keptWidth(): number | undefined {
	try {
		const kept = Number(localStorage.getItem(SIDEBAR.key));
		return kept >= SIDEBAR.least && kept <= SIDEBAR.most ? kept : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The line at the sidebar's end, dragged to make it wider or narrower (a double press: back to its own width). With
 * the keyboard, the arrows move it. The width is kept in this browser.
 */
function SidebarSash({ width, onWidth }: { width: number | undefined; onWidth: (next: number | undefined) => void }) {
	const [moving, setMoving] = useState(false);
	const press = (event: PointerEvent<HTMLDivElement>): void => {
		if (event.button !== 0) return;
		event.preventDefault();
		const target = event.currentTarget;
		const sidebar = target.parentElement;
		if (!sidebar) return;
		target.setPointerCapture(event.pointerId);
		const start = event.clientX;
		const from = sidebar.getBoundingClientRect().width;
		let frame = 0;
		setMoving(true);
		const moved = (move: globalThis.PointerEvent): void => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() =>
				onWidth(Math.round(Math.min(Math.max(from + move.clientX - start, SIDEBAR.least), SIDEBAR.most))),
			);
		};
		const up = (): void => {
			cancelAnimationFrame(frame);
			setMoving(false);
			target.removeEventListener("pointermove", moved);
			target.removeEventListener("pointerup", up);
			target.removeEventListener("pointercancel", up);
		};
		target.addEventListener("pointermove", moved);
		target.addEventListener("pointerup", up);
		target.addEventListener("pointercancel", up);
	};
	const key = (event: KeyboardEvent<HTMLDivElement>): void => {
		if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
		event.preventDefault();
		const from = width ?? event.currentTarget.parentElement?.getBoundingClientRect().width ?? SIDEBAR.least;
		const step = event.key === "ArrowRight" ? 16 : -16;
		onWidth(Math.min(Math.max(from + step, SIDEBAR.least), SIDEBAR.most));
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: a separator that is moved is a focusable `role="separator"`.
		<div
			className={styles.sash}
			data-moving={moving || undefined}
			role="separator"
			tabIndex={0}
			aria-orientation="vertical"
			aria-valuenow={width}
			aria-valuemin={SIDEBAR.least}
			aria-valuemax={SIDEBAR.most}
			aria-label="Resize the sidebar"
			onPointerDown={press}
			onDoubleClick={() => onWidth(undefined)}
			onKeyDown={key}
		/>
	);
}

/** The whole frame: the sidebar and, beside it, the main area (`children`). It fills its container. */
export function Shell({ data, children }: { data: ShellData; children?: ReactNode }) {
	const wide = useWide();
	const [width, setWidth] = useState(keptWidth);
	const resize = (next: number | undefined): void => {
		setWidth(next);
		try {
			if (next === undefined) localStorage.removeItem(SIDEBAR.key);
			else localStorage.setItem(SIDEBAR.key, String(next));
		} catch {
			// Not kept: the width holds for this page.
		}
	};
	const sidebar = useRef<HTMLDivElement>(null);
	// The sidebar's close button: on a desktop it closes to a rail and opens again (kept in this browser).
	const [collapsedPreference, setCollapsed] = useState(keptCollapsed);
	const collapsed = wide && collapsedPreference;
	// PORT: narrow, the main area covers the list (p2 Elanor's non-home state); p2 Elanor's swipes and parked screen are
	// wiring.
	const beneath = !wide;
	const toggle = wide
		? () => {
				setCollapsed(!collapsedPreference);
				try {
					localStorage.setItem(COLLAPSED, collapsedPreference ? "0" : "1");
				} catch {
					// Not kept: it holds for this page.
				}
			}
		: undefined;
	return (
		<Layout.Root className={styles.root}>
			<Layout.Body className={styles.body}>
				<Sidebar.Root
					ref={sidebar}
					className={styles.sidebar}
					style={wide && width && !collapsed ? ({ "--sidebar-width": `${width}px` } as CSSProperties) : undefined}
					collapsed={collapsed}
					data-beneath={beneath ? "" : undefined}
					aria-hidden={beneath || undefined}
					inert={beneath}
					render={<Layout.Aside aria-label="Sessions" />}
				>
					<SidebarRegions data={data} collapsed={collapsed} onToggle={toggle} />
					{wide && !collapsed && <SidebarSash width={width} onWidth={resize} />}
				</Sidebar.Root>
				<Layout.Main className={styles.main}>
					{/* A screen of the main area has the whole area, to its edges; it pads itself. */}
					<div className={styles.screen}>{children}</div>
				</Layout.Main>
			</Layout.Body>
		</Layout.Root>
	);
}
