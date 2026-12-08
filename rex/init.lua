rex.bind("alt+up", "pane.send_key", { key = "alt+f12" })
rex.bind("alt+down", "pane.send_key", { key = "alt+f11" })
rex.bind("cmd+shift+t", "pane.new_floating")

require("popups")
require("resume")
require("screensaver")
