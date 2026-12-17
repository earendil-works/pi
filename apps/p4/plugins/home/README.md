# Home

The home app is a fresh Pi's home page: a launcher that welcomes the reader, lists every app, and walks the owner
through setting up a new Pi (models, Radius, restoring a backup, machines). It is the Pi's default app until an owner
picks another, and it plays the Pi Roam intro on a new Pi's first start.

## What it adds

- **The home app** (`pi.home.app`, titled "Home"): a global app drawing the same launcher wherever it is opened. Its
  server offers it as the Pi's default app at each start, which takes only while no default is set.
- **The Machines card**: for the owner while the Pi is new, where their agents work (This device, SSH hosts, Radius
  machines), each Ready or Unavailable, with Add a machine.
- **The About Radius card**: what signing in to Radius brings, shown only where the Radius plugin isn't installed.
- **The Pi Roam intro**: an animation of about three seconds before the first-use flow.

## For people

Home is what `/` shows while it is the Pi's default app, and an app among the others (Switch app, the app tiles). From
top to bottom:

- "Welcome, <name>" with your initial.
- **Set up this Pi**, each card in a box, a box hidden while its card has nothing to show:
  - **Models** (from `pi.sessions`): sign in to a model provider (ChatGPT, Claude, Copilot or an API key); once one
    works, the providers with Disconnect, and Sign in to add more. Someone present in Pi who can't add one reads that
    the owner signs in.
  - **Radius** (from `pi.radius`, the owner's): sign this Pi in to Radius one step at a time, turn on remote access,
    open the Pi at Radius; Not now puts a step off on this device.
  - **Restore** (from `pi.backup`, the owner's, on a new Pi): restore a Pi from its backup, in a folder or at Radius.
  - **Machines** (the owner's, on a new Pi): the machines, Add a machine, and a link to sign in to Radius for Radius
    machines while the Pi isn't signed in.
- **Apps**: every listed app, each opening the place shown in that app, with a search above more than six. For an
  owner while no model provider reaches a new session in Pi, Apps comes after the setup (nothing in them would answer
  yet); otherwise first.
- **About Radius** at the end, without the Radius plugin.

The intro plays when a person present in Pi opens home while no model provider reaches a new session there: once per
person and device. A click or a key skips it; with reduced motion it shows its last frame alone.

## Rules

- The home app becomes the default only while none is set: an owner's choice (Start app, under This Pi in your
  settings' Preferences) is never replaced. If the default app's plugin is removed, home draws the first listed app.
- The setup cards follow their own plugins' rules: only the owner sees Radius, Restore and Machines; Restore and
  Machines only while the Pi is new (the backup plugin's answer).
- That the intro was seen is kept on the device (`pi.home.intro-seen`), so a reload or coming back home skips it.

## More

`pi:target-api` ("Home"), `pi:apps` ("Which app draws"); related plugins: `pi.chrome` (the app tiles, Start app),
`pi.sessions` (Models), `pi.radius`, `pi.backup`, `pi.environments` (machines), `pi.providers`.
