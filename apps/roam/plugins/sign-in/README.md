# Sign-in

Who someone is on this Pi: the sign-ins of every browser and device, the owner link that signs in the machine's owner,
the device link a signed-in person makes to sign in another browser or device as themself, and the invite page that
lets a new person join. A person sees and ends their own sign-ins; the owners end those of anyone who isn't an owner. Pi can't start without this plugin, and agents get no tools from it.

## What it adds
- **Sign-ins** (`SignIns`, on the server): one per browser or device a person signed in on, each with its provider,
  a label (the browser and system, "Chrome · Android") and when it was made and last used. A token is shown once and
  kept only as its hash; no cookie is ever set.
- **The owner link** (provider `owner`, at `/_pi-roam/sign-in/owner/`): a one-time link that signs in the machine's
  owner. `pi-roam` (or `pi-roam start`) prints a fresh one with the server's port, through the server command
  `owner-link`.
- **The device link** (provider `link`, "Sign-in link", at `/_pi-roam/sign-in/link/`): a one-time link a signed-in
  person makes for themself on their page (`MySignIns.linkDevice`), which signs one more browser or device in as them.
  What shows it (`SignInAnotherDevice`, the page contract's) is **Your settings** → **Sign-ins and security** → **Sign
  in another device**, and the public address's Settings.
- **Pi on an iPhone's home screen** (provider `home-screen`, "Home screen", at `/_pi-roam/sign-in/home-screen/`): the page
  with the steps, which gives the new icon a one-time start that signs it in as you, and the page where the icon does so.
  What leads there on Pi's page (`AddToHomeScreen`, the page contract's) is **Your settings** → **Add to
  home screen**.
- **The invite page** (provider `invite`, at `/_pi-roam/invite/`): where an invite link made in a place's Share leads.
  It makes the newcomer (asking their name) or gives a signed-in person the link's role, then signs them in.
- **Your sign-ins** (`MySignIns`): a person's own list, behind **Your settings** → **Sign-ins and security** →
  **Sign-ins**.
- **People's sign-ins** (`PeopleSignIns`, owners only): each person's sign-ins counted, and End sign-ins.
- **Signing out** (`POST /_pi-roam/sign-out`): ends the sign-in the page started with.
- **Sign-in providers** (registry `SignInProviders`, routes under `/_pi-roam/sign-in/<name>/`) and **relays'
  identities** (`RelayedIdentities`): how another plugin signs people in (the Radius plugin's sharing through Radius).
- **The old prefix**: every route above is served under the base routes' old prefix `/_p4/` too (`base-routes.ts`:
  `/_p4/sign-in/owner/`, `/_p4/sign-out`, `/_p4/invite/`), as desktop apps released before the rename ask there and
  Radius's shell opens `/_p4/sign-in/radius/`; a page asked there names its addresses there. The links the plugin
  makes name `/_pi-roam/`. The old prefix goes once neither asks there (`apps/roam/docs/install.md`, "Open").

## For people
- **The first sign-in**: run `pi-roam` on the machine; open the owner link it prints in a browser there.
  `pi-roam login` gets in at any time, as often as needed: through Radius from any browser, or by a fresh link. A used or
  expired link in a browser still signed in says "You're already signed in as <name>." and offers **Continue to Pi**.
- **Another device**: open **Your settings** → **Sign-ins and security** → **Sign in another device** (it makes a link
  as it opens), or press **Sign in another device** in This Pi's Public address. Open the link it shows on the other device (Copy it, or scan its QR code) before
  the time it says; it signs that browser in as you, and its sign-in shows in your list ("with Sign-in link"), where
  you can sign it out. **Make a new link** replaces the one shown. With a host name in Public address the link opens
  there, from anywhere. Without one, the other ways come first, and below them **Sign in another browser on this device**
  makes a link only on a press: on `localhost` it works only in another browser on this machine (the page says so); on
  a page that came through Radius none is made. The other ways: an owner whose Pi has
  remote access sees its page in Radius, to open on the other device and sign in with Radius there (or a link to
  turning remote access on), and whoever may change Public address sees how to add a host name.
- **On an iPhone or iPad**: in Safari, open **Your settings** → **Sign-ins and security** → **Add to home screen** →
  **Show me how** and follow the steps. Open the new icon within a day: it signs itself in, once, and is in your list
  as "iPhone" or "iPad" ("with Home screen"). Right after a device link signed in an iPhone, the same page comes by itself.
  An icon that says **Signed out** (one added without the steps, or signed out since) has a button to do it again from
  Safari; then it can be deleted. On Android and on computers Pi as an app shares the browser's
  sign-in.
