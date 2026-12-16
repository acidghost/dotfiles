rex.bind("cmd+v", "pane.paste")
rex.bind("alt+up", "pane.send_key", { key = "alt+f12" })
rex.bind("alt+down", "pane.send_key", { key = "alt+f11" })
rex.bind("cmd+shift+t", "pane.new_floating")
rex.bind("ctrl+shift+t", "client.quick_terminal.toggle")

require("popups")
require("resume")
require("screensaver")
