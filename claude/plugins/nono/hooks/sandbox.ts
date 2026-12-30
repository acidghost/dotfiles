// The sandbox this session runs in: nono's policy, how it was launched and
// whether its profiles changed since.

import type { EngineInterface } from "claude-code";
import { atom, read, update } from "claude-code";

import type { Grant, Launch, Network, ProfileNode, Stamp, Summary } from "../types";

// The subset of `$NONO_CAP_FILE` this plugin reads.
type CapFile = {
    fs?: { path: string; access: string; source?: string }[];
    net_blocked?: boolean;
    network_approvals?: boolean;
    allowed_domains?: string[];
    domain_endpoints?: { domain: string }[];
    deny_paths?: string[];
    blocked_commands?: string[];
    applied_bypasses?: Grant[];
};

// An entry of `nono profile list --json`; the nulls are for one nono cannot parse alone.
type CatalogEntry = {
    name: string;
    extends: string[] | null;
    description: string | null;
};

// Bump a shape tag when its type changes: stored values outlive a reload.
const summary = atom({ plugin: "nono", key: "summary" } as const, null, { shape: "summary-2" });
const stamps = atom({ plugin: "nono", key: "stamps" } as const, [], { shape: "stamps-1" });
const isStale = atom({ plugin: "nono", key: "isStale" } as const, false);

// The policy as nono resolved it; null outside a sandbox, but also while it is
// loading or when it is unreadable: `isSandboxed` tells those apart.
export async function currentSandbox($: EngineInterface): Promise<Summary | null> {
    return read($, summary);
}

export async function isSandboxed($: EngineInterface): Promise<boolean> {
    return Boolean(await $.env.get("NONO_CAP_FILE"));
}

// nono fixes the policy at launch, so it is read once: a plugin reload starts the
// session again, and would take a profile edited since for the one in force.
export async function loadSandbox($: EngineInterface): Promise<void> {
    if (await read($, summary)) return;
    const loaded = await loadSummary($).catch(() => null);
    await update($, summary, () => loaded);
    await takeStamps($).catch(() => undefined);
}

async function loadSummary($: EngineInterface): Promise<Summary | null> {
    const capPath = await $.env.get("NONO_CAP_FILE");
    if (!capPath) return null;
    const cap = JSON.parse(await $.fs.read(capPath)) as CapFile;
    const launch = parseLaunch(await $.env.get("NONOW_NONO_ARGS"));
    const home = (await $.env.get("HOME")) ?? "";
    return summarize(cap, launch, await profileChain($, launch, home), home);
}

// nono read the profiles at launch; a later edit (a `git pull`) is not in force.
async function takeStamps($: EngineInterface): Promise<void> {
    const current = await read($, summary);
    const taken: Stamp[] = [];
    for (const { file } of current?.chain ?? []) {
        if (!file) continue;
        const { mtimeMs } = await $.fs.stat(file);
        taken.push({ file, mtimeMs });
    }
    await update($, stamps, () => taken);
    await update($, isStale, () => false);
}

export async function isProfileStale($: EngineInterface): Promise<boolean> {
    return read($, isStale);
}

export async function refreshStaleness($: EngineInterface): Promise<void> {
    if (await read($, isStale)) return;
    for (const stamp of await read($, stamps)) {
        const now = await $.fs.stat(stamp.file).catch(() => undefined);
        if (now?.mtimeMs === stamp.mtimeMs) continue;
        await update($, isStale, () => true);
        return;
    }
}

// `nonowArgs` is `$NONOW_NONO_ARGS`: the nono flags nonow ran, as JSON. A raw
// `nono run` does not set it and records its profile nowhere.
function parseLaunch(nonowArgs: string | undefined): Launch {
    const launch: Launch = {
        profile: "unknown profile",
        cliExtends: [],
        flags: [],
        isNonow: false,
    };
    const args = parseStringList(nonowArgs);
    if (!args) return launch;

    launch.isNonow = true;
    for (const [flag, value] of flagPairs(args)) {
        const isProfile = flag === "--profile" || /^-[sv]*p$/.test(flag);
        if (isProfile && value) {
            launch.profile = value;
        } else if (flag === "--extends" && value) {
            launch.cliExtends.push(value);
        } else if (!["--allow-cwd", "--silent", "-s"].includes(flag)) {
            launch.flags.push(value === undefined ? flag : `${flag} ${value}`);
        }
    }
    return launch;
}

function parseStringList(json: string | undefined): string[] | undefined {
    if (!json) return undefined;
    try {
        const value: unknown = JSON.parse(json);
        if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value;
    } catch {
        // Not nonow's format.
    }
    return undefined;
}

