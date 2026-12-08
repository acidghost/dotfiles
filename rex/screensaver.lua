-- Screensaver: swap a pane for a screensaver block and park the pane in a
-- minimized float. The screensaver's label records which pane to swap back.

local common = require("common")

local screensaver_prefix = "Screensaver:"
-- Any key quits zmatrix, then the action runs from inside the screensaver to restore.
local screensaver_command = { "/bin/zsh", "-lc", "zmatrix; rex do screensaver" }

---@param ctx RexActionContext
---@param view RexSessionView
---@param pane_id string
local function screensaver_start(ctx, view, pane_id)
  local window = common.find_block(view, function(block)
    return block.block_id == pane_id
  end)
  if not window then
    error("No pane to cover", 0)
  end

  local label = screensaver_prefix .. pane_id
  common.call(ctx, "session.new_layer", {
    window_id = window.window_id,
    bounds = { 0, 0, 1, 1 },
    layout = {
      block = {
        flavor = "com.superlogical.terminal.shell",
        label = label,
        options = { command = screensaver_command, shell = "none" },
      },
    },
  })
  local _, layer, saver = common.find_block(common.call(ctx, "session.view", {}), function(block)
    return block.label == label
  end)
  if not (layer and saver) then
    error("Screensaver block not found after creating it", 0)
  end

  common.call(ctx, "session.swap_blocks", { block_id = saver.block_id, other_block_id = pane_id })
  common.call(ctx, "session.set_layer_state", { layer_id = layer.layer_id, state = "minimized" })
  common.call(ctx, "session.focus_block", { block_id = saver.block_id })
end

---@param ctx RexActionContext
---@param saver_id string
---@param pane_id string
local function screensaver_stop(ctx, saver_id, pane_id)
  common.call(ctx, "session.swap_blocks", { block_id = saver_id, other_block_id = pane_id })
  common.call(ctx, "session.focus_block", { block_id = pane_id })
  -- Last: this can end the `rex do` that runs the action. It also closes the float.
  common.call(ctx, "block.close", { block_id = saver_id })
end

rex.action({
  name = "screensaver",
  title = "Toggle Screensaver",
  description = "Replace the focused pane with a screensaver, or bring the pane back.",
  run = function(ctx)
    local view = common.call(ctx, "session.view", {})
    local tab = common.block_tab(view, ctx.block_id)
    local pane_id = ctx.block_id or (tab and tab.focused_block_id)
    if not pane_id then
      error("No focused pane", 0)
    end

    local _, _, block = common.find_block(view, function(candidate)
      return candidate.block_id == pane_id
    end)
    local label = block and block.label or ""
    if label:sub(1, #screensaver_prefix) == screensaver_prefix then
      screensaver_stop(ctx, pane_id, label:sub(#screensaver_prefix + 1))
    else
      screensaver_start(ctx, view, pane_id)
    end
  end,
})

rex.action({
  name = "screensaver_tab",
  title = "Screensaver for Tab",
  description = "Cover the whole tab with a screensaver until a key is pressed.",
  run = function(ctx)
    local view = common.call(ctx, "session.view", {})
    local tab = common.block_tab(view, ctx.block_id)

    -- When zmatrix exits, its block closes and takes the float with it.
    common.call(ctx, "session.new_layer", {
      window_id = tab and tab.window_id,
      bounds = { 0, 0, 1, 1 },
      focus = true,
      layout = {
        block = {
          flavor = "com.superlogical.terminal.shell",
          label = "Screensaver",
          options = { command = { "/bin/zsh", "-lc", "zmatrix" }, shell = "none" },
        },
      },
    })
  end,
})

rex.bind("alt+z", "client.mode.enter", { name = "screensaver", once = true })
rex.bind("screensaver/escape", "client.mode.exit")
rex.bind("screensaver/z", "screensaver")
rex.bind("screensaver/w", "screensaver_tab")
