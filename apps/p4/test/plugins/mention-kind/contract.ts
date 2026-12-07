// The mention kind probe's kind (`test/plugins/mention-kind/`, a plugin as a third party writes one: it imports only
// `/v1*`): a card whose Read tick gives its title, and a pin with nothing to read (the generic expansion), people and
// the agents reading both by default. Its worker facet makes them mentionable and nothing else (no harness part): the
// holding must hold them for their mentions alone; its page facet puts cards in the composer's "Things here". Data
// only.

import { type IdOf, obj, plugin, str } from "@earendil-works/p4/v1";

/** The maker of the probe's names. */
export const mentionKindPlugin = plugin("p4-test-mention-kind");

/** The probe's texts. */
export const messages = mentionKindPlugin.messages({ en: { tickRead: "Read", cards: "Cards" } });

/** A card: its title, for Read. */
export const CardKind = mentionKindPlugin.thing("card", {
	version: 1,
	makers: "anyone",
	state: { title: str() },
	ticks: { read: { label: messages.message("tickRead"), gives: ["title"] } },
	defaultTicks: { everyone: ["read"], agents: ["read"], guests: ["read"] },
	input: obj({}),
});

/** A pin: no state, mentioned through the generic expansion (its id and kind). */
export const PinKind = mentionKindPlugin.thing("pin", {
	version: 1,
	makers: "anyone",
	state: {},
	ticks: { read: { label: messages.message("tickRead"), gives: [] } },
	defaultTicks: { everyone: ["read"], agents: ["read"], guests: ["read"] },
	input: obj({}),
});

/** A card's id. */
export type CardId = IdOf<typeof CardKind>;