// `--flag=value`, `--flag value` (a value never starts with "-"), or a bare `--flag`.
function flagPairs(args: string[]): [string, string | undefined][] {
    const pairs: [string, string | undefined][] = [];
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === undefined || !arg.startsWith("-")) continue;
        const eq = arg.indexOf("=");
        if (arg.startsWith("--") && eq > 0) {
            pairs.push([arg.slice(0, eq), arg.slice(eq + 1)]);
            continue;
        }
        const next = args[i + 1];
        if (next !== undefined && !next.startsWith("-")) {
            pairs.push([arg, next]);
            i++;
        } else {
            pairs.push([arg, undefined]);
        }
    }
    return pairs;
}

// Depth-first over `extends`; a profile reached twice is listed once.
async function profileChain(
    $: EngineInterface,
    { isNonow, profile, cliExtends }: Summary["launch"],
    home: string,
): Promise<ProfileNode[]> {
    if (!isNonow) return [];
    const configDir = (await $.env.get("XDG_CONFIG_HOME")) || `${home}/.config`;
    const dir = `${configDir}/nono/profiles`;
    const catalog = await readCatalog($);
    const chain: ProfileNode[] = [];

    async function walk(name: string, depth: number, isCli: boolean): Promise<void> {
        if (chain.some((node) => node.name === name)) return;
        const entry = catalog.get(name);
        const node: ProfileNode = { name, depth, isCli };
        if (entry?.description) node.description = entry.description;
        const file = await profileFile($, `${dir}/${name}`);
        if (file) node.file = file;
        chain.push(node);
        for (const parent of entry?.extends ?? []) await walk(parent, depth + 1, false);
    }

    await walk(profile, 0, false);
    for (const overlay of cliExtends) await walk(overlay, 1, true);
    return chain;
}

// nono parses the profiles, so the tree follows its rules, not a second parser's.
async function readCatalog($: EngineInterface): Promise<Map<string, CatalogEntry>> {
    try {
        const listed = await $.process.run(["nono", "profile", "list", "--json"], {
            timeoutMs: 5000,
        });
        const entries = JSON.parse(listed.stdout) as CatalogEntry[];
        return new Map(entries.map((entry) => [entry.name, entry]));
    } catch {
        return new Map();
    }
}

// `.jsonc` first, as nono looks; undefined for a built-in or pack profile.
async function profileFile($: EngineInterface, base: string): Promise<string | undefined> {
    for (const file of [`${base}.jsonc`, `${base}.json`]) {
        // `exists` rejects when access is refused.
        if (await $.fs.exists(file).catch(() => false)) return file;
    }
    return undefined;
}

function summarize(cap: CapFile, launch: Launch, chain: ProfileNode[], home: string): Summary {
    const profileGrants: Grant[] = [];
    const cliGrants: string[] = [];
    for (const { source, path, access } of cap.fs ?? []) {
        if (source === "user") cliGrants.push(`${access} ${path}`);
        else if (!source?.startsWith("group:")) profileGrants.push({ path, access });
    }
    // Without nonow's record of the flags, nono's own attribution is the best
    // view of what the command line added.
    const flags = launch.isNonow ? launch.flags : cliGrants;
    return {
        launch: { ...launch, flags },
        chain,
        network: networkOf(cap),
        domains: cap.allowed_domains ?? [],
        profileGrants,
        bypasses: cap.applied_bypasses ?? [],
        denyPaths: cap.deny_paths ?? [],
        blockedCommands: cap.blocked_commands ?? [],
        warnings: warningsOf(cap, home),
    };
}

function networkOf(cap: CapFile): Network {
    if (cap.net_blocked) return "blocked";
    if (cap.network_approvals) return "approvals";
    const hasRules = [cap.allowed_domains, cap.domain_endpoints].some((rules) => rules?.length);
    return hasRules ? "allowlist" : "open";
}

// Launch mistakes worth interrupting for, independent of the profile in use.
function warningsOf(cap: CapFile, home: string): string[] {
    const warnings: string[] = [];
    for (const grant of cap.fs ?? []) {
        const isWritable = grant.access.includes("write");
        const isHomeOrAbove =
            grant.path === "/" ||
            (home !== "" && (grant.path === home || home.startsWith(`${grant.path}/`)));
        if (isWritable && isHomeOrAbove) {
            warnings.push(`read-write on ${grant.path === home ? "~" : grant.path}`);
        }
    }
    if (networkOf(cap) === "open") warnings.push("network unrestricted");
    return warnings;
}
