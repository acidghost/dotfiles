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
local function trust_nono(name, adapter, ...)
  rex.set("resume.trust." .. name, {
    command = { "nono", "run", "--", adapter, rex.match.uuid, ... },
    flags = nono_flags,
    detect = true,
  })
end

for agent, adapter in pairs({ pi = "pi-rex", claude = "claude-rex" }) do
  trust_nono("nono_" .. agent, adapter)
  trust_nono("nono_" .. agent .. "_continue", adapter, "--continue")
  trust_nono("nono_" .. agent .. "_resume", adapter, "--resume")
end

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
