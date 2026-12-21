// What a repository `pi-roam plugin new` writes pins: the tools Pi Roam itself is checked and tested with (the checkout
// root's and `apps/roam`'s `package.json`), so a plugin's check and tests run as Pi Roam's do, and the Node Pi Roam
// needs. `test/plugin-kit.test.ts` keeps them equal to those files.

/**
 * The repository's dev dependencies beside `@earendil-works/pi-roam`: its formatter and linter, compiler, Node's types,
 * the page tests' DOM.
 */
export const TOOL_PINS = {
	"@biomejs/biome": "2.3.5",
	"@testing-library/dom": "10.4.2",
	"@testing-library/user-event": "14.6.14",
	"@types/node": "22.19.19",
	jsdom: "31.0.1",
	typescript: "7.1.1-rc",
} as const;

/** The Node the repository needs: Pi Roam's `engines.node`. */
export const NODE_ENGINE = ">=26.15.1";
