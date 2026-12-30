// What you see: the band, the denial under a tool call, and `/nono`.

import type { EngineInterface, On } from "claude-code";

import type { Summary } from "../types";
import { explainAccess, readDenials } from "./denials";
import { currentSandbox, isProfileStale, isSandboxed } from "./sandbox";

const PANE = "nono";

// The starship "plum" palette, as in claude/statusline.sh.
const PLUM_DARK = "#af5fff";
const PLUM_MEDIUM = "#af87ff";
const PLUM_LIGHT = "#d787ff";
const TONE_COLOR: Record<Tone, string> = {
    profile: PLUM_MEDIUM,
    extends: PLUM_LIGHT,
    flag: PLUM_LIGHT,
    net: "subtle",
    warn: "error",
    denied: "error",
};

// nonow adds this overlay to every default launch.
const DEFAULT_OVERLAY = "gh-creds";

type Tone = "profile" | "extends" | "flag" | "net" | "warn" | "denied";

type Segment = {
    tone: Tone;
    text: string;
};

export function registerScreen(on: On): void {
    on("command.run", { command: "nono" }, async ($, e) => {
        const args = e.args.trim();
        const isWhy = args === "why" || args.startsWith("why ");
        const text = isWhy ? await explainAccess($, args.slice(3).trim()) : await togglePane($);
        return { text, isTextDisplayOnly: true };
    });

    on("ui.render", { component: "ToolUse" }, async ($, e, next) => {
        const row = await next(e);
        const denial = (await readDenials($)).find((d) => d.id === e.props.tool_use_id);
        if (!denial) return row;

        const { Box, Text } = $.ui.resolve(e);
        return (
            <Box flexDirection="column">
                {row}
                <Text color="error"> ⛔ nono: {denial.details}</Text>
            </Box>
        );
    });

    // The sandbox at a glance, above the prompt. Drawn from state, so it
    // redraws on its own when a denial or a stale profile is recorded.
    on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
        if (e.props.hasSurvey) return next(e);
        const { Box, Text } = $.ui.resolve(e);
        const badge = (
            <Text backgroundColor={PLUM_DARK} color="white" weight="bold">
                {" nono "}
            </Text>
        );
        const current = await currentSandbox($);
        if (!current) {
            return (
                <Box>
                    {badge}
                    <Text color="error"> {await missingPolicy($)}</Text>
                </Box>
            );
        }
        const segments = statusSegments(
            current,
            (await readDenials($)).length,
            await isProfileStale($),
        );
        return (
            <Box>
                {badge}
                {segments.map((segment) => (
                    <Text color={TONE_COLOR[segment.tone]}> {segment.text}</Text>
                ))}
            </Box>
        );
    });

    on("ui.render", { component: "Pane", requestId: PANE }, async ($, e) => {
        const { Box, Text } = $.ui.resolve(e);
        const current = await currentSandbox($);
        if (!current) return <Text color="error">{await missingPolicy($)}</Text>;

        const stale = await isProfileStale($);
        const warnings = [
            ...current.warnings,
            ...(stale ? ["profile changed since launch, restart to apply"] : []),
        ];
        const recent = (await readDenials($)).slice(-5).reverse();
        const { launch } = current;
        const heading = (text: string) => (
            <Text color={PLUM_MEDIUM} weight="bold">
                {text}
            </Text>
        );

        return (
            <Box flexDirection="column">
                {warnings.map((w) => (
                    <Text color="error">⚠ {w}</Text>
                ))}

                {heading(launch.profile)}
                {current.chain.map((node) => (
                    <Text dimColor={!node.file}>
                        {"  ".repeat(node.depth + 1)}
                        {node.name}
                        {node.isCli && <Text color={PLUM_LIGHT}> --extends</Text>}
                    </Text>
                ))}

                {launch.flags.length > 0 && heading(launch.isNonow ? "\nFlags" : "\nCLI grants")}
                {launch.flags.length > 0 && (
                    <Text color={PLUM_LIGHT}> {launch.flags.join("  ")}</Text>
                )}

                {heading(`\nNetwork: ${current.network}`)}
                {current.domains.length > 0 && <Text dimColor> {current.domains.join(", ")}</Text>}

                {current.bypasses.length > 0 && heading("\nDeny overrides")}
                {current.bypasses.map((b) => (
                    <Text dimColor>
                        {"  "}
                        {b.access.padEnd(9)} {b.path}
                    </Text>
                ))}

                {heading("\nFilesystem")}
                {current.profileGrants.map((grant) => (
                    <Text dimColor>
                        {"  "}
                        {grant.access.padEnd(9)} {grant.path}
                    </Text>
                ))}

                {heading("\nDenied")}
                <Text dimColor> {current.denyPaths.join(", ") || "none"}</Text>
                {current.blockedCommands.length > 0 && (
                    <Text dimColor> {current.blockedCommands.join(", ")}</Text>
                )}

                {recent.length > 0 && heading("\nRecent denials")}
                {recent.map((d) => (
                    <Text color="error">
                        {"  "}
                        {d.tool}: {d.details}
                    </Text>
                ))}
            </Box>
        );
    });
}

// The band's row: the profile, then only what differs from a plain
// `nonow claude`, so it stays short when everything is standard.
function statusSegments(summary: Summary, denialCount: number, isStale: boolean): Segment[] {
    const { launch, network, warnings } = summary;
    const segments: Segment[] = [{ tone: "profile", text: launch.profile }];
    for (const name of launch.cliExtends) {
        if (name !== DEFAULT_OVERLAY) segments.push({ tone: "extends", text: `+${name}` });
    }
    for (const flag of launch.flags) segments.push({ tone: "flag", text: flag });
    if (network === "blocked" || network === "approvals") {
        segments.push({ tone: "net", text: `net: ${network}` });
    }
    for (const warning of warnings) segments.push({ tone: "warn", text: `⚠ ${warning}` });
    if (isStale) segments.push({ tone: "warn", text: "⚠ profile changed, restart" });
    if (denialCount > 0) segments.push({ tone: "denied", text: `⛔ ${denialCount} denied` });
    return segments;
}

async function missingPolicy($: EngineInterface): Promise<string> {
    return (await isSandboxed($)) ? "nono policy not loaded" : "⚠ not in a nono sandbox";
}

async function togglePane($: EngineInterface): Promise<string> {
    const isOpen = (await $.ui.panes()).some((pane) => pane.id === PANE);
    if (isOpen) {
        await $.ui.close({ id: PANE });
        return "nono pane closed.";
    }
    await $.ui.open({ id: PANE, title: "nono sandbox" });
    return "nono pane opened.";
}
