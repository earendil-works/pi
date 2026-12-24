# Sign-in methods

The sign-in to an outside service (a model provider, an MCP server, Radius) that other plugins show: the form a
person signs in with, the attempt running on the server, and the browser's return to Pi's own callback. Auth only
carries the sign-in (no kinds, no agent tools): the plugin that asked for it keeps the credential and decides who may.

## What it adds
- **The sign-in form** (component `SignInForm`, `/v1/web/auth`): one flow's sign-in, drawn where another plugin puts
  it: a model provider's Make and Settings (`pi.providers`), an MCP server's sign-in row (`pi.mcp`), Settings →
  Radius and Home (`pi.radius`). **The sign-in press** (component `SignInPress`) is the same sign-in on a card the
  other plugin draws (Home's provider cards, `pi.home`); with several methods, pressing the card opens them inside it
  as the form's row press does, and the one picked starts. Any signed-in person may use it; what the finished sign-in is for checks its own role.
  A Make request uses `SignInResume` with `started-here`: the sign-in must start in that open form, even when a
  previous sign-in for the same provider finished without being used.
- **Sign-in flows** (registry `CredentialFlows`, `/v1/server/auth`): each flow is named as the kind it signs in for
  (`flowOf`: a model provider kind's, the MCP server's; the Pi's Radius sign-in is `pi.radius.account`), with its
  methods (a browser login, a device code, an API key). The first in plugin order wins a name.
- **Attempts** (`CredentialSignIn` for the page, `CredentialSignIns` per person for server code): one running sign-in
  per person, in the server's memory, and the credential of a finished one waiting for whoever adopts it.
- **The callback** (`GET /x/pi.auth/callback`, `OAUTH_CALLBACK_PATH`): the public address a provider's sign-in page
  sends the browser back to, delivering each return to the attempt waiting for it (`OAuthReturnReceiver`).
- **Saving a credential** (`saveSignInCredential`): takes a finished attempt once and writes it to the vault
  (`pi.secrets`, which this plugin requires) under the thing that keeps it.

## For people
The form shows where the plugin using it puts it. Nothing starts until you press **Sign in**:

- Pick **How to sign in** when the flow offers several methods (on a provider's card, they open inside it once you
  press it; pressing it again or Escape folds them). A browser method opens the provider's page in a new
  tab ("Open <provider> to sign in" stays as a link for a browser that refuses the tab); a device code shows the code
  with **Copy**, then "Open <provider> to sign in" with the address to enter it at written under it (the link opens
  it with the code filled in where the provider allows), and on a desktop a QR code of that address to scan with a
  phone; a key or a question is a field. Secret fields start masked. **Show** and **Hide** beside
  the field change only what you see. **Cancel** stops the sign-in attempt.
- Where the browser comes back to Pi by itself, the sign-in finishes on its own ("Waiting for you to sign in…"). Where
  it can't (a phone or another computer reaching Pi's public address, with a provider that returns only to
  `localhost`), the browser ends on a page that can't load: copy that page's address and paste it into the form.
- **Doesn't work?** unfolds under the steps: paste the address the browser ended on, or take another way ("Use a code
  on another device", "Paste a code instead").
- After a failure, **Try again** repeats the same way where it may work (an old or wrong paste, time running out) and
  **Sign in another way** asks the way again. Leaving the form while the sign-in runs cancels it.
- The page the browser lands on after the provider says Pi received the reply, or that signing in didn't finish; go
  back to Pi's tab either way.

Failures read in plain words ("The code ran out before you signed in. Try again for a new code."); pi-ai's own
English and a provider's raw answer never reach the page. One notice stays in pi-ai's English: Google's Unpaid Services
terms, shown with their link while signing in to the Google AI Ultra plan.

## Rules
- One sign-in per person at a time: starting another ends the unfinished one and drops a finished one's credential.
  A sign-in may take 10 minutes.
- A finished sign-in's credential stays in the server's memory, never on the page, for 15 minutes, for the make or
  sign-in again that adopts it. It is adopted once, by the person who signed in, for the flow and thing it was
  started for; anything else is refused and leaves it in place. A cancel, a server restart, a reload of Auth or a
  reload of the flow's plugin drops it.
- An attempt makes and grants nothing: whoever adopts it checks the role (a model provider's Make, an MCP server's
  Edit, an owner for Radius). A sign-in for a thing (an MCP server's) starts through the thing, behind its own tick.
- The callback is public (another site's navigation, never signed in). It hands a return once, matched by its state,
  origin and path, to the attempt still waiting; its page has no scripts or links and shows none of the provider's
  words. No return survives a reload.
- The browser returns to Pi's callback only where the provider accepts that address: a loopback page
  (`http://127.0.0.1:<port>`, `http://localhost:<port>`) for providers that return to loopback, also an `https:`
  page for providers that take any address. Otherwise the flow listens itself and pasting the address works. A
  desktop app's own catcher is planned:
  [ERNDL-1689 OAuth redirects back to a remote Pi](https://linear.app/earendil/issue/ERNDL-1689).
- A flow's failures are passed on only as Auth's table of pi-ai's failures keeps them (at most an HTTP status or an
  OAuth error code beyond pi-ai's words); one no rule knows reads "Signing in to <provider> failed." A flow written
  for people (the MCP server's) is shown in its own words.

## More
`pi:target-api` §7 ("External sign-ins", "The redirect catcher", "MCP OAuth in Settings") and §15 ("Secrets: the
vault"); `pi:page` for links to a provider's page. Related plugins: `pi.providers`, `pi.mcp`, `pi.radius`,
`pi.secrets`.
