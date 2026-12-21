// What page tests of the plugins' commands read and do in the command menu (the commands plugin's, loaded among the
// stand-ins' built-ins): its rows by their titles, opening it with its key (Ctrl+K: a case sets the platform to
// Windows) until the page's holds listen, and picking a row once it is drawn. A case reads the rows through the menu's
// own marks (`data-command-menu`, `data-command-row`), as a person sees them. The commands plugin holds the Pi's keys
// file (`PiKeys`) on every page: a case serves it with `piKeysStandIn()`.

import assert from "node:assert/strict";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";

export { piKeysStandIn } from "./pi-keys-stand-in.ts";

/** The rows the open menu shows, each by its title, in order; none while it is closed. */
export function menuRows(): readonly string[] {
	return Array.from(document.querySelectorAll("[data-command-menu] [data-command-row]"), (row) =>
		String(row.getAttribute("data-command-row")),
	);
}

/**
 * Opens the menu with Ctrl+K from where the focus is, pressed again until it shows rows (the page's holds listen after
 * the page's start), and until it offers `title` when one is given (a handler mounted once its view's data arrived).
 */
export async function openMenu(page: PageStandIns, title?: string): Promise<void> {
	await waitFor(async () => {
		if (document.querySelector("[data-command-menu]") === null) await page.user.keyboard("{Control>}k{/Control}");
		assert.ok(menuRows().length > 0, "the menu's rows");
		if (title === undefined || menuRows().includes(title)) return;
		// The menu lists what was handled as it opened: closed (its key again) to open anew on the next try.
		const shown = menuRows().join(", ");
		await page.user.keyboard("{Control>}k{/Control}");
		assert.fail(`no ${title} in ${shown}`);
	});
}

/** Picks the row titled `title` once the menu draws it. */
export async function pickRow(page: PageStandIns, title: string): Promise<void> {
	const row = await waitFor(() => {
		const found = document.querySelector<HTMLElement>(`[data-command-menu] [data-command-row="${title}"]`);
		if (found === null) throw new Error(`no row ${title}: ${menuRows().join(", ")}`);
		return found;
	});
	await page.user.click(row);
}

/** Whether the menu is closed (asserted). */
export function menuClosed(): void {
	assert.ok(document.querySelector("[data-command-menu]") === null, "the menu closed");
}
