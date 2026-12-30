// Failures nono caused: recognising them, asking `nono why` and recording them.

import type { EngineInterface, ToolCallInput } from "claude-code";
import { atom, read, update } from "claude-code";

import type { Denial } from "../types";

const denials = atom({ plugin: "nono", key: "denials" } as const, [], { shape: "denials-1" });

type Target = {
    flag: "--path" | "--host";
    value: string;
    op?: "read" | "write";
};

// The answer of `nono why --json`; it has more statuses than these.
type WhyResult = {
    status: "allowed" | "denied" | "approval_required" | "unknown";
    reason?: string;
    details?: string;
    source?: string;
    granted_path?: string;
    suggested_flag?: string;
};

export type Explanation = {
    details: string;
    // The call itself names what was denied, not just its output, which anyone may have written.
    isNamedInCall: boolean;
    // Under a deny rule, which a grant alone does not lift.
    isProtected: boolean;
    suggestedFlag?: string;
};

export async function readDenials($: EngineInterface): Promise<Denial[]> {
    return read($, denials);
}

// Explains and records a failed call; undefined when nono did not cause it.
export async function explainFailure(
    $: EngineInterface,
    call: ToolCallInput,
    output: string,
): Promise<Explanation | undefined> {
    const explanation = await findDenial($, call, output);
    if (!explanation) return undefined;
    const denial: Denial = { id: call.tool_use_id, tool: call.tool, details: explanation.details };
    await update($, denials, (list) => [...list, denial].slice(-50));
    return explanation;
}

export async function explainAccess($: EngineInterface, raw: string): Promise<string> {
    if (!raw) return "Usage: /nono why <path|host>";
    const value = await expandHome($, raw);
    const targets: Target[] =
        value.startsWith("/") || value.startsWith(".")
            ? readThenWrite(value)
            : [{ flag: "--host", value: hostsIn(value)[0] ?? value }];
    const lines = [`nono why ${raw}`];
    for (const target of targets) {
        const answer = await why($, target);
        const label = target.op ?? "connect";
        lines.push(`${label}: ${answer ? formatWhy(answer) : "nono why gave no answer"}`);
    }
    return lines.join("\n");
}

function formatWhy(answer: WhyResult): string {
    if (answer.status === "allowed") {
        const via = answer.source ?? answer.granted_path ?? answer.reason;
        return `allowed${via ? ` (${via})` : ""}`;
    }
    const status = answer.status === "approval_required" ? "needs approval" : answer.status;
    const hint = answer.suggested_flag ? ` — to allow: ${answer.suggested_flag}` : "";
    return `${status}: ${answer.details ?? answer.reason ?? "no details"}${hint}`;
}

async function why($: EngineInterface, target: Target): Promise<WhyResult | undefined> {
    const argv = ["nono", "why", "--self", "--json", target.flag, target.value];
    if (target.op) argv.push("--op", target.op);
    try {
        const { stdout } = await $.process.run(argv, { timeoutMs: 5000 });
        return JSON.parse(stdout) as WhyResult;
    } catch {
        return undefined;
    }
}

async function findDenial(
    $: EngineInterface,
    call: ToolCallInput,
    output: string,
): Promise<Explanation | undefined> {
    switch (call.tool) {
        case "Read":
        case "Write":
        case "Edit": {
            if ((await refusedFileLines($, output)).length === 0) return undefined;
            const op = call.tool === "Read" ? "read" : "write";
            return explainTarget($, { flag: "--path", value: call.file_path, op });
        }
        case "WebFetch": {
            const [host] = hostsIn(call.url);
            return host ? explainTarget($, { flag: "--host", value: host }) : undefined;
        }
        case "Bash":
            return explainCommand(
                $,
                await expandHome($, call.command),
                await expandHome($, output),
            );
        default:
            return undefined;
    }
}

// Only a denial `nono why` confirms counts, whatever the output says.
async function explainTarget(
    $: EngineInterface,
    target: Target,
    isNamedInCall = true,
): Promise<Explanation | undefined> {
    const answer = await why($, target);
    const isDenied = answer?.status === "denied" || answer?.status === "approval_required";
    if (!isDenied || !answer.details) return undefined;

    const explanation: Explanation = {
        details: answer.details,
        isNamedInCall,
        isProtected: answer.reason === "filesystem_deny" || answer.reason === "sensitive_path",
    };
    const flag = answer.suggested_flag;
    // The user may paste it into a shell outside the sandbox.
    if (isNamedInCall && flag && PLAIN_FLAG.test(flag)) explanation.suggestedFlag = flag;
    return explanation;
}

