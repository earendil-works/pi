# Sharing a Pi through Radius

How people other than the owner reach a Pi through Radius: invite links that work from anywhere, Radius accounts that
see the Pi they were given a role on, and access that ends in Radius the moment it ends in the Pi. Radius stays
optional: without it everything here falls back to the Pi's own address, as today. The Radius side of this work is
`plans/plan-pi-sharing.md` in the Radius repository; the two are built and landed together. Pi Roam connects with a new
host protocol, `pi-server.host.v6`, which selects this model at Radius; p2 stays on v5 and keeps Radius's email shares
and Radius-held invites.

Built: steps 1 to 4 of "Build order" (the Pi's Radius addresses, `PublicAddresses`, absolute invite links and Copy
link, the invite sheet's note; Radius identities: `RelayedIdentities`, Rule 2, the relay's sign-in route for users,
`RolePersons` and the `users` half of the access report, leaving through `__leave`; links without an account: the
joining principal under the join prefix, the invite page's token in the path and its stylesheets under the prefix,
redemption for a relayed identity, `x-radius-admit`, admission identities and the `admissions` half of the report;
links with a Radius account: the joining user principal, redemption for the roster identity, answered once Radius took
the report). Names of new contracts and registries below are proposals for Mario
(`process.md`, "Who decides").

## The problem today

- **Invite links name the wrong address.** `Workspace.invite` answers a relative `/_pi-roam/invite/#<id>.<secret>`, and
  the page adds `location.origin` (`plugins/things/invite-dialog.tsx`, `target-commands.tsx`). An owner on
  `http://localhost:…` copies a link nobody else can open.
- **Only the owner gets in through Radius.** `HostLink` refuses every channel whose principal is not the registered
  owner (`remote-link.ts`, `#isOwner`), so even a correct Radius address gives anyone else a closed connection.
- **Radius never hears whom the Pi shares with.** Roster sync makes a person for every org member, with the identity
  `("radius", <user id>)` (`roster-sync.ts`), but nothing tells Radius which of them have a role. Their Radius account
  never lists the Pi.
- **Two invite systems would disagree.** Radius's guest invites (gateway `servers/guests.ts`) have their own expiry
  (at most 7 days), uses (at most 1,000) and withdraw call; Pi Roam's invites run from a minute to 90 days with
  unlimited uses. Mirroring one into the other means two records to keep in step and a withdraw that can fail on its
  own.

## The model

Three ways in, each with what proves who it is:

| Way in | Who | Proof |
| --- | --- | --- |
| Local | anyone reaching the Pi's own address (this device, a tunnel) | Pi Roam's sign-in token |
| Radius identity | a person with a `("radius", <user id>)` identity and a role | Radius view cookie naming the user, and Pi Roam's token |
| Link without an account | a person who followed an invite link through Radius and chose no Radius account | Radius guest cookie naming an admission, and Pi Roam's token |

A person who follows a link and chooses their Radius account comes in with a Radius identity from then on.

Two rules hold everything together.

**Rule 1: the Pi decides, Radius mirrors.** Who may reach the Pi through Radius is computed in the Pi and sent to
Radius as one whole set, on every change and on every connect:

```
PUT /v1/servers/<server>/access
{ "users": ["<radius user id>", …], "admissions": ["<admission id>", …] }
```

- `users`: every person with a `("radius", …)` identity of this Pi's gateway who has a role at a live place (directly,
  through a group or through a thing row), the owner left out. A roster member without a role is not in it.
- `admissions`: the admission of every live sign-in that came by link through Radius (below).

Radius lists the Pi for `users` and lets them in; the relay refuses every admission not in `admissions`. Revoking is
leaving the set: a role taken, a person removed, `revokeDirectAccess`, a revoked link with `removePeople`, sign-ins
ended. A failed report is repaired by the next change or connect; nothing retries on its own.

