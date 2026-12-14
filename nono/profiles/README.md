# nono profiles

`nonow <agent>` runs an agent under nono. Put nono flags before `--` and agent flags after it. Use
the profile **filename stem** with `--profile` and `--extends`.

## Choose the agent, credentials, and permissions separately

- **Agent:** `pi` and `codex` inherit `personal`, which adds AI provider and GitHub read access to
  `base`. `base` carries the shared development filesystem, tooling and Plannotator policy.
- **Credentials:** `gh-creds` gets a GitHub App installation token through `gh-auth-cli`.
  `gh-creds-coder` gets a token through Coder workspace external auth. Nono captures the real token
  in its supervisor; `gh` in the sandbox receives a placeholder `GH_TOKEN`, not the real token.
- **Permissions:** `gh-ro` allows GitHub API GET and HEAD only. Some read commands in `gh` use
  GraphQL POST, so use REST (`gh api …`) for those reads in a read-only session. `gh-rw` opts the
  entire session into API writes and authenticated Git over HTTPS for `/acidghost/**`. That owner
  restriction applies to Git, **not** to the API. GitHub still enforces the real token’s scopes and
  repository access.

### Launch commands after the credential-overlay rollout

Install the launcher and profile changes together. In older installations, `personal` and `gh-rw`
inherit `gh-creds`, which can override a Coder overlay. After the rollout, `nonow` supplies
`gh-creds` as the first overlay for implicit `pi` and `codex` profiles. Later credential overlays
replace it. A raw `nono` launch or an explicit `--profile` or `--config` does not get the wrapper
default.

| Intended access                | Launch                                              |
| ------------------------------ | --------------------------------------------------- |
| Workstation, read-only         | `nonow pi`                                          |
| Workstation, unattended writes | `nonow pi --extends gh-rw`                          |
| Coder, read-only               | `nonow pi --extends gh-creds-coder`                 |
| Coder, unattended writes       | `nonow pi --extends gh-rw --extends gh-creds-coder` |

For Coder, install `nono-coder-gh-token` on the launch `PATH`. `nonow` sets `NONO_CODER_BIN` from
`coder` on that `PATH` unless you already set it. Both binaries and their symlink targets must be
outside the sandbox’s write grants. When calling nono directly, set `NONO_CODER_BIN` to the trusted
absolute path yourself.

For authenticated reads when calling nono directly, use
`nono run --profile pi --extends gh-creds -- pi` (or choose `gh-creds-coder`). The profile’s
GET/HEAD policy alone does not select a token source. For approved operations rather than unattended
writes, use `--extends gh-approval` with a configured approval backend and **omit** `gh-rw`; adding
`gh-rw` would grant writes to the whole session regardless of how `gh` is gated.

## Other overlays

- `gh-actions` and `gh-packages` add network access for GitHub Actions and packages, not GitHub API
  write permission.
- `git` and `git-approval` configure command-scoped Git access. Pick the one that matches whether
  local Git commands should require approval. `docker-approval`, `net-approval`, and `homelab` cover
  Docker, network and cluster approvals; `approvals` bundles the everyday approval profiles.
  `podman` supplies the Podman machine policy.
- `plannotator` grants the local review UI access and is already inherited through `base`.

Use `nono why --self --host api.github.com` inside a running session to inspect its network policy.
A proxy allow is not proof of GitHub authorization: verify the operation against a repo the selected
token is meant to access.