- **Joining by invite**: open the link someone sent; give **Your name** ("The name the others here see.") and press
  **Join**. Refused links say why: used up, expired, the place gone, the inviter no longer able to invite, the group
  gone.
- **Your settings** → **Sign-ins and security** → **Sign-ins**: **This browser** first, then **Other sign-ins**, each
  with when it was last used and which provider signed it in. **Sign out** on a row asks in place, then ends that
  sign-in (this browser's signs the page out). In the macOS and Windows apps and the Radius shell, which keep their
  own sign-in, this browser's row has no Sign out.
- Global's Settings → **This Pi** → **All people** (owners): each person's sign-ins in a line; a person's sheet has
  **End sign-ins**, which ends all of theirs. They stay a person and may sign in again by a link.

## Rules
- An owner link lasts 10 minutes and is used once; a fresh one makes the previous invalid. A device link too, one per
  person; only the person makes one, for themself, from their page: a session's agents (a worker) and the server are
  refused, and no agent tool makes one. Its secret is kept only as its hash, and a removed person's goes with them.
- A sign-in of a provider that says `linksDevices: false` makes no device link while that provider is registered, so no
  other sign-in outlives it that way. With the provider's plugin off, its sign-ins stay until they are ended, and may.
  A sign-in id that `SignIns` doesn't know (another authenticator's) makes no link.
- A start (an iPhone icon's one-time secret) works once, for 24 hours, and only while the sign-in that made it lives: sign
  that one out, or End sign-ins, and it signs in nobody, also when that happens as the icon opens. Only a person's own
  page makes one, at a press, and only an icon opens one, never a browser; a sign-in that makes no device links makes no start; a session's agents and the server make
  none. Its secret is kept only as its hash, and is in no manifest or page a server sends. The icon's sign-in is a full
  one, which may sign in other devices.
- Through a relay no start is made, as its sign-in would count for nothing there: the icon opens Pi's usual address, and
  without a sign-in it goes on to the relay's own.
- A device link opens at the page's own address when that is one of the Pi's host names, else at the Pi's host name
  (the public address's first, as https: `PublicAddresses`' `host` address), else at the page's loopback address.
  Never through a relay, also when the relay's address ranks first for invites: through a relay (Radius) a sign-in
  counts only as the identity the relay names, so a page that came through one gets no link while the Pi has no host
  name. Without a host name the panel shows the parts other plugins add at `device` (`PublicAddressParts`) first and makes
  no link at once. Any process
  of the owner's
  OS user may ask the server for one over the data directory's socket: Pi trusts that user.
- A valid owner link always signs in, whoever the browser is signed in as. On an invite link, a browser signed in as a
  person who exists keeps its sign-in and gets the invite's role as that person.
- In the Radius shell, the invite page stays behind the shell's loading screen while it redeems the link. It shows
  itself only to ask a newcomer's name or to say why a link was refused, and goes behind the loading screen again
  before it opens the place.
- A one-use invite is spent only after the newcomer's sign-in is issued, so a failed sign-in spends nothing and trying
  again signs in the same person. A several-use link makes a new person at each use.
- A sign-in unused for 400 days ends. Ending a sign-in (Sign out, End sign-ins, removing the person) closes its open
  connections at once.
- A renamed person stays signed in and connected everywhere, under the new name: what they send next has it, on every
  device. What they sent before keeps the name it was sent with.
- Owners are never signed out by End sign-ins ("Owners can't be signed out here.").
- Signing out ends only the sign-in this tab started with, not one another tab kept since; a sign-in another plugin's
  authenticator made is refused here and the page stays signed in.
- Through a relay that verified who is behind a request, a token signs in only as that identity; the relay's sign-in
  route lets in the owner and a person with a role here, and tells anyone else whom to ask for access.

## Configuration
- `pi-roam login --link` prints a fresh owner link (`--radius`: through Radius, the Radius plugin's README).
- `pi-roam` and `pi-roam start` print the server's port and a fresh owner link; `pi-roam restore` prints the restored
  owner's link.
- `pi-roam --pi <name>` and `pi-roam --dir <path>` choose the Pi whose link is printed.

## More
`pi:target-api` §10 ("Signing in", "The sign-in plugin") and §20 ("A place's Settings": This Pi); `pi:names`
(person, owner, sign-in, invite). Related plugins: `pi.things` (people, groups, invites, Share), `pi.chrome` (Your
settings), `pi.radius` (sharing through Radius), `pi.auth` (signing in to outside services, a different thing).
