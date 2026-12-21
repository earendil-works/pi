// The pane layout below 48rem of the viewport (`PaneLayout`): one pane at a time under a row of Elanor chips, one per
// open pane in the tree's order (a new one with its dot), the shown one marked and scrolled into view; a tap on a chip
// shows its pane (a focus change by its tab, `by: "tab"`: the host pushes it), a double tap on a pending pane's chip
// (its title in italics) keeps it (the edit `keep`), its remove button closes it; after the chips, the host's end for
// the shown pane's group (`groupEnd`: a "+" adding a view there); the shown pane's header sits under the chips; a swipe
// sideways on the pane goes to the neighbour, as its chip does (each hands the host the tab shown as an edit,
// `activate`). A pane not shown is unmounted, but one the host keeps mounted (`Pane.keepMounted`): its body stays,
// hidden, in the panes' order, so its view keeps its state (an iframe its document). Panes the host doesn't list have
// no chip. A press in the shown pane focuses nothing: the pane shown is the focused one, or the host focuses none of
// the tree's. A swipe belongs to the innermost layout under the finger: one starting inside a nested layout, or on an
// element taking its touches itself (a canvas), is never this layout's. The same tree as the split form: a pane opened
// here shows in its group on a wider screen.

import { Chip } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	CommandScopeProvider,
	useDefaultCommandScope,
	useKeyedCommandScopes,
} from "@earendil-works/pi-roam/v1/web/kit";
import {
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { type PaneLayoutProps, PaneTabMenu } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./pane-chips.module.css";
import { SelectAllCommand } from "./pane-commands.tsx";
import { PaneShown } from "./pane-shown.ts";
import { Unseen, UnseenLabel } from "./tab-menu.tsx";
import { groupOf, groupsOf, type PaneId, panesOf } from "./tree.ts";

/** The phone's form of the layout, `root` being the layout's root element (its swipes' scope). */
export function PaneChips(props: PaneLayoutProps & { readonly root: RefObject<HTMLDivElement | null> }) {
	const { t } = useMessages(messages);
	const byId = new Map(props.panes.map((pane) => [pane.pane, pane]));
	const open = panesOf(props.tree).flatMap((pane) => byId.get(pane) ?? []);
	const firstActive = groupsOf(props.tree).find((group) => group.active !== null && byId.has(group.active))?.active;
	const pending = new Set(groupsOf(props.tree).flatMap((group) => group.pending ?? []));
	const shown =
		open.find((pane) => pane.pane === props.focused) ?? open.find((pane) => pane.pane === firstActive) ?? open[0];
	const index = shown === undefined ? -1 : open.indexOf(shown);
	const chips = useRef<HTMLDivElement>(null);
	const shownPane = shown?.pane;
	// The shown pane's command scope, its header's and its content's alike.
	const scopeOf = useKeyedCommandScopes(
		"pane",
		open.map((pane) => pane.pane),
	);
	// The pane shown is where a press with nothing focused inside the layout goes.
	useDefaultCommandScope(shownPane === undefined ? undefined : scopeOf(shownPane));
	// The shown pane's body, marked as its scope's, and what Select all looks in.
	const [shownBody, setShownBody] = useState<HTMLElement | null>(null);
	const bodyRef = useCallback(
		(element: HTMLElement | null) => {
			setShownBody(element);
			return shownPane === undefined ? undefined : scopeOf(shownPane).ref(element);
		},
		[shownPane, scopeOf],
	);
	useEffect(() => {
		if (shownPane !== undefined)
			chips.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [shownPane]);
	const go = (pane: PaneId) => {
		if (pane === shownPane) return;
		props.onChange({ kind: "activate", pane });
		props.onFocus(pane, { by: "tab" });
	};
	const swipe = useSwipe(props.root, (direction) => {
		const neighbour = open[index + (direction === "next" ? 1 : -1)];
		if (neighbour !== undefined) go(neighbour.pane);
	});
	const group = shownPane === undefined ? undefined : groupOf(props.tree, shownPane)?.paneGroup;
	const end = group === undefined ? undefined : props.groupEnd?.(group);
	return (
		<div className={styles.form}>
			<div className={styles.row}>
				<div className={styles.chips} data-pane-chips="" ref={chips} role="tablist" aria-label={t("tabs")}>
					{open.map((pane) => (
						<Chip.Root
							className={pending.has(pane.pane) ? styles.pending : undefined}
							data-active={pane === shown ? "" : undefined}
							data-pane-chip={pane.pane}
							data-pane-pending={pending.has(pane.pane) ? "" : undefined}
							key={pane.pane}
							variant={pane === shown ? "soft" : "outline"}
						>
							<Chip.Label
								render={
									<button
										aria-selected={pane === shown}
										onClick={() => go(pane.pane)}
										onDoubleClick={() => {
											if (pending.has(pane.pane)) props.onChange({ kind: "keep", pane: pane.pane });
										}}
										role="tab"
										type="button"
									/>
								}
							>
								{pane.title}
								<UnseenLabel pane={pane} />
							</Chip.Label>
							<Unseen pane={pane} />
							{pane.closable ? (
								<Chip.Remove
									aria-label={t("close", pane.title)}
									data-pane-close={pane.pane}
									onClick={() => props.onClose([pane.pane])}
								/>
							) : null}
						</Chip.Root>
					))}
				</div>
				{end === undefined || end === null ? null : (
					<span className={styles.end} data-pane-group-end="">
						{end}
					</span>
				)}
				{shown && <PaneTabMenu tabs={open} shown={shown.pane} onShow={go} onClose={props.onClose} />}
			</div>
			{shown?.header === undefined ? null : (
				// Keyed by its pane, as the body (apart from its key): another pane's header is another mount.
				<div
					className={styles.header}
					data-pane-header={shown.pane}
					key={`header ${shown.pane}`}
					ref={scopeOf(shown.pane).ref}
				>
					<CommandScopeProvider scope={scopeOf(shown.pane)}>{shown.header}</CommandScopeProvider>
				</div>
			)}
			{open.map((pane) =>
				pane === shown ? (
					// Keyed by its pane: another pane's body is another mount, and a kept one's the same mount shown again.
					<div
						className={styles.body}
						data-pane={pane.pane}
						data-pane-body=""
						key={pane.pane}
						onPointerCancel={swipe.cancel}
						onPointerDown={swipe.down}
						onPointerUp={swipe.up}
						ref={bodyRef}
					>
						<CommandScopeProvider scope={scopeOf(pane.pane)}>
							<PaneShown value={true}>{pane.content}</PaneShown>
							{shownBody === null ? null : <SelectAllCommand pane={shownBody} />}
						</CommandScopeProvider>
					</div>
				) : pane.keepMounted === true ? (
					// Kept mounted, hidden; a class of its own, so the chrome's scroll keeping counts only the shown body's place.
					<div className={styles.kept} data-pane-kept={pane.pane} key={pane.pane}>
						<CommandScopeProvider scope={scopeOf(pane.pane)}>
							<PaneShown value={false}>{pane.content}</PaneShown>
						</CommandScopeProvider>
					</div>
				) : null,
			)}
		</div>
	);
}

/** How far (px) a finger moves sideways, more than it moves up or down, for a swipe. */
const SWIPE = 60;

/**
 * A swipe on this layout's pane: a touch or pen moving `SWIPE` px sideways (and clearly more than up or down) between
 * its down and its up calls `swiped` with `next` (leftwards) or `previous`. A gesture that starts inside a nested layout
 * (the innermost layout under the finger isn't `root`) or on an element taking its touches itself is not this
 * layout's; one the browser takes over (a scroll) is cancelled.
 */
function useSwipe(root: RefObject<HTMLDivElement | null>, swiped: (direction: "next" | "previous") => void) {
	const start = useRef<{ readonly id: number; readonly x: number; readonly y: number } | undefined>(undefined);
	return {
		down: (event: ReactPointerEvent<HTMLElement>) => {
			if (event.pointerType === "mouse" || !ownGesture(event.target, event.currentTarget, root.current)) return;
			start.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
		},
		up: (event: ReactPointerEvent<HTMLElement>) => {
			const from = start.current;
			start.current = undefined;
			if (from === undefined || from.id !== event.pointerId) return;
			const dx = event.clientX - from.x;
			const dy = event.clientY - from.y;
			if (Math.abs(dx) >= SWIPE && Math.abs(dx) > 1.5 * Math.abs(dy)) swiped(dx < 0 ? "next" : "previous");
		},
		cancel: () => {
			start.current = undefined;
		},
	};
}

/**
 * Whether a gesture from `target` is this layout's (`root`): no element from it up to the pane's body (`area`) is
 * another layout's root, or takes its touches itself (a touch action other than the pane's: a canvas one draws on,
 * `none`; a code block scrolled sideways, `pan-x`).
 */
function ownGesture(target: EventTarget, area: Element, root: Element | null): boolean {
	const element = target instanceof Element ? target : null;
	if (element?.closest("[data-pane-layout]") !== root) return false;
	for (let at: Element | null = element; at !== null && at !== area; at = at.parentElement) {
		if (getComputedStyle(at).touchAction !== PANE_TOUCH) return false;
	}
	return true;
}

/** The touch action the layout gives every element of a pane: up and down scroll, pinches zoom, sideways swipes. */
const PANE_TOUCH = "pan-y pinch-zoom";
