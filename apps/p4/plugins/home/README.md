# Home

The home app is a Pi's home page. On a new Pi it plays the Pi Roam intro, then a first run whose one required step is a
model provider, chosen beside Global's things; once a provider is there it is the returning Home: a welcome, the two
apps and the Pi's models, laid out as the first run left them. It is the Pi's default app until an owner picks another.

## What it adds

- **The home app** (`pi.home.app`, titled "Home"): a global app drawing the same page wherever it is opened. Its server
  offers it as the Pi's default app at each start, which takes only while no default is set.
- **The Pi Roam intro**: pi.dev's block logo assembling, then settling into the page's own lockup ("Pi ROAM" with
  "Craft anything, with anyone, anywhere"), before the first run.
- **The first run**: one screen, the choice open from the start: the app tiles (Coding, Craft an app), Coding asking,
  Global's things around an empty slot and the model provider choice beside them (Radius and OpenRouter first, then
  the common providers and All model providers); a signed-in provider's mark flies into the slot, Global's things come
  in, and Session defaults takes the model new sessions start with. The floor ends on a full row, Session defaults
  right under the slot, and shows Radius as its model provider only (not the Radius account, nor the MCP server its
  sign-in reaches). Restore a Pi from its backup while the Pi is new (a line at the page's foot).
- **The returning Home**: the first run's own page in its returning mode, so nothing the two share moves between them:
  the welcome in the hero's room with other plugins' chips (the onboarding's Show me around), the same two app tiles,
  and the same act holding Models, its rows the provider choice's: the providers with Disconnect, Session defaults, Sign
  in, and Radius's rows (open this Pi from anywhere, backups, machines). Backups are coming soon: the provider choice
  lists them as "Backups (soon)", the backups row says "Coming soon" (or "On" where they already are, with no Turn on),
  and Global's backup square, while off, says "Coming soon".
- **Its look for other plugins** (`@earendil-works/p4/v1/web/home`): the squares of Global's things and their group,
  the act and its mini square, the hero, the building logo, the provider choice, Global's things as Home reads them
  (`GlobalThingsOf`, handing them to its children) and the mark's flight (`MarkFlight`), all component tokens; besides
  them only their props' types and Craft an app's address (`CRAFT_PATH`), no code to copy. The onboarding draws Home's
  look through it.
- **Its parts for other plugins** (`HomeParts`, `homePart` in the same contract): a chip under the returning Home's
  welcome (`welcome`), and where Craft an app's next tap goes (`craft`: drawing nothing, it tells Home a path; a first
  run's tap it sends elsewhere goes there without asking for a provider). Home names no plugin that contributes one;
  the onboarding adds Show me around and its craft track through them.

## For people

Home is what `/` shows while it is the Pi's default app, and an app among the others (Switch app, the app tiles).

- **On a new Pi:** the intro plays once (a click or a key skips it; with reduced motion it shows its last frame),
  building the lockup in the middle of the screen; the finished lockup then moves up to the top of the first run, whose
  parts come in: the two tiles, Coding asking for a model provider, the provider choice beside Global's things (on a
  phone a sheet, its × lowering it, Coding raising it again), "Moving from another Pi? Restore it from a backup" at the
  foot. Craft an app asks instead when pressed; with the onboarding plugin, its first press opens the guided track
  (later presses ask for a provider, then open Craft an app). Not every provider needs a card: All model providers lists
  every kind. A provider with several ways to sign in (its browser, an API key) opens them inside its card when
  pressed: pick one, or press the card again (or Escape) to fold them (opening another provider folds them too); one with a single way starts it at once. Once a
  provider is there, pick the model new sessions start with and Continue to the app you asked from.
- **Coming back:** "Welcome, <name>", Show me around (the owner's), the two apps where they were, and Models. Other
  apps are a switch away (Switch app, the app tiles).

## Rules

- The home app becomes the default only while none is set: an owner's choice (Start app, under This Pi in your
  settings' Preferences) is never replaced. If the default app's plugin is removed, home draws the first listed app.
- The first run shows for the owner while no model provider reaches a new session in Pi; anyone else sees the
  returning Home. The intro plays only for the owner, once per device (`pi.home.intro-seen`).
- Restore is offered only to the owner while the Pi is new (the backup plugin's `RestoreBackup` draws Home's entry
  only then). The welcome's chips and Craft an app's way come from other plugins' `HomeParts` (the onboarding's for
  the owner only); without any, the welcome has none and Craft an app always opens itself.

## More

`pi:target-api` ("Home"), `pi:apps` ("Which app draws"); related plugins: `pi.chrome` (the app tiles, Start app),
`pi.providers` (provider marks, the model picker), `pi.auth` (sign-in presses), `pi.radius`, `pi.backup` (restore),
`pi.onboarding` (Build your Pi).
