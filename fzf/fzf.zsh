[ -n "$commands[fzf]" ] || return

# Completion and key bindings
source <(fzf --zsh)

export FZF_TMUX=1
export FZF_DEFAULT_COMMAND="fd --type f"
export FZF_DEFAULT_OPTS="--height 40% --tmux center,75%,border-native --layout reverse --border top"
[ -f ~/.fzf_theme ] && source ~/.fzf_theme

_fzf_compgen_path() {
  fd --hidden --follow --exclude ".git" . "$1"
}

_fzf_compgen_dir() {
  fd --type d --hidden --follow --exclude ".git" . "$1"
}

_fzf_comprun() {
  local command=$1
  shift

  case "$command" in
    cd)           fzf "$@" --preview 'tree -aC --gitignore {}' ;;
    export|unset) fzf "$@" --preview "eval 'echo \$'{}" "$@" ;;
    ssh)          fzf "$@" --preview 'dig {}' ;;
    $EDITOR)      fzf "$@" --preview 'bat --color always -p {}' ;;
    *)            fzf "$@" ;;
  esac
}
