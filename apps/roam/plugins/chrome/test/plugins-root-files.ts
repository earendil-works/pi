// What the files of the plugin root (`plugins-root.ts`) hold, apart from it so that a page's test may write more like them.

/** A server facet that builds and does nothing. */
export const SERVER =
	'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

/** `folder`'s manifest: acme's plugin of that name, `more` over it. */
export const manifest = (folder: string, more: object = {}) =>
	JSON.stringify({
		name: `acme.${folder}`,
		version: "1.2.0",
		title: `${folder[0]!.toUpperCase()}${folder.slice(1)}`,
		description: `What ${folder} does`,
		...more,
	});
