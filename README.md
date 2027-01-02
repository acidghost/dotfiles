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

Install `git`, `make` and `gawk` first. On macOS, install [Homebrew](https://brew.sh)
instead.

```bash
git clone https://github.com/acidghost/dotfiles.git ~/.dotfiles
cd ~/.dotfiles

# Pick the optional parts. Skip this for a light server.
echo 'env = ["agents", "dev"]' > .config/mise/miserc.local.toml

make server   # on a Mac: make macos

# Only on machines to push from
git remote set-url --push origin git@github.com:acidghost/dotfiles.git
```

Both run `./install`, which installs mise if it is missing, links the files and
installs the tools. `make macos` also installs the apps in `etc/Brewfile` and applies
system preferences. On servers, install Neovim, vifm, nnn, btop and fastfetch with the
system's package manager.

The mise version it installs is pinned in `bin/mise`. Update it with
`mise generate install-script --write ./bin/mise`.

An existing `~/.bashrc` or `~/.zshrc` is renamed to `*.dotfiles.bck`. mise stops at any
other existing file: move it away and run it again.

The `private` part clones over SSH. To use HTTPS on a machine, add this to
`.config/mise/config.local.toml` first:

```toml
[vars]
private_repo = "https://github.com/acidghost/dotfiles-private.git"
```

Containers run `./install` on their own and pick their parts with `MISE_ENV=agents,dev`.
Don't set it elsewhere: it overrides the parts picked in the file.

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
