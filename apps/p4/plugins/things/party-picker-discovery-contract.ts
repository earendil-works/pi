// The things plugin's private wire contract for owner-only people discovery.

import { arr, method, nul, obj, opt, Server, type Static, str, union } from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";

/** A contribution's origin: keys in its rows are meaningful only together with this. */
const PickerSource = obj({ plugin: str(), type: opt(str()) });

/** One source's people: `[]` means no candidates, `null` means the listing failed. */
const PickerPeopleListing = obj({
	source: PickerSource,
	rows: union([arr(obj({ key: str(), label: str(), detail: opt(str()) })), nul()]),
});

export type PickerPeopleListing = Static<typeof PickerPeopleListing>;

/** On-demand discovery for owners. Existing Pi people and groups are read through `PickerList`, not here. */
export const PartyPickerDiscovery = thingsPlugin.remote("party-picker-discovery", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { people: method(undefined, arr(PickerPeopleListing)) },
});
