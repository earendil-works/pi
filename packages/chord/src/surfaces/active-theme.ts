// The active theme of a client (slice 11 §4b): the `Themes` registry on the client's host (served there by the kit),
// the user's `ThemeChoice` (held on the server; until it binds, or when the app serves none, the first theme of each
// mode) and the client's mode, combined; each change calls the client's writer (CSS variables on a page, the colour
// lookup in a terminal).

import { type Context, withAbortSignal } from "../context/index.ts";
import type { Principal } from "../data/index.ts";
import type { Host } from "../host/index.ts";
import { followValue } from "../watch.ts";
import { ThemeChoice } from "./theme-choice.ts";
import { activeTheme, type Theme, type ThemePick, Themes } from "./themes.ts";

/** A client's active theme as it follows it: its mode can change (a page's colour scheme), and it ends. */
export type ThemeFollower = {
	/** The client's mode changed: the active theme is chosen again. */
	setMode(mode: Theme["mode"]): void;
	stop(): void;
};

/**
 * Follows the active theme on `host` for `mode`, calling `changed` with it at once (the fallback or the first of its
 * mode) and at every change of the registry, the user's pick or the mode that changes it, until `stop`.
 */
export async function followActiveTheme<P extends Principal>(
	host: Host<P>,
	mode: Theme["mode"],
	changed: (theme: Theme) => void,
	context: Context,
): Promise<ThemeFollower> {
	const abort = new AbortController();
	const ctx = withAbortSignal(abort.signal, context);
	let themes: readonly Theme[] = [];
	let pick: ThemePick = { dark: null, light: null };
	let current = mode;
	let shown: Theme | undefined;
	const update = (): void => {
		const theme = activeTheme(themes, pick, current);
		// Themes are the registry's values or a fallback constant: the same theme is the same object.
		if (theme === shown) return;
		shown = theme;
		changed(theme);
	};
	update();
	await followValue(
		await host.registry(Themes, ctx),
		(value) => {
			themes = value;
			update();
		},
		ctx,
	);
	const choice = host.hold(ThemeChoice, {}, ctx);
	followValue(
		choice.pick,
		(value) => {
			pick = value;
			update();
		},
		ctx,
	).catch(() => {
		// The hold ended (the follower stopped) before its first value.
	});
	return {
		setMode: (next) => {
			current = next;
			update();
		},
		stop: () => {
			abort.abort();
			choice.release();
		},
	};
}
