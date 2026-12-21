// The mention kind probe's kind (`test/plugins/mention-kind/`, a plugin as a third party writes one: it imports only
// `/v1*`): a card whose Read tick gives its title, and a pin with nothing to read (the generic expansion), both read at
// Viewer, so people and agents present read them. Its worker facet makes them mentionable and nothing else (no harness
// part, no tools): nothing holds them, a mention opens its thing for the call; its page facet puts cards in the
// composer's "Things here". Data only.

import { type IdOf, obj, participant, plugin, str, viewer } from "@earendil-works/pi-roam/v1";

/** The maker of the probe's names. */
export const mentionKindPlugin = plugin("roam-test-mention-kind");

/** The probe's texts. */
export const messages = mentionKindPlugin.messages({ en: { tickRead: "Read", cards: "Cards" } });

/** A card: its title, for Read. */
export const CardKind = mentionKindPlugin.thing("card", {
	version: 1,
	make: { atLeast: participant },
	state: { title: str() },
	ticks: { read: { label: messages.message("tickRead"), gives: ["title"], atLeast: viewer } },
	input: obj({}),
});

/** A pin: no state, mentioned through the generic expansion (its id and kind). */
export const PinKind = mentionKindPlugin.thing("pin", {
	version: 1,
	make: { atLeast: participant },
	state: {},
	ticks: { read: { label: messages.message("tickRead"), gives: [], atLeast: viewer } },
	input: obj({}),
});

/** A card's id. */
export type CardId = IdOf<typeof CardKind>;
