# Home

The home app is a Pi's home page. On a new Pi it plays the Pi Roam intro, then a first run whose one required step is a
model provider, chosen beside Global's things; once a provider is there it is the returning Home: a welcome, the two
apps and the Pi's models, laid out as the first run left them. It is the Pi's default app until an owner picks another.

## What it adds

- **The home app** (`pi.home.app`, titled "Home"): a global app drawing the same page wherever it is opened. Its server
  offers it as the Pi's default app at each start, which takes only while no default is set.
- **The Pi Roam intro**: pi.dev's block logo assembling, then settling into the page's own lockup ("Pi ROAM" with
  "Craft anything, with anyone, anywhere"), before the first run.
- **The first run**: one screen, the choice open from the start: the app tiles (Coding, Show me around), Coding
  asking, Global's things around an empty slot and the model provider choice beside them (Radius and OpenRouter first,
  then the common providers and All model providers); a signed-in provider's mark flies into the slot, Global's things
  come in, and Connected lists Global's model providers (Add more providers, for whoever may make one, and Continue),
  and once the Pi is signed in to Radius asks to open this Pi from anywhere (Radius's remote access, a switch, off:
  a sign-in leaves it off, as it opens the Pi to the owner's Radius account);
  its Continue shows Session defaults, which takes the model new sessions start with (Continue, or another tile's way
  beside it).
  The floor's last row may end short, Session defaults right under the slot, and shows Radius as its model provider only
  (not the Radius account, nor the MCP server its sign-in reaches). Restore a Pi from its backup while the Pi is new (a
  line at the page's foot).
- **The returning Home**: the first run's own page in its returning mode, so nothing the two share moves between them:
  the welcome in the hero's room, the same app tiles,
  and the same act holding Models: each provider with its model count underneath and Disconnect beside it, Session
  defaults with the model and thinking level, Add provider, and Radius's rows (open this Pi from anywhere, a switch,
  backups, machines). Global's public address square is muted ("Only on this device") until others reach the Pi
  somewhere: at a public base (Radius's remote access on, or a host name of its own). **Disconnect** asks before
  removing a provider. Backups are coming soon: the provider choice
  lists them as "Backups (soon)", the backups row says "Coming soon" (or "On" where they already are),
  and Global's backup square, while off, says "Coming soon".
- **Its look for other plugins** (`@earendil-works/pi-roam/v1/web/home`): the squares of Global's things and their group,
  the act and its mini square, the hero, the building logo, the provider choice, Global's things as Home reads them
  (`GlobalThingsOf`, handing them to its children) and the mark's flight (`MarkFlight`), all component tokens; besides
  them only their props' types, the tile's (`HomeTile`, `PixelGlyph`), no code to copy. The onboarding draws Home's
  look through it.
- **Its parts for other plugins** (`HomeParts`, `homePart` in the same contract): a tile after Coding (`tile`:
  drawing nothing, it tells Home the tile's title, pixel icon and address; lit from the start, it opens its address
  when pressed, needing no model provider). Every `tile` part gets a tile, in plugin order, two across after Coding;
  the first run's wire from Coding runs down the gutter past the tiles under it. Home names no plugin that contributes one; the onboarding adds Show me around through it.

## For people

Home is what `/` shows while it is the Pi's default app, and an app among the others (Switch app, the app tiles).

- **On a new Pi:** the intro plays once (a click or a key skips it; with reduced motion it shows its last frame),
  building the lockup in the middle of the screen; the finished lockup then moves up to the top of the first run, whose
  parts come in: the two tiles, Coding asking for a model provider, the provider choice beside Global's things (on a
  phone a drawer; Coding's tile reopens it), "Moving from another Pi? Restore it from a backup" at the
  foot. Show me around (the onboarding's tile, the owner's) is lit from the start and opens the tour's coding track when
  pressed, whose first step is adding a provider. Without
  the onboarding plugin Coding stands alone. Not every provider needs a card: All model providers lists
  every kind. A provider with several ways to sign in (its browser, an API key) opens them inside its card when
  pressed: pick one, or press the card again (or Escape) to fold them (opening another provider folds them too); one with a single way starts it at once. Once a
  provider is there, Connected lists it: add more or Continue, then pick the model new sessions start with and Continue
  into Coding. On a phone, the button below the map (Connected, then Session defaults) reopens that step.
- **Coming back:** "Welcome, <name>", the two tiles where they were (Coding, Show me around), and Models. On a
  desktop Models is beside the tiles. On a phone, press Models below the tiles to open it. Session defaults and
  Back to Models stay in the same drawer.
- **Closing a drawer:** press Close, tap the backdrop, swipe down, press Escape or use the browser's Back.

## Rules

- The home app becomes the default only while none is set: an owner's choice (Start app, under This Pi in your
  settings' Preferences) is never replaced. If the default app's plugin is removed, home draws the first listed app.
- The first run shows for the owner while no model provider reaches a new session in Pi; anyone else present at Pi
  sees the returning Home. A person not present at Pi (a guest of a session or project below it) sees the guest Home:
  the welcome and the page's apps (the chrome's app list, each opening at Pi, where the coding app's rail shows the
  way down to what is shared with them); with no role anywhere, a line saying nothing on this Pi is shared with them. The intro plays only for the owner, once per device (`pi.home.intro-seen`).
- Restore is offered only to the owner while the Pi is new (the backup plugin's `RestoreBackup` draws Home's entry
  only then). The tiles after Coding come from other plugins' `HomeParts` (the onboarding's, for the owner only);
  without any, Coding stands alone.

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.

`pi:target-api` ("Home"), `pi:apps` ("Which app draws"); related plugins: `pi.chrome` (the app tiles, Start app),
`pi.providers` (provider marks, the model picker), `pi.auth` (sign-in presses), `pi.radius`, `pi.backup` (restore), `pi.public-address`,
`pi.onboarding` (Build your Pi).
