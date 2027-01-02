# dotfiles

My shell, editor, terminal and coding agent configuration, for macOS and Linux.

[mise](https://mise.jdx.dev) installs the tools and links the files into the
home directory:

- `mise.toml` declares the links every machine gets.
- `mise.<name>.toml` adds an optional part, such as desktop apps.
- `.config/mise/` is the global mise config, with the tools to install.

Each machine picks its optional parts of both in `miserc.local.toml`; with none, it
is set up as a light server. Private files live in a separate repo, which the
`private` part clones and applies with its own `mise.toml`.

## Set up a machine

Install `git`, `make` and `gawk` first. On macOS, `gawk` comes from Homebrew.

```bash
curl -fsSL https://mise.run | sh
export PATH="$HOME/.local/bin:$PATH"

# Clone the repo, link the files and install the tools. -E picks the optional
# parts, --save-env remembers them in miserc.local.toml, which is not committed.
mise -E agents,dev bootstrap --save-env \
  --from https://github.com/acidghost/dotfiles.git \
  --from-dir ~/.dotfiles --config-dir .config/mise
cd ~/.dotfiles && mise trust

# Only on machines to push from
git remote set-url --push origin git@github.com:acidghost/dotfiles.git
```

The `private` part clones over SSH. To use HTTPS on a machine, run this before
`mise bootstrap`:

```bash
mise vars private_repo=https://github.com/acidghost/dotfiles-private.git
```

mise stops instead of replacing existing files, such as the `~/.bashrc` some
systems come with: move them away and run it again.

Don't set `MISE_ENV`: it overrides the parts picked in the file.

On macOS, `brew bundle --file etc/Brewfile` installs the apps and `./etc/macos`
applies system preferences.

## Common commands

Run these inside `~/.dotfiles`, where mise finds the links:

```bash
mise bootstrap --update    # pull both repos and apply everything
mise dot apply --dry-run   # preview link changes
mise dot apply             # apply only the links
mise dot status            # show what differs
```

The `mise dot` commands skip the private files and list them as `orphaned`. Don't use
`--prune`, which would delete them. Run the commands in `~/.dotfiles-private` for those.

To add a part later, edit `.config/mise/miserc.local.toml` and run `mise bootstrap`.
After removing a part or a private `.tera` file, delete what it left in the home
directory by hand.