**Rule 2: a relayed sign-in belongs to its channel.** On a request the host link relayed, Pi Roam's sign-in token is
honoured only when its sign-in was made for the identity the channel's Radius principal maps to (provider and subject,
read off the sign-in's row the check reads anyway): the registered owner to the owner identity
`("pi.radius.remote-owner", <principal id>)`, signed in as the machine's owner; a Radius user to
`("radius…", <user id>)`; an admission to `("pi.radius.admission", <admission id>)`. Otherwise the request is treated as
not signed in, and the Radius sign-in page signs in the right person (or says there is none).
This closes a token of one person used under another's Radius cookie (two people on one browser, a token copied), and
it is what makes signing out and revoking agree at both layers.

## The Pi's Radius addresses

The relay's answer to the host link's upgrade already carries forward templates Pi Roam reads (`relay-origins.ts`,
`originsOf`). With host v6 it also carries two addresses, and Pi Roam never makes a host name or a Radius URL itself:

- `x-radius-origin: https://<label>.rdtun.com`, the Pi's own origin at Radius. A copied address of a workspace or
  thing starts instead at the Pi's page in the Radius shell (`<shell>/pi/<organization>/<server>`, the shell known by
  gateway: `shellOf`), where Radius signs the reader in; opened outside the shell, the origin signs no one in. Only a
  gateway with no shell known falls back to the origin.
- `x-radius-join-url: https://radius.earendil.com/j/<handle>`, the start of every invite link. The handle is short,
  random and the Pi's own: it stays across reconnects, and a Pi registered again under another account gets a new
  one, which ends the old links.

The radius plugin keeps both with the registration they belong to (`remote.ts`, the `remote` document's version 2), so
they hold across reconnects and restarts and go with a new server id; they are this Pi's public addresses while
remote access is on and the Pi signed in to Radius (whether the link is up at this moment or not). The things layer
offers one place to ask for them, the registry `PublicAddresses` (`/v1/server`, one contribution of each kind, best
first): the radius plugin's is the `relay` address (`{ kind: "relay", base, joinUrl }`) and ranks before the public
address plugin's `host` address (its first host name, as https), so a Pi with both hands out its Radius address. Every
address Pi Roam hands to someone else is made from the first:

- `Workspace.invite` answers `<join url>/<id>.<secret>` for a relay's, `<host origin>/_pi-roam/invite/#<id>.<secret>`
  for a host name's, else the relative address as before, which the page completes with `location.origin`.
- The page's Copy link of a workspace or thing (the command and the coding rail's) starts at the Pi's public base,
  read through `PublicBase` (`/v1`, one object for everyone) by `usePublicHref` (`/v1/web`); under a framing
  host's link base the host's address is kept. `usePublicHref` answers `undefined` until `PublicBase` answered, and
  Copy link is offered only then: a link made before could name the page's loopback address on a Pi that has a
  Radius one. Only an answer of `null` (no public origin) makes it the page's own.
- A dragged link (a coding rail row's, a sent mention chip's) takes the same public origin once `usePublicHref`
  answers a function; before, the drag carries the page's own address rather than wait.

When the server answers a relative link and the page is on a loopback address, the invite sheet says the link works
only on this device and draws the parts plugins add there (`PublicAddressParts` at `invite`, `/v1/web/things`, a place
registry): the radius plugin's, an owner's link opening Global → Radius, where remote access is turned on; the public
address plugin's, for its editors, how to add a host name.

