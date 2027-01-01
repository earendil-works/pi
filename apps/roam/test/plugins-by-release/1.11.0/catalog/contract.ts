import { method, plugin, str } from "@earendil-works/pi-roam/v1";

export const catalog = plugin("acme.catalog");
export const Catalog = catalog.local("catalog", {
	version: 1,
	params: {},
	members: { read: method(undefined, str()) },
});
