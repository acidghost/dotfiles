-- Screensaver: swap a pane for a screensaver block and park the pane in a
-- minimized float. The screensaver's label records which pane to swap back.

local screensaver_prefix = "Screensaver:"
-- Any key quits zmatrix, then the action runs from inside the screensaver to restore.
local screensaver_command = { "/bin/zsh", "-lc", "zmatrix; rex do screensaver" }

---@param view RexSessionView
---@param match fun(block: RexBlock): boolean
---@return RexWindow?, RexLayer?, RexBlock?
local function find_block(view, match)
  for _, window in ipairs(view.windows or {}) do
    for _, layer in ipairs(window.layers or {}) do
      for _, block in ipairs(layer.blocks or {}) do
        if match(block) then
          return window, layer, block
        end
      end
    end
  end
end

---@param ctx RexActionContext
---@param method string
---@param args table
local function session_call(ctx, method, args)
  args.session_id = ctx.session_id
  local result, err = rex.call(method, args)
  if not result then
    error(method .. ": " .. tostring(err), 0)
  end
  return result
end

---@param ctx RexActionContext
---@param view RexSessionView
---@param pane_id string
local function screensaver_start(ctx, view, pane_id)
  local window = find_block(view, function(block)
    return block.block_id == pane_id
  end)
  if not window then
    error("No pane to cover", 0)
  end

  local label = screensaver_prefix .. pane_id
  session_call(ctx, "session.new_layer", {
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
  local _, layer, saver = find_block(session_call(ctx, "session.view", {}), function(block)
    return block.label == label
  end)
  if not (layer and saver) then
    error("Screensaver block not found after creating it", 0)
  end

  session_call(ctx, "session.swap_blocks", { block_id = saver.block_id, other_block_id = pane_id })
  session_call(ctx, "session.set_layer_state", { layer_id = layer.layer_id, state = "minimized" })
  session_call(ctx, "session.focus_block", { block_id = saver.block_id })
end

---@param ctx RexActionContext
---@param saver_id string
---@param pane_id string
local function screensaver_stop(ctx, saver_id, pane_id)
  session_call(ctx, "session.swap_blocks", { block_id = saver_id, other_block_id = pane_id })
  session_call(ctx, "session.focus_block", { block_id = pane_id })
  -- Last: this can end the `rex do` that runs the action. It also closes the float.
  session_call(ctx, "block.close", { block_id = saver_id })
end

rex.action({
  name = "screensaver",
  title = "Toggle Screensaver",
  description = "Replace the focused pane with a screensaver, or bring the pane back.",
  run = function(ctx)
    local view = session_call(ctx, "session.view", {})
    local pane_id = ctx.block_id
    if not pane_id then
      for _, window in ipairs(view.windows or {}) do
        if window.window_id == view.active_window_id then
          pane_id = window.focused_block_id
        end
      end
    end
    if not pane_id then
      error("No focused pane", 0)
    end

    local _, _, block = find_block(view, function(candidate)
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
    local view = session_call(ctx, "session.view", {})
    local window_id = view.active_window_id
    if ctx.block_id then
      local window = find_block(view, function(block)
        return block.block_id == ctx.block_id
      end)
      window_id = window and window.window_id or window_id
    end

    -- When zmatrix exits, its block closes and takes the float with it.
    session_call(ctx, "session.new_layer", {
      window_id = window_id,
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
