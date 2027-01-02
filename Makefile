BASH_SCRIPTS := $(shell grep -lRE '^\#.*(?:bash|sh)' scripts tmux/scripts nnn/plugins)
PERL_SCRIPTS := $(shell grep -lRE '^\#.*perl' scripts tmux/scripts)

help: ## Print command list
	@perl -nle'print $& if m{^[a-zA-Z0-9_-]+:.*?## .*$$}' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-30s\033[0m %s\n", $$1, $$2}'

server: ## Set up a server
	@./install

macos: ## Set up a Mac
	@test -e .config/mise/miserc.local.toml || { echo "Pick this Mac's parts first, see README.md"; exit 1; }
	@brew bundle --file etc/Brewfile
	@./install
	@./etc/macos

check: ## Check shell/perl scripts (requires shellcheck and Perl::Critic)
	@shellcheck \
		install \
		bash/bashrc \
		etc/macos \
		shell/*.sh \
		$(BASH_SCRIPTS)
	@perlcritic --stern $(PERL_SCRIPTS)