const PLAIN_PATH = /^[\p{L}\p{N}_.@+=~/-]+$/u;
const PLAIN_FLAG = /^--[a-z-]+ [\p{L}\p{N}_.@+=~/:-]+$/u;

const NET_DENIAL =
    /CONNECT tunnel failed|tunnel connection failed|403 from proxy|not in the allowlist|in the deny list|proxy.{0,200}(?:blocked|denied)/i;
// Seatbelt answers EPERM; EACCES is then plain Unix permissions. Landlock answers EACCES.
const SEATBELT_DENIAL = /operation not permitted|\bEPERM\b/i;
const LANDLOCK_DENIAL = /operation not permitted|permission denied|\b(?:EPERM|EACCES)\b/i;
const COMMAND_DENIAL = /^\s*nono: command policy denied ([\w.-]+):/m;

async function explainCommand(
    $: EngineInterface,
    command: string,
    output: string,
): Promise<Explanation | undefined> {
    const refused = COMMAND_DENIAL.exec(output)?.[1];
    if (refused) {
        // `nono why` cannot confirm this one.
        const details = `nono's command policy refused ${refused}`;
        return { details, isNamedInCall: names(command, refused), isProtected: false };
    }

    if (NET_DENIAL.test(output)) {
        const refusals = output.split("\n").filter((line) => NET_DENIAL.test(line));
        const inCommand = hostsIn(command);
        const hosts = new Set([...inCommand, ...hostsIn(refusals.join("\n"))]);
        for (const value of [...hosts].slice(0, 5)) {
            const isNamed = inCommand.includes(value) || names(command, value);
            const explanation = await explainTarget($, { flag: "--host", value }, isNamed);
            if (explanation) return explanation;
        }
    }

    const refusals = await refusedFileLines($, output);
    const paths = new Set(refusals.map(lastPathIn).filter((path) => path !== undefined));
    for (const path of [...paths].slice(0, 3)) {
        const isNamed = names(command, path);
        if (!isNamed && !PLAIN_PATH.test(path)) continue;
        for (const target of readThenWrite(path)) {
            const explanation = await explainTarget($, target, isNamed);
            if (explanation) return explanation;
        }
    }
    return undefined;
}

// The lines that may report a file access the kernel refused for nono.
async function refusedFileLines($: EngineInterface, output: string): Promise<string[]> {
    const { sysname } = await $.session.machine();
    const denial = sysname === "Darwin" ? SEATBELT_DENIAL : LANDLOCK_DENIAL;
    return output.split("\n").filter((line) => denial.test(line));
}

// Read first; write only explains a denial when read is allowed.
function readThenWrite(value: string): Target[] {
    return [
        { flag: "--path", value, op: "read" },
        { flag: "--path", value, op: "write" },
    ];
}

// The last path of an error line is what failed; an earlier one is often the
// program. A path with spaces shows only between quotes or colons.
function lastPathIn(line: string): string | undefined {
    const quoted = /(['"`])(\/[^'"`]+)\1/g;
    const betweenColons = /(?<=^|: )(\/[^:]+)(?=: )/g;
    const word = /(?<=^|[\s=(])(\/[^\s'"`:;,)]+)/g;
    const lastOf = (pattern: RegExp) => [...line.matchAll(pattern)].at(-1)?.at(-1);
    return lastOf(quoted) ?? lastOf(betweenColons) ?? lastOf(word);
}

// Hosts of URLs and git remotes, and the one nono's proxy names in a refusal.
function hostsIn(text: string): string[] {
    const patterns = [
        /\bhttps?:\/\/(?:[^/\s'"`@]+@)?([\w.-]+)/gi,
        /\bgit@([\w.-]+):/g,
        /\bhost ([\w.-]+)(?::\d+)? is (?:not in the allowlist|in the deny list)/gi,
    ];
    return patterns.flatMap((pattern) =>
        [...text.matchAll(pattern)].map((match) => (match[1] ?? "").toLowerCase()),
    );
}

// Whether `command` has `value` as a whole word, so not as a part of a longer path.
function names(command: string, value: string): boolean {
    const edge = /^$|[\s'"`=;|&<>()]/;
    for (let at = command.indexOf(value); at >= 0; at = command.indexOf(value, at + 1)) {
        const before = command.charAt(at - 1);
        const after = command.charAt(at + value.length);
        if (edge.test(before) && edge.test(after)) return true;
    }
    return false;
}

// `nono why` takes a path as it is, without expanding `~`.
async function expandHome($: EngineInterface, text: string): Promise<string> {
    const home = await $.env.get("HOME");
    return home ? text.replace(/(?<=^|[\s'"`=(:])~(?=\/|$)/gm, home) : text;
}
