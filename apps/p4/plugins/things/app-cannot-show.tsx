// What an app renders in its main area for a place it can't show (target §21, "An app that can't show a place";
// `AppCannotShow`, `/v1/web`): "<App> can't show <place>.", then Open with its default (the target's own view by the
// order, the address naming it with `?view=`, or its Settings face where the order ends there; a replace, so the screen
// that couldn't show it is no Back step) and the other apps as tiles (`AppTiles`: the path kept with that app, a push).
// "Its default" is the target's own view, never the address without `?app=`: there the path's Opens with may name the
// same app again. The place's name is its path rows' (`useLocate`: the `Locate` the page holds already), under the
// rule that names a reader's own path. Elanor's `EmptyState`; 48 px targets below 48rem of the viewport.

import { Button, EmptyState, Text } from "@earendil-works/elanor-react";
import type { ViewId } from "@earendil-works/p4/v1";
import {
	Apps,
	type Destination,
	type Target,
	useLinks,
	useLocate,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { AppTiles } from "@earendil-works/p4/v1/web/chrome";
import { useViewOrder, type ViewPick } from "@earendil-works/p4/v1/web/kit";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";

/** "<App> can't show <place>." for `target`, app `app` drawing the page, with the ways on (see the file's head). */
export function AppCannotShowView({ target, app }: { readonly target: Target; readonly app: ViewId }) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const names = useNames();
	const touch = useNarrowViewport() ? styles.touch : undefined;
	const located = useLocate(target);
	const title = useRegistry(Apps)?.byId.get(app)?.value.title;
	const pick = useViewOrder(target, { where: "page" });
	const links = useLinks();
	if (located.kind !== "ready") return null;
	// A ready path holds Pi's row at least.
	const last = located.path.at(-1)!;
	const place = located.placement === "workspace" ? names.place(last.kind, last.name) : located.row.name;
	const fallback = defaultOf(target, pick);
	return (
		<EmptyState.Root data-things-app-cannot-show={app}>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={2}>
						{t("appCannotShow", title === undefined ? app : text(title), place)}
					</EmptyState.Title>
				</EmptyState.Copy>
				{fallback === undefined ? null : (
					<EmptyState.Actions>
						<Button
							className={touch}
							data-things-open-default=""
							disabled={fallback === LOADING}
							hierarchy="primary"
							onClick={() => {
								if (fallback !== LOADING) links.replace(target, fallback);
							}}
						>
							{t("openDefault")}
						</Button>
					</EmptyState.Actions>
				)}
			</EmptyState.Body>
			<Text render={<p />}>{t("orOpenIn")}</Text>
			<AppTiles />
		</EmptyState.Root>
	);
}

/** The order is still deciding: the button shows, disabled. */
const LOADING = Symbol("loading");

/**
 * Where `target`'s own view by the order goes (its view, `?view=`; its Settings face where the order ends there, a
 * workspace or a thing); loading while the order decides; none where it shows nothing (denied, no view).
 */
function defaultOf(target: Target, pick: ViewPick): Destination | typeof LOADING | undefined {
	switch (pick.kind) {
		case "loading":
			return LOADING;
		case "view":
			return { kind: "view", view: pick.shown.entry.id };
		case "settings":
			return target.kind === "workspace" || target.kind === "thing" ? SETTINGS : undefined;
		case "unavailable":
		case "failed":
		case "none":
			return undefined;
	}
}

const SETTINGS = { kind: "settings" } as const;
