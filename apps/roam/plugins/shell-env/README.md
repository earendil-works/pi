# Shell environment

Reads the environment variables of the login shell on the machine Pi's server runs on, as a terminal you open there
would have them, and reads them again when a startup file changes. This is how a model provider's key written as
`"$NAME"` finds its value: set it in your shell's startup files, and Pi picks it up without a restart. Nothing for
agents or people to call.

## What it adds

- **The shell environment** (`ShellEnv`, server only): follows the variables server code asks for (its followers,
  `ShellVariableFollowers`) and tells each follower a variable's value when it is first read and whenever it changes,
  and when values can't be trusted (a read failed) or can again.
- **The program runner** (`runProgram`, server only): how server code runs a program whose output it reads (the login
  shell here, the model providers' `"!command"` key values): its input closed, its output bounded, killed at its
  deadline with everything it started (on Windows, the program alone).
- Its one follower today is the providers plugin: the variables named by owners' key and header values and by the
  `models.json` entries in force.

## Rules

- **Which shell:** `$SHELL`, else the account's shell, else `/bin/sh`, started as a login shell, interactive first
  (`-l -i -c`), then not interactive (`-l -c`). It starts with a minimal environment (what a terminal starts its shell
  with), so a variable exported where the server was started hides none of the startup files'. nushell is not read.
  On Windows there is no login shell: the user's and then the system's variables come from the registry.
- **When it reads:** only while something follows a variable, and again only when a startup file it read changes
  (Windows: the registry's environment), never on a clock. A change waits half a second for more; the shell is read
  again only when a file's size, time or content changed. The files: zsh's `.zshenv`, `.zprofile`, `.zshrc` and
  `.zlogin` (in `$ZDOTDIR` or the home folder, and in `/etc`) and every file its trace shows it sourced; bash's
  `.bash_profile`, `.bash_login`, `.profile`, `.bashrc`, `/etc/profile` and `/etc/bashrc` (a file one of them sources
  is not followed); fish's `config.fish` and `conf.d` (in `~/.config/fish`, or below `$XDG_CONFIG_HOME`, and in
  `/etc/fish`) and its `fish_variables`; for another shell `.profile` and `/etc/profile`. Linux's `/etc/environment`
  is not: a login shell doesn't read it.
- **Each run of the shell takes at most 5 seconds** and prints at most 16 MiB on each output. A failed read tells the
  followers their variables aren't followed until a read works again; a watch that fails twice stops, logs one line
  and follows nothing until the plugin reloads or the server starts again.
- **Values stay on the server:** never logged, traced, thrown, or sent to a page or a worker. The shell writes them
  to files in a fresh private folder (0700) rather than to its output; the server reads them into memory and removes
  the folder after each read. The server's own environment is never changed.

## More

`pi:target-api` ("The interfaces and their kinds: model providers, models.json", in "7. Interfaces: one contract, many
kinds": the model providers' key values and the shell environment). Related plugins: `pi.providers` (its follower; key
values `"$NAME"` and `"!command"`).