A device link (signing in another device of one's own, `plugins/sign-in/README.md`) never goes through the relay:
Rule 2 counts a relayed sign-in only as the identity the relay names, which a link's isn't. It opens at the Pi's host
name (`PublicBase`'s `host`) when there is one. Without one, "Sign in another device" draws the parts at `device`:
the radius plugin's gives an owner, while remote access is online, the Pi's page in Radius (the shell's
`/pi/<organization>/<server>`, Remote access's "Open in Radius") to open on the other device and sign in with Radius
there, which signs in the owner identity; without it, its link to turning remote access on. Not the Pi's own origin at
the relay: opened outside Radius's page, nothing there signs anyone in (the shell signs a framed page in).

The token is in the path, not after `#` as on the Pi's own address. A link through Radius may pass through Radius
sign-in (an email code, a magic link opened in another browser, an OAuth round trip), which keeps a path and loses a
fragment. Radius relays every request to the Pi anyway, so it learns nothing it could not see; it never checks the
token, only carries it.

## Which Pi a link opens

A person may open a Pi in the Mac app instead of the browser through a deep link that names the Pi by its id at its
relay and the route of its page: `<bundle id>://open/<pi id>/<route>?<query>`, as
`com.earendil.pi://open/01a27dfb-…/at/w/<ws>?app=pi.coding.app`. Whoever makes the link (an "Open in Pi" button)
knows the id; for Radius it is the Pi's server id, which the Pi makes itself (`remote.ts`, `serverOf`). The app
doesn't read the id: it asks the Pi it runs (its command channel) which Pi that is, and each relay plugin answers for
the ids it knows. The registry `PiRelays` (`/v1/server`, the things layer's) holds every relay plugin's `PiRelay`
(today `lookUp`, given the id alone; opening a Pi and listing a relay's Pis join it later), asked in plugin order as
Chord's `Authenticators`: the first answer wins, a relay that throws (also before it makes its promise) is reported
and skipped, and none is started once the lookup is cancelled. A route that is no page's is `notClaimed` before any
relay is asked: its path segments are read decoded, as Chord's router decodes each before it routes, and none may be
a dot segment (`.`, `..`, also percent-encoded, which a browser resolves: `/w/../_p4/` is `/_p4/`), none may decode to
one with `/`, `\` or NUL (`%2F`, `%5C`, `%00`: the router refuses those), none may fail to decode, and the first may
not be the base's (`_pi-roam`, `_p4`); the query and fragment may hold anything. An answer's `relay` is the answering plugin's
declared name; a plugin naming another relay is its own responsibility (plugins are the owner's code).

The host bridge's server command `pi-look-up` asks it. Its arguments are exactly `{ "pi": "<id>", "route": "<route>" }`:
the id of letters, digits, `.`, `_` and `-`, 1 to 128 characters; the route a path from `/` (no second `/` after it, no
space), with its query and fragment, at most 8192 characters. It answers, as JSON (the app opens a Pi at the route
it asked with):

- `{ "kind": "pi", "relay": "pi.radius", "pi": { "gateway", "organization", "server" } }`: the Pi as `radius-pis`
  names it (the app keys its windows on the three);
- `{ "kind": "notClaimed" }`: no relay knows the id, or the route is no page's (a plugin's route, `/x/<plugin>/…`, is
  a page's);
- `{ "kind": "signedOut", "relay": "pi.radius" }`: the relay's id, but the Pi isn't signed in to Radius (or must sign
  in again);
- `{ "kind": "unreachable", "relay": "pi.radius" }`: the relay's id, but Radius could not be asked for the listing (it
  failed, or answered a failure or an answer of another shape): the app opens nothing and logs it.

The radius plugin knows the Pis its sign-in's listing has (`pi-relay.ts`, `GET /v1/pi/servers`, as `radius-pis` lists
them): the owner's own and those shared with the owner, in any organization; an id listed twice names the first
listed (the owner's own come first). A UUID the listing doesn't have (also while Radius offers the account no Pi) is
not known to it, and passes on to the next relay (`notClaimed` when none knows it), as does any id that is no UUID,
without asking Radius. Where Radius can't be asked, any UUID may be its own: signed out it answers `signedOut`, and
while the listing can't be read `unreachable`.

## Coming in with a Radius identity

1. The person opens the Pi from "Shared with you" in their Radius account, or follows a copied address (the Pi's page
   in the Radius shell, `<shell>/pi/<organization>/<server>/w/…`). Radius checks the Pi's `users` set and sets its view cookie; the channel's
   principal is `{ kind: "user", id, organization_id }`. `id` is the Radius user ID (an opaque tagged string,
   `usr_…`); the organization is the Pi's, not the person's. Pi reads only `id`.
2. `HostLink` admits the channel (it no longer refuses non-owners), and `remote-mark.ts` marks the request with the
   channel's principal as a tagged value instead of always the owner's: `{ kind: "owner" } | { kind: "user", user } |
   { kind: "admission", admission } | { kind: "joining", admission } | { kind: "joiningUser", user }` (the last two
   below).
3. The relay's sign-in route (`/_pi-roam/sign-in/radius/`, served by the sign-in plugin from `RelayedIdentities`,
   `plugins/sign-in/relayed.ts`; also at its old address `/_p4/sign-in/radius/`, which Radius's shell opens until step
   2 of the rename, as every base route is served under `/_p4/` too) resolves the principal: the owner as the machine's
   owner; a user through
   `SignInFlow.complete({ provider: "radius" | "radius:<gateway>", subject: user, makes: "none", … })`, the identity
   roster sync wrote, kept only when the person is in `RolePersons`. No identity, or no role: a page saying the person
   has no access here and whom to ask (the post answers 403 `{ refused: "no-access", owner }`).
4. Signing out of the Pi from a browser that came this way ends the Pi Roam sign-in and leaves through Radius
   (`https://<label>.rdtun.com/__leave`), which clears the view cookie and opens the Radius shell; without it the next
   page load would sign the person in again from the cookie. The sign-out route answers a relayed request with
   `{ leave: "/__leave" }` (the relay's path), and the page goes there.

Taking the person's role ends their access at once: Pi Roam answers every request from the role, and the next report
drops them from `users`, which ends the listing and new view cookies. A view cookie already issued (up to 12 hours)
reaches only the no-access page.

## Coming in by link through Radius

The link is the Pi Roam invite at the Pi's join address: `https://radius.earendil.com/j/<handle>/<id>.<secret>`. Radius
keeps no invite records and checks no token: the Pi redeems.

1. **Radius's link page.** Opening the link (a `GET`) writes and redeems nothing, since email scanners and chat
   previews fetch links. Radius finds the Pi by its handle (an unknown handle: "This link no longer works"; the Pi
   offline: "This Pi is offline right now"), and offers two ways on:
   - "Continue as <name>" (signed in to Radius) or "Sign in with Radius" (not signed in; sign-in returns here with the
     path, token included, however it goes);
   - "Continue without an account".
2. **Without an account.** Radius sends the browser to `https://<label>.rdtun.com/_pi-roam/invite/<id>.<secret>`: the
   Pi's join prefix (`INVITE_PATH`), which the Pi names when it connects, so Radius knows no Pi Roam path and Pi Roam
   rewrites none. The browser gets there through cortex's `/__join-link`, which trades a short-lived token from the link
   page for a join cookie naming the Pi and its prefix; a direct visit without it goes to Radius sign-in. Cortex lets
   requests under that prefix through with the join cookie and no view or guest cookie, rate limited, with
   the principal `{ kind: "joining", id }`, `id` an admission id Radius made for this request. The Pi serves its
   invite page there (reading the token from the path when there is no fragment; its stylesheets and fonts, which
   the base serves under the prefix too) and nothing else to a joining principal.
   - The page asks a newcomer's name and posts, as today (`plugins/sign-in/invite.ts`, `redeem`).
   - The redemption is for the identity `("pi.radius.admission", <id>)`: a new person with that identity, signed in.
     The sign-in plugin tells the relay of the redemption before it answers (`RelayedIdentitySource.joined`); the
     radius plugin records the id in memory and, when the answer to that channel comes, takes it out and adds
     `x-radius-admit: <id>` (a page's or a forward's own header of that name never passes); the relay
     accepts only the id it made for that channel, creates the admission, and cortex sets the guest cookie and strips
     the header. Cookie and token come in the same answer, so there is no state between them to lose.
   - From then on the channel's principal is the admission; Pi Roam finds the sign-in it belongs to and its person. A
     browser that lost its token (cleared storage) but keeps the cookie is signed in again by the Radius sign-in route
     to that same sign-in.
3. **With a Radius account.** Radius mints a join grant for the user, valid only under the join prefix, and sends
   the browser through `/__grant` to `/_pi-roam/invite/<id>.<secret>`. The channel's principal is the user with
   `joining: true`, which the radius plugin marks as `{ kind: "joiningUser", user }`.
   - The invite page posts the token; a person who has the identity is asked no name (Radius named them). A user no
     person has the identity of yet (another organization's: roster sync covers the Pi's own) is asked a name as a
     newcomer is: the principal carries no name.
   - Pi Roam redeems the link for the person with the identity `("radius", <user id>)`: the one roster sync made, or a
     new one with that identity. The person has a role now, so they enter `users`: Pi Roam sends the access report and
     answers only once Radius took it (the sign-in plugin tells the relay, `RelayedIdentitySource.joined`, before it
     answers; the radius plugin waits for a report of the link kept now naming the user, committed, at most 15 s, then
     the answer goes anyway).
   - The page then opens the link's target at the Pi's Radius origin. The join grant is not valid there, so cortex
     sends the browser to Radius sign-in, which now finds the person in `users` and sets a view cookie: from here on
     they come in with a Radius identity (above), and the Pi is listed in their Radius account until revoked.

Expiry, uses, notes, groups and revoking are Pi Roam's alone, so a link behaves exactly as the same link on the Pi's own
address. Revoking a link refuses its next redemption in the Pi; nothing is withdrawn at Radius.

An admission lives as long as its sign-ins: signing out, End sign-ins, removing the person or a revoke with
`removePeople` ends the sign-in, the next report drops the admission, and the relay refuses the cookie. The
`admissions` half of the report is the subjects of the live sign-ins of `pi.radius.admission`
(`SignIns.rows.ofProvider`).
The relay's sign-in route signs an admission's person in again (a browser that lost its token) only while one of
its sign-ins lives, so an ended admission is never revived in the moment before Radius heard. Losing a role
keeps the sign-in (as on the Pi's own address) but Pi Roam refuses what the role gave. The guest cookie is kept for 30
days and renewed by cortex while it is used, so a bookmark works after a browser restart; it never outlives its
admission.

## What people see

**The owner.** The invite sheet shows one link: the Radius join link with remote access on, else one at the Pi's host
name, else the local one with its note. Giving a roster member a role in the people picker is the whole of sharing with
them; Radius lists the Pi in
their account and, the first time they enter `users`, emails them (Radius does; a Pi without Radius emails no one).
All people and a person's sheet show how each person comes in: Radius account, link without an account, or local.

**A person with a Radius identity.** "Shared with you" in their Radius account lists the Pi by its name and its
owner, online or offline, from any organization they are in. An address of a session or thing opens directly. Their own
profile in the Pi (the person's own modal route) has a Radius row while one of their identities is a Radius account at
the Pi's gateway (theirs, or the owner's through Radius), its end a link to that account's settings at Radius
(`<shell>/account`; `MyRadiusLink`, `my-link.ts`).

**A person following a link.** Radius's page names the choice once: their Radius account, or none. Without one:
give a name, land where the link points, come back by bookmark or history. With one: land where the link points, and
find the Pi in their Radius account afterwards. After a revoke: a page saying access ended and whom to ask, never a
bare 403.

## Where the code lives

Radius lives in the radius plugin alone. The base, the things layer and the sign-in plugin offer four general points
(`PublicAddresses`, `PiRelays`, `RolePersons`, `RelayedIdentities`) and never name Radius (the base only for features of its own it had before, below); with no radius plugin nobody contributes to them and the Pi behaves exactly as without this
work.

| Part | Owns | Gets |
| --- | --- | --- |
| things layer (`src/things`) | invites, persons, roles | the invite address from `PublicAddresses` when one is contributed; which Pi an id at a relay names from `PiRelays`; a server-side live query of the persons who have a role at a live place |
| sign-in plugin | the invite page, redemption, identities, sign-ins | `RelayedIdentities`: Rule 2, signing in a relayed identity's person, redeeming for a relayed identity (`SignInFlow.personOf`); the invite page takes its token from the path too; `SignIns.rows.ofProvider` |
| base | the page's stable files | the fonts and tokens served under `INVITE_PATH` too, for the link pages there |
| radius plugin | host link, cortex protocol, roster sync, access report | contributes to both registries (`remote-identities.ts`); follows its provider's identities (`SignInFlow.identities`), `RolePersons` and the admissions' sign-ins (`SignIns.rows.ofProvider`) for the report (`access-report.ts`); adds `x-radius-admit` (`remote-http.ts`); contributes its `PiRelay` to `PiRelays`, for its server ids (`pi-relay.ts`); `remote-sign-in.ts` went |
| host bridge plugin | the desktop apps' channel | the server command `pi-look-up`, which asks `PiRelays` ("Which Pi a link opens") |
| Chord | `HttpRelay` (which relay verified a request, its origin) | nothing |

**`PublicAddresses`** (base registry, one contribution of each kind, best first): a relay's `{ kind: "relay", base,
joinUrl }` (where a copied address of a page starts and where its invite links start), then a host name's `{ kind:
"host", origin }`.

**`PiRelays`** (base registry, every contribution kept): the relays Pis are reached through; each relay plugin's
`PiRelay` answers for the Pi ids it knows (as Chord's `Authenticators`: the first answer in plugin order wins, a relay
that throws is reported and skipped), and a route that is no page's is `notClaimed` ("Which Pi a link opens").

**`RolePersons`** (`/v1/server`, a local object of the things layer, `{ workspace }`, Pi for all): the persons with a
role at a live place at or below the workspace (directly, through a group, on a thing there) or the owner flag, live
and whole; a `none` row gives no role. Computed only while held: the radius plugin holds it for the report while a
host link is kept (`ReportedAccess`, `reported-access.ts`, with the identities and the admissions' sign-ins), the
sign-in plugin only for one relayed sign-in.

**`RelayedIdentities`** (sign-in plugin registry, `/v1/server/sign-in`): per relay (by its name), its sign-in route's
name (`/_pi-roam/sign-in/<route>/`), where a page signed out leaves to, `joined` (told once an invite was redeemed for a
joining identity it named, before the answer goes: it may hold the answer), and, given a request it verified, who
stands behind it: `{ kind: "owner", provider, subject } | { kind: "identity", provider, subject } | { kind: "admission", provider,
subject } | { kind: "joining", provider, subject }` (`owner`: signed in as
the machine's owner, its sign-ins of that identity; `admission`: an identity that lasts as long as its sign-ins, signed
in again only while one of them lives; `joining`: allowed only the invite page). The radius plugin maps its
principals: owner to `owner ("pi.radius.remote-owner", <principal id>)`, a Radius user to
`identity ("radius…", <user id>)`, an admission to `admission ("pi.radius.admission", <admission id>)`, an anonymous
joiner to `joining ("pi.radius.admission", <the relay's id>)`, a joining user to `joining ("radius…", <user id>)`. With
that the sign-in plugin does Rule 2, signs a page in as the identity's person, and redeems an invite on a joining
request for that identity (the person having it, else a new one with it), knowing nothing of Radius. An admission
identity counts only while one of its sign-ins lives: its row stays after, counting for nothing (no token of it is
left, the route makes none, the report leaves it out).

**Without the radius plugin.** Never installed: no relay, no relayed identities, no relay's address; invites are
`/_pi-roam/invite/#<token>` at the Pi's host name, else on the page's own address. Disabled or unloaded: its data stays
(persons with Radius
identities, their roles, admission identities) and nothing vouches for it; roster groups are suspended (`target-api.md`
§10); Radius shows the Pi offline until the plugin reports again. Remote access turned off on purpose: the plugin stops
its reports (one under way is answered first) and then sends an empty access report, so Radius stops listing the Pi and
drops its admissions at once, and no earlier report overtakes it. Uninstalled: the cleanup
of automated sources (`deleteEverythingFrom`) takes the persons roster sync made. The persons who came by link stay,
as any invitee does, with their roles, their admission identities and their sign-ins: with no relay to name an
admission, no relayed request is ever signed in as one, and their tokens live only in the browser storage of the
Radius origin. An owner removes such a person as any other.

**Kept clean by tests:** no Radius in any spelling (`isRadiusOwner`, `pi.radius_admission`; CSS's `border-radius`
and the tokens' `dimension-radius` aside) in the code of `src/`, `plugins/sign-in/` or `plugins/things/`
(`test/radius-boundary.test.ts`, a gating test), but in the base files that named Radius for features of their own
before, listed there on purpose (the restore command's `--radius`, `pi.json`'s refused pin, the Radius gateway's
address, the framing shell): a new mention fails until it is listed; a test relay
using the same two registries signs in, redeems and is held to Rule 2 without the radius plugin; the sign-in plugin's
invite and sign-in tests pass with the radius plugin absent.

## Wire contract

Both sides build against this; a change here changes both.

- **Host link:** subprotocol `pi-server.host.v6` (Pi Roam offers only v6), query `join_prefix=/_pi-roam/invite/` beside
  `name`, `bridge`, `channel_tickets`, `replace`. The upgrade answer carries `x-radius-origin`,
  `x-radius-join-url` and the forward templates.
- **Channel principals** (`connection_open`): `{ kind: "user", id, organization_id, email?, joining?: true }`,
  `{ kind: "service_account", id, organization_id }`, `{ kind: "guest", id }` (an admission),
  `{ kind: "joining", id }` (an anonymous request under the join prefix; `id` the admission it may become). Only
  requests under the join prefix pass without a view or guest cookie (with the join cookie the link page's way in
  sets): everything the invite page needs before admission (scripts,
  styles, the redeem request) lives under it or is inlined. Each request is its own channel with its own `id`.
- **Admitting:** the Pi's answer to a joining channel may carry `x-radius-admit: <id>`, the channel's own `id` only
  (the redeem request's, not the page load's); the relay strips it from every answer.
- **Access report:** `PUT /v1/servers/:serverId/access`, owner bearer, body `{ users: string[], admissions: string[] }`
  (`users`: Radius user IDs as the principals carry them, opaque strings of 1 to 128 characters, not UUIDs;
  `admissions`: UUIDs minted by Radius; at most 1,000 users and 10,000 admissions), whole set; `204` once
  committed. Radius keeps the set as given, ids it has not recorded from an admit yet included (the report may
  overtake the answer that admits), so an unknown id never fails a report.
- **Leaving:** `GET https://<label>.rdtun.com/__leave` clears the cortex cookie and redirects to the shell.
- **Join link:** `https://<shell>/j/<handle>/<id>.<secret>`; Radius redirects to `<origin><join_prefix><token>`, for
  an account through `/__grant?token=<join grant>&path=<join_prefix><token>`.

## Build order

Each step lands on its own, with the Radius step it needs.

1. **Public addresses** (built). Keep `x-radius-origin` and `x-radius-join-url`; the public address registry; absolute invite
   links and Copy link; the invite sheet's loopback note. Radius: host v6 with the two headers and the handle.
2. **Radius identities** (built). Tagged principals in the marks; `HostLink` admits non-owners; Rule 2 in the sign-in check;
   the Radius sign-in route for users; the `users` half of the access report; `__leave` on sign-out. Radius: the access
   report keyed by user id, grants and listing across organizations, `/pi/forward` for viewers, names in the listing,
   the email, `/__leave`.
3. **Links without an account** (built). The joining principal; the invite page taking its token from the path;
   redemption
   for a relayed identity; admission identities and the `admissions` half of the report. Radius: the link page with
   "Continue without an account", the join prefix passed to the Pi, admissions from the Pi's answer and its report,
   the lasting guest cookie.
4. **Links with a Radius account** (built). The joining user principal; redemption for a Radius identity, answered after the
   report. Radius: "Continue as" and sign-in on the link page, the join grant.

## Open questions

- A person who came by link without an account and later with one becomes a second person (one human, two persons).
  Leave it, or offer the owner a merge?
- Should an owner be able to make a link for Radius accounts only (the link page then offers no "without an account")?
- End sign-ins for a person with a Radius identity ends their Pi Roam sign-ins, but a view cookie still valid signs them
  in again. Taking roles is what cuts them off. Enough, or should the Radius principal carry when its cookie was issued,
  so Pi Roam can refuse cookies older than the last End sign-ins?
- The proposed names: `PublicAddresses`, `PiRelays` (with `PiRelay`, `PiLookUp`), `pi-look-up`,
  `RelayedIdentities`, the principal tags, `x-radius-join-url` and `__leave`.
