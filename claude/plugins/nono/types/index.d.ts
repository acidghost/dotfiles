export type Grant = {
    path: string;
    access: string;
};

export type Launch = {
    profile: string;
    // Profiles added with `--extends`, in order.
    cliExtends: string[];
    // Other nono flags, without the ones nonow always adds. For a raw `nono run`,
    // whose flags are unknown: the "<access> <path>" grants they led to.
    flags: string[];
    // Started by nonow, so the flags are known rather than inferred.
    isNonow: boolean;
};

export type Network = "blocked" | "approvals" | "allowlist" | "open";

export type ProfileNode = {
    name: string;
    depth: number;
    description?: string;
    // Absent for a built-in or pack profile.
    file?: string;
    // Added with `--extends` on the command line.
    isCli: boolean;
};

export type Summary = {
    launch: Launch;
    chain: ProfileNode[];
    network: Network;
    domains: string[];
    // Granted by the profiles themselves, not by nono's built-in groups or the command line.
    profileGrants: Grant[];
    bypasses: Grant[];
    denyPaths: string[];
    blockedCommands: string[];
    warnings: string[];
};

export type Denial = {
    // The denied call's `tool_use_id`.
    id: string;
    tool: string;
    details: string;
};

export type Stamp = {
    file: string;
    mtimeMs: number;
};

declare module "claude-code" {
    interface PluginState {
        nono: {
            summary: Shaped<Summary | null>;
            denials: Shaped<Denial[]>;
            stamps: Shaped<Stamp[]>;
            isStale: boolean;
            notedSession: Shaped<string | null>;
        };
    }
}
