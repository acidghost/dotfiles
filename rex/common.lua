-- Helpers shared by the config modules.
local M = {}

---Calls a Rex API method in the action's session and raises its error.
---@param ctx RexActionContext
---@param method string
---@param args table
---@return any
function M.call(ctx, method, args)
  args.session_id = ctx.session_id
  local result, err = rex.call(method, args)
  if not result then
    error(method .. ": " .. tostring(err), 0)
  end
  return result
end

---@param view RexSessionView
---@param match fun(block: RexBlock, layer: RexLayer, window: RexWindow): boolean
---@return RexWindow?, RexLayer?, RexBlock?
function M.find_block(view, match)
  for _, window in ipairs(view.windows or {}) do
    for _, layer in ipairs(window.layers or {}) do
      for _, block in ipairs(layer.blocks or {}) do
        if match(block, layer, window) then
          return window, layer, block
        end
      end
    end
  end
end

---The tab holding a block, or the active tab.
---@param view RexSessionView
---@param block_id? string
---@return RexWindow?
function M.block_tab(view, block_id)
  if block_id then
    local window = M.find_block(view, function(block)
      return block.block_id == block_id
    end)
    if window then
      return window
    end
  end
  for _, window in ipairs(view.windows or {}) do
    if window.window_id == view.active_window_id then
      return window
    end
  end
end

return M
