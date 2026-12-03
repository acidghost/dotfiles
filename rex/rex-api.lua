---@meta _
-- LuaLS declarations for the Rex-provided global. Do not load this file in Rex.
-- https://www.superlogical.com/rex/docs/reference/lua

---@class RexActionContext
---@field session_id? string
---@field block_id? string
---@field client_id? string
---@field origin? 'key'|'palette'|'cli'|'api'|'script'

---@class RexAction
---@field name string
---@field title string
---@field run fun(ctx: RexActionContext, args: table): any
---@field description? string
---@field category? string
---@field keywords? string
---@field args? table
---@field repeats? boolean

---@class RexMatch
---@field any any
---@field id any
---@field name any
---@field uuid any
---@field under fun(dir: string): any

---@class RexBlock
---@field block_id string
---@field label? string

---@class RexLayer
---@field layer_id string
---@field kind 'tiled'|'floating'
---@field state? 'normal'|'minimized'
---@field bounds? number[]
---@field blocks? RexBlock[]

---@class RexWindow
---@field window_id string
---@field focused_block_id? string
---@field layers? RexLayer[]

---@class RexSessionView
---@field active_window_id? string
---@field windows? RexWindow[]

---@class RexSession
---@field view fun(args?: table): RexSessionView?, string?
---@field new_window fun(args: table): table?, string?
---@field new_split fun(args: table): table?, string?
---@field new_layer fun(args: table): table?, string?
---@field move_block fun(args: table): table?, string?
---@field float_block fun(args: table): { layer_id: string }?, string?

---@class Rex
---@field bind fun(key: string, action: string|function, args?: table)
---@field unbind fun(key: string|table, action?: string)
---@field mode fun(name: string, options?: { exclusive?: boolean })
---@field action fun(action: RexAction)
---@field set fun(key: string, value: any)
---@field call fun(method: string, args?: table): any, string?
---@field invoke fun(name: string, args?: table): any, string?
---@field exec fun(argv: string[], options?: table): table?, string?
---@field match RexMatch
---@field session RexSession
---@field block { call: fun(creator: string, method: string, args?: table): any, string? }
---@field client { queue: fun(name: string, args?: table) }
rex = {} --[[@as Rex]]
