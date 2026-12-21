// The rail's foot (target §20, "The rail"; on a phone the drawer's foot): what it shows, gathered into a plain model
// (`RailFootModel`), drawn by the `RailFootView` token (the built-in `rail-foot-view.tsx`, or a plugin's replacement).
// The gear opens Pi's Settings face, whose You group leads to the person's settings, and closes Global settings while
// they show; Inbox is the frame's (`rail-inbox.tsx`), left to the host's menu in the shared phone bar; the things switch
// is the rail model's.

import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useLinks, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useSharedPhoneBar } from "@earendil-works/pi-roam/v1/web/chrome";
import { useMemo } from "react";
import { RailFootView } from "./contract.web.ts";
import { useRailInbox } from "./rail-inbox.tsx";
import type { RailThings } from "./rail-model.ts";

/**
 * Where the foot is drawn: the desktop's sidebar, `collapsed` or not (a foot of its own collapses it with Elanor's
 * `Sidebar.Trigger`, as the built-in does); or the phone's drawer, which `close`s.
 */
export type RailFootFrame =
	| { readonly kind: "sidebar"; readonly collapsed: boolean }
	| { readonly kind: "drawer"; readonly close: () => void };

/** What the rail's foot shows: the model `RailFootView` draws, its actions included. */
export type RailFootModel = {
	readonly frame: RailFootFrame;
	/**
	 * Pi's Settings, `pressed` while Global settings show: `toggle` opens them, or closes them while pressed (closing the
	 * drawer first); `undefined` for a reader not present at Pi.
	 */
	readonly settings: { readonly pressed: boolean; readonly toggle: () => void } | undefined;
	/**
	 * The Inbox, `pressed` while it shows: `toggle` opens it, or closes it while pressed (closing the drawer first);
	 * `label` names it with its count of waiting requests, `tip` without; `waiting` while any wait. `undefined` for a
	 * reader who isn't a person and in the shared phone bar, whose menu has it.
	 */
	readonly inbox:
		| {
				readonly pressed: boolean;
				readonly toggle: () => void;
				readonly label: string;
				readonly tip: string;
				readonly waiting: boolean;
		  }
		| undefined;
	/** The rail's things switch: which things it shows (`RailThings`), and `show` to change it. */
	readonly things: { readonly shown: RailThings; readonly show: (things: RailThings) => void };
};

/** What the frame gives the foot: where it is drawn, the Global settings' Close and the rail model's things switch. */
export type RailFootProps = {
	readonly frame: RailFootFrame;
	/** Close of Global settings, only while they show. */
	readonly closeGlobal: (() => void) | undefined;
	readonly shown: RailThings;
	readonly show: (things: RailThings) => void;
};

/** The foot: its model gathered, drawn by `RailFootView` (see the file's head). */
export function RailFoot({ frame, closeGlobal, shown, show }: RailFootProps) {
	const links = useLinks();
	// Pi: the page's one hold (the chrome holds it for the page's life).
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const info = pi.kind === "ready" ? pi.held.data.info : undefined;
	const railInbox = useRailInbox();
	const shared = useSharedPhoneBar();
	const model = useMemo((): RailFootModel => {
		const settings =
			info?.present === true
				? {
						pressed: closeGlobal !== undefined,
						toggle: () => {
							if (closeGlobal === undefined)
								return links.open({ kind: "workspace", workspace: info.workspace }, SETTINGS_FACE);
							// Opening takes the drawer's history entry. Close replaces the page under it instead.
							if (frame.kind === "drawer") frame.close();
							closeGlobal();
						},
					}
				: undefined;
		const inbox =
			railInbox === undefined || (railInbox.narrow && shared)
				? undefined
				: {
						pressed: railInbox.close !== undefined,
						toggle: () => {
							const { close } = railInbox;
							if (close === undefined) return railInbox.open();
							if (frame.kind === "drawer") frame.close();
							close();
						},
						label: railInbox.label,
						tip: railInbox.name,
						waiting: railInbox.badge !== undefined,
					};
		return { frame, settings, inbox, things: { shown, show } };
	}, [frame, info, closeGlobal, links, railInbox, shared, shown, show]);
	return <RailFootView model={model} />;
}

/** What the foot reads of Pi. */
const INFO = ["info"] as const;

const SETTINGS_FACE = { kind: "settings" } as const;
