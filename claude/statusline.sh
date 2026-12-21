#!/usr/bin/env bash
input=$(cat)
model=$(echo "$input" | jq -r '.model.display_name // "Unknown"')
used=$(echo "$input" | jq -r '.context_window.used_percentage // empty')
cur_dir=$(echo "$input" | jq -r '.workspace.current_dir // empty')
proj_dir=$(echo "$input" | jq -r '.workspace.project_dir // empty')
added=$(echo "$input" | jq -r '.cost.total_lines_added // 0')
removed=$(echo "$input" | jq -r '.cost.total_lines_removed // 0')
exceeds=$(echo "$input" | jq -r '.exceeds_200k_tokens // false')
effort=$(echo "$input" | jq -r '.effort.level // empty')

# Colors from starship "plum" palette (24-bit truecolor)
DARK=$'\033[38;2;175;95;255m'    # #af5fff
MEDIUM=$'\033[38;2;175;135;255m' # #af87ff
LIGHT=$'\033[38;2;215;135;255m'  # #d787ff
GRAY=$'\033[38;2;128;128;128m'   # #808080
DANGER=$'\033[38;2;255;66;66m'   # #ff4242
RESET=$'\033[0m'

# Nerd Font glyphs (UTF-8 octal escapes for portability)
BOLT=$(printf '\357\203\247')  # nf-fa-bolt          U+F0E7
WARN=$(printf '\357\201\261')  # nf-fa-warning       U+F071

# Replace $HOME with ~ for compact paths
tilde() { printf '%s' "${1/#$HOME/\~}"; }

parts=()

# Project root (with ~ substitution) and current dir basename
if [ -n "$proj_dir" ]; then
    parts+=("${MEDIUM}$(tilde "$proj_dir")${RESET}")
fi
if [ -n "$cur_dir" ] && [ "$cur_dir" != "$proj_dir" ]; then
    parts+=("${LIGHT}$(basename "$cur_dir")${RESET}")
fi

# Model
parts+=("${DARK}${model}${RESET}")

# Effort level (absent when the model doesn't support it)
if [ -n "$effort" ]; then
    if [ "$effort" = "max" ] || [ "$effort" = "xhigh" ]; then
        eff_color="$DANGER"
    else
        eff_color="$LIGHT"
    fi
    parts+=("${eff_color}${BOLT} ${effort}${RESET}")
fi

# Context bar
if [ -n "$used" ]; then
    used_int=$(printf "%.0f" "$used")
    width=15
    filled=$(( (used_int * width + 50) / 100 ))
    empty=$(( width - filled ))
    filled_bar=""
    empty_bar=""
    for _ in $(seq 1 "$filled"); do filled_bar="${filled_bar}█"; done
    for _ in $(seq 1 "$empty"); do empty_bar="${empty_bar}░"; done
    if [ "$used_int" -ge 80 ]; then bar_color="$DANGER"; else bar_color="$MEDIUM"; fi
    parts+=("${bar_color}${filled_bar}${GRAY}${empty_bar}${RESET} ${bar_color}${used_int}%${RESET}")
fi

# Lines changed (only if any)
if [ "$added" -gt 0 ] || [ "$removed" -gt 0 ]; then
    parts+=("${MEDIUM}+${added}${RESET}${GRAY}/${RESET}${DANGER}-${removed}${RESET}")
fi

# 200k context warning
if [ "$exceeds" = "true" ]; then
    parts+=("${DANGER}${WARN} 200k${RESET}")
fi

# Join parts with a gray middot separator
sep=" ${GRAY}·${RESET} "
out=""
for p in "${parts[@]}"; do
    if [ -z "$out" ]; then out="$p"; else out="${out}${sep}${p}"; fi
done
printf '%s' "$out"
