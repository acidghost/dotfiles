rex.bind("alt+up", "pane.send_key", { key = "alt+f12" })
rex.bind("alt+down", "pane.send_key", { key = "alt+f11" })

rex.bind("cmd+shift+t", "pane.new_floating")

-- tmux popups: persistent floats follow the invoking tab within a session.

---@class RexPopup
---@field key string
---@field name string
---@field label string
---@field size number
---@field shell? string
---@field command? string[]

---@param block_id? string
---@return string?
local function popup_cwd(block_id)
  if not block_id then
    return nil
  end
  local result = rex.block.call("com.superlogical.terminal", "pwd", { block_id = block_id })
  local pwd = result and result.pwd
  if not pwd then
    return nil
  end
  if pwd:sub(1, 1) == "/" then
    return pwd
  end

  -- A terminal's OSC 7 working directory can be a percent-encoded file URI.
  local path = pwd:match("^file://[^/]*(/.*)$")
  if path then
    return (
      path:gsub("%%(%x%x)", function(hex)
        return string.char(tonumber(hex, 16))
      end)
    )
  end
end

---@param view RexSessionView
---@param block_id? string
---@return RexWindow?
local function popup_tab(view, block_id)
  local active
  for _, window in ipairs(view.windows or {}) do
    if window.window_id == view.active_window_id then
      active = window
    end
    if block_id then
      for _, layer in ipairs(window.layers or {}) do
        for _, block in ipairs(layer.blocks or {}) do
          if block.block_id == block_id then
            return window
          end
        end
      end
    end
  end
  return active
end

---@param tab RexWindow
---@param block_id string
---@param bounds number[] x, y, width, height as fractions of the tab.
---@return string layer_id
local function move_popup(tab, block_id, bounds)
  local anchor
  for _, layer in ipairs(tab.layers or {}) do
    if layer.kind == "tiled" then
      anchor = (layer.blocks or {})[1]
      break
    end
  end
  if not anchor then
    error("Cannot bring a popup to a tab with no tiled pane", 0)
  end

  -- Rex can move a block between tabs, but only a tiled block can be floated.
  local moved, move_err = rex.session.move_block({
    block_id = block_id,
    anchor_block_id = anchor.block_id,
  })
  if not moved then
    error(move_err, 0)
  end
  local floated, float_err = rex.session.float_block({ block_id = block_id, bounds = bounds })
  if not floated then
    error("Popup moved as a split but could not be floated: " .. float_err, 0)
  end
  return floated.layer_id
end

---@param ctx RexActionContext
---@param popup RexPopup
local function run_popup(ctx, popup)
  local view, err = rex.session.view({})
  if not view then
    error(err, 0)
  end
  local tab = popup_tab(view, ctx.block_id)
  if not tab then
    error("No tab to open a popup in", 0)
  end
  local margin = (1 - popup.size) / 2
  local bounds = { margin, margin, popup.size, popup.size }

  for _, window in ipairs(view.windows or {}) do
    for _, layer in ipairs(window.layers or {}) do
      if layer.kind == "floating" then
        for _, block in ipairs(layer.blocks or {}) do
          if block.label == popup.label then
            local other_tab = window.window_id ~= tab.window_id
            local layer_id = layer.layer_id
            if other_tab then
              layer_id = move_popup(tab, block.block_id, layer.bounds or bounds)
            end
            local hide = not other_tab and layer.state ~= "minimized"
            local result, state_err = rex.call("session.set_layer_state", {
              session_id = ctx.session_id,
              layer_id = layer_id,
              state = hide and "minimized" or "normal",
              focus = not hide,
            })
            if not result then
              error(state_err, 0)
            end
            return
          end
        end
      end
    end
  end

  local block_id = ctx.block_id or tab.focused_block_id
  local result, create_err = rex.session.new_layer({
    window_id = tab.window_id,
    bounds = bounds,
    layout = {
      block = {
        flavor = "com.superlogical.terminal.shell",
        label = popup.label,
        options = {
          cwd = popup_cwd(block_id),
          command = popup.command,
          shell = popup.shell,
        },
      },
    },
    focus = true,
  })
  if not result then
    error(create_err, 0)
  end
end

local agent = [=[
if [[ -z $CODING_AGENT ]]; then
  print -ru2 -- 'CODING_AGENT is not set. Set it in your zsh startup configuration.'
  read -r '?Press Enter to close. '
  exit 0
fi
setopt noglob
exec ${=CODING_AGENT}
]=]

rex.bind("alt+p", "client.mode.enter", { name = "popups", once = true })
rex.bind("popups/escape", "client.mode.exit")

