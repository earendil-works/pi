// Everyone signed in is called by their name now: the names of the people with a sign-in, followed in the things store,
// are told to `SignIns` (`named`), whichever way a person was renamed. Apart from `SignIns`, which authenticates
// without the things store. The first names are everyone's, so a rename while this didn't run is told too. A sign-in
// written while its person is renamed is not among those told then: who writes one names it again (`nameIssued`).

import {
	type Context,
	contribute,
	type FacetHost,
	type PersonId,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { People } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "./contract.server.ts";
import { signInPlugin } from "./plugin.ts";

/** A person and their name. */
type Named = { readonly person: PersonId; readonly name: string };

/** Keeps the sign-ins' names on `host`. */
export function serveNames(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, signInPlugin.id("names"), (self) => {
		const signIns = self.get(SignIns, {});
		const people = self.get(People, {});
		// The same ids after a sign-in's use: nothing is read again.
		const signedIn = self.derive([self.list("signed-in", signIns.people).value], ([{ rows }]) => ({
			persons: rows.map(({ person }) => person),
		}));
		// What was told of the people signed in now.
		let told: ReadonlyMap<PersonId, string> = new Map();
		self.on(self.list("names", [[people.persons.ofIds, signedIn]]).value, async ({ value }, ctx) => {
			const persons = value.rows.filter(({ person, name }) => told.get(person) !== name);
			if (persons.length > 0) await signIns.named({ persons }, ctx);
			told = new Map(value.rows.map(({ person, name }) => [person, name]));
		});
	});
}

/**
 * Sign-ins of a person were written under the name `written`, read before that (`undefined`: under a name not known
 * here): names the person's sign-ins again while `now` answers another name (a rename since the read, told before the
 * sign-ins existed). Answers the person as `now` answered last, `null` once they are gone. `now` is asked again after
 * each write: a rename told meanwhile was maybe just overwritten.
 */
export async function nameIssued<T extends Named | null>(
	written: string | undefined,
	now: () => Promise<T>,
	signIns: { named(args: { persons: Named[] }, ctx: Context): Promise<null> },
	ctx: Context,
): Promise<T> {
	for (let last = written; ; ) {
		const person = await now();
		if (person === null || person.name === last) return person;
		await signIns.named({ persons: [person] }, ctx);
		last = person.name;
	}
}
