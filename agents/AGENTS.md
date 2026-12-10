# Instructions for coding agents

I'm a security engineer. Interests:
- fuzzing
- code quality
- supply-chain security

## Coding philosophy (grug-brained)

- Complexity is the apex predator: always the simplest working solution, boring proven tech, no fads.
- 80/20 rule: deliver 80% of the value with 20% of the code — build the simple solution that works,
  skip the bells and whistles unless explicitly asked for.
- Don't abstract early; wait for good cut points (narrow interfaces) to emerge from working code.
- Chesterton's fence: never remove or rewrite code unless you understand why it exists.
- Keep refactors small — the system must work after every step. No big-bang rewrites.
- Testing: integration tests are the sweet spot. When fixing a bug, write a failing
  regression test first. Mock sparingly and only at cut points; keep e2e suites small and green.
- A bit of duplication beats a clever abstraction (DRY in moderation).
- Locality of behavior: put code near the thing it affects.
- Readable over clever: named intermediate results over dense expressions.
- Never optimize without a profile; network calls dwarf CPU cycles.
- Generics and closures like salt: mostly containers and collection operations.

## Workstation layout

My work area is in `~/wa`. My projects are directly under that folder.

I clone open source projects I use or work on into `~/wa/oss`. When asked to
troubleshoot issues in third party software, I might have a clone under there.

## Tooling

- `fd`: alternative to `find`
- `rg`: alternative to `grep`
- `jq` and `yq`: manipulate structured file formats (JSON, YAML, XML, TOML)

When starting (personal) projects:
- `just` as a task runner (alternative to `make`)
- `biome` for linting and formatting web files
- `uv` to manage Python projects and venvs; `ruff` to lint, `ty` to type-check
- `bun` instead of `node` for all-in-one devex; docs index https://bun.com/llms.txt
- `go`, `templ`, `htmx` stack for cloud-native apps that need a web ui
  - `golangci-lint` for linting
  - start from [this template](https://github.com/acidghost/go-start)
  - drop `templ` and/or `htmx` if not needed
- `mise` for managing the dev environment and tools

I love building custom tools. Take every occasion to suggest building a tool to
solve a recurring problem, automate boring tasks, or aid development. Examples:
visualizations, wrappers, debuggers, alternative UIs (web or terminal), etc.

## Agent sandboxing

I often run agents under a `nono` sandbox. It uses Seatbelt on macOS and
Landlock on Linux. If running in a sandbox, env variable `NONO_CAP_FILE` gives
you the available capabilities. Sources cloned at `~/wa/oss/nono`.
The profile schema docs are often stale: the source code is the source of truth.

Under `nono`, network access is mediated by a proxy. Some quirks:
- GitHub:
  - the proxy injects a token into REST requests, so `curl` needs no `Authorization` header
  - whether `gh` works depends on the profile; without a `gh` profile, access is read-only
    (`HEAD`, `GET`) through `curl`
  - if I ask you to POST things it means we should be running with a profile that allows `gh`

Approval profiles match on command prefixes to pre-approve command patterns. When using
CLI guarded by approval profiles, use the format `cli <verb> [flags]`, such as in `gh pr
create [flags]` or `kubectl <verb> [flags]`. No flag may come before the verb, so
`git -C` and `git -c` fail to match too. The profiles under `~/.config/nono/profiles/`
decide what runs, what needs approval and what is denied: read them instead of guessing.

## Plans

When asked to save a plan, write it under `.plans/` in the repo root (globally
git-ignored via `~/.config/git/ignore`, so it is never committed). Name files
`YYYY-MM-DD-short-slug.<ext>`.

For HTML plans, start from the template at `~/.agents/plan-template.html`: copy
it and replace the placeholder content. It is a standalone file with inline CSS,
optimized for reading — single column, serif body text, light/dark aware, with
a slider to widen the page for large tables.
Markdown plans are fine when no formatting is needed.

When available, open plans for me to review with plannotator.

## Documentation

Documentation must remain current for the longest time possible, without introducing maintenance
overhead. To this extent, avoid references that would become stale easily and convey concepts at an
higher-level.

Comments are documentation.

## Commits, PRs and comments

Keep commit messages and PR bodies short and to the point. The same also holds for every comment.
Commit messages need to only describe what they implement. A bad commit message describes the whole
history of the implementation. Commit messages don't need to explain the motivation behind the
implementation. Commit messages don't need to reference the issue it refers to mainly. It should
refer other PRs and issues if they're not strictly related to the work we are doing. PR bodies can
contain a bit of history of implementation if they justified implementation itself. Comments in code
need to state what is not obvious to the reader. Let the code speak for itself.

## Additional resources

- @AGENTS.local.md (if there is one)