---@type RexPopup[]
local popups = {
  { key = "p", name = "popup_scratch", label = "Scratch Popup", size = 0.75 },
  {
    key = "g",
    name = "popup_forgit",
    label = "Forgit Popup",
    size = 0.75,
    shell = "none",
    command = { "/bin/zsh", "-ic", "forgit::log" },
  },
  {
    key = "a",
    name = "popup_agent",
    label = "Coding Agent Popup",
    size = 0.90,
    shell = "none",
    command = { "/bin/zsh", "-ic", agent },
  },
  {
    key = "s",
    name = "popup_btop",
    label = "btop Popup",
    size = 0.90,
    command = { "btop" },
  },
  {
    key = "9",
    name = "popup_k9s",
    label = "k9s Popup",
    size = 0.90,
    command = { "k9s" },
  },
}

for _, popup in ipairs(popups) do
  rex.action({
    name = popup.name,
    title = "Toggle " .. popup.label,
    run = function(ctx)
      run_popup(ctx, popup)
    end,
  })
  rex.bind("popups/" .. popup.key, popup.name)
end

-- Replay nono's original flags rather than rebuilding the sandbox from Pi state.
local nono_flags = {}
for _, flag in ipairs({
  "-a",
  "-r",
  "-w",
  "-p",
  "-c",
  "-sp",
  "-sc",
  "--allow",
  "--read",
  "--write",
  "--allow-file",
  "--read-file",
  "--write-file",
  "--allow-unix-socket",
  "--allow-unix-socket-bind",
  "--allow-unix-socket-dir",
  "--allow-unix-socket-dir-bind",
  "--allow-unix-socket-subtree",
  "--allow-unix-socket-subtree-bind",
  "--bypass-protection",
  "--suppress-save-prompt",
  "--workdir",
  "--profile",
  "--extends",
  "--config",
  "--network-profile",
  "--allow-domain",
  "--deny-domain",
  "--listen-port",
  "--open-port",
  "--allow-connect-port",
  "--upstream-proxy",
  "--upstream-bypass",
  "--proxy-port",
  "--proxy-ca-validity",
  "--credential",
  "--allow-endpoint",
  "--env-credential",
  "--allow-command",
  "--block-command",
  "--theme",
  "--log-file",
  "--skip-dir",
  "--startup-timeout",
  "--network-denial-audit-rate",
  "--network-denial-audit-burst",
  "--audit-sign-key",
  "--name",
  "--memory",
  "--max-processes",
  "--rollback-exclude",
  "--rollback-include",
  "--rollback-dest",
  "--record-file",
  "--deliver-to",
}) do
  nono_flags[flag] = { "keep", values = 1 }
end
for _, flag in ipairs({
  "-s",
  "-v",
  "-vv",
  "-vvv",
  "--silent",
  "--verbose",
  "--allow-cwd",
  "--block-net",
  "--trust-proxy-ca",
  "--allow-launch-services",
  "--allow-gpu",
  "--strict-broker-path",
  "--allow-http2",
  "--no-diagnostics",
  "--diagnostics-json",
  "--no-audit",
  "--no-audit-integrity",
  "--audit-integrity",
  "--trust-override",
  "--capability-elevation",
  "--rollback",
  "--no-rollback-prompt",
  "--no-rollback",
  "--rollback-all",
  "--record",
  "--record-required",
}) do
  nono_flags[flag] = "keep"
end
-- Rex detection cannot replay the two-value --env-credential-map option.
local function trust_nono_pi(name, ...)
  rex.set("resume.trust." .. name, {
    command = { "nono", "run", "--", "pi-rex", rex.match.uuid, ... },
    flags = nono_flags,
    detect = true,
  })
end

trust_nono_pi("nono_pi")
trust_nono_pi("nono_pi_continue", "--continue")
trust_nono_pi("nono_pi_resume", "--resume")

-- Prosession restores the editor's saved layout on a bare startup.
local vim_commands = { "nvim", "vim" }
rex.set("resume.trust.vim", { command = { vim_commands }, detect = true })
-- Rex matches a fixed argument count. Without --, reject Vim options and +commands.
for count = 1, 4 do
  local plain = { vim_commands }
  local literal = { vim_commands, "--" }
  for _ = 1, count do
    plain[#plain + 1] = rex.match.name
    literal[#literal + 1] = rex.match.any
  end
  local suffix = count == 1 and "" or "_" .. count
  rex.set("resume.trust.vim_file" .. suffix, { command = plain, detect = true })
  rex.set("resume.trust.vim_literal_file" .. suffix, { command = literal, detect = true })
end

rex.set("resume.trust.btop", { command = { "btop" }, detect = true })
