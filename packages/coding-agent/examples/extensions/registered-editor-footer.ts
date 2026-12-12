/**
 * Install an editor and footer before the first interactive frame (#12631).
 * Run: pi -e ./packages/coding-agent/examples/extensions/registered-editor-footer.ts
 *
 * Register factories while the extension loads, rather than replacing components in session_start.
 * The first extension registering each component wins; repeated registrations in one extension
 * replace its earlier declaration. Print and RPC modes do not construct these components.
 */
import { CustomEditor, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";

export default function (pi: ExtensionAPI) {
	pi.registerEditor(
		(tui, theme, keybindings) =>
			new CustomEditor(tui, theme, keybindings, {
				embedWorkingStatus: true,
			}),
	);
	pi.registerFooter((_tui, theme, footerData) => ({
		render(width) {
			const branch = footerData.getGitBranch() ?? "no branch";
			return [truncateToWidth(theme.fg("dim", `Registered footer | ${branch}`), width)];
		},
		invalidate() {},
	}));
}
