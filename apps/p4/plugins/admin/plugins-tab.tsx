// The owner's Plugins tab (target §21, "Super Admin", Plugins): the chrome's Plugins page (`PluginsPage`), the same
// list the Plugins chip opens elsewhere, for the owner only; anyone else sees "Not available" (the object admits only
// an owner, so nobody else holds it).

import { PluginsPage } from "@earendil-works/p4/v1/web";
import { useAdmin } from "./admin-context.ts";
import { NotAvailable } from "./not-available.tsx";

/** The Plugins tab: the owner's Plugins page. */
export function PluginsTab() {
	const { owner } = useAdmin();
	// Nothing while the person loads: an owner's cold load never shows "Not available" first.
	if (owner === undefined) return null;
	if (!owner) return <NotAvailable />;
	return <PluginsPage />;
}
