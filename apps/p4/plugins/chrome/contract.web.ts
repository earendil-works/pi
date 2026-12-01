// The chrome's web contract (`/v1/web`, target §18): the components it offers others, as tokens the base bundle
// carries; their implementations come with the chrome's web facet (`Components`). `WorkspaceSwitcher`: the person's
// topmost workspaces and Home, for an app's own bar. `TopBarSlot`: where the page's top view puts controls of its own
// into the top bar (on a phone, the View sheet's "This tab"; Super Admin's focused tab's View | Settings and View ▾).

import { defineComponent } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";

/**
 * The person's topmost workspaces and Home, each navigating to its own address; `current` names where the page is (the
 * topmost workspace above it, or Home).
 */
export const WorkspaceSwitcher = defineComponent<{ readonly current: string }>("chrome.workspace-switcher");

/**
 * Controls of the page's top view for the top bar: shown in the phone's View sheet, "This tab", while it is open;
 * nothing on a desktop (a view shows them itself there).
 */
export const TopBarSlot = defineComponent<{ readonly children: ReactNode }>("chrome.top-bar-slot");
