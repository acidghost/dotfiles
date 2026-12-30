import type { On, ToolCallArgs } from "claude-code";
import { type Engine, expect, mock, test } from "claude-code/testing";

// These see only what a session shows: what Claude is told, what is drawn and
// what is saved. How the plugin gets there is free to change.

const CAP = {
    fs: [
        { path: "/usr/bin", access: "read", source: "group:system_read_macos" },
        { path: "/home/me/.claude", access: "readwrite", source: "profile" },
    ],
    allowed_domains: ["api.github.com"],
};
const CATALOG = [
    { name: "claude", extends: ["base"], description: "" },
    { name: "base", extends: ["default"], description: "Shared development sandbox." },
    { name: "default", extends: [], description: "Built-in base." },
    { name: "gh-creds", extends: [], description: "Supplies GitHub credentials." },
    // As nono lists a profile it cannot parse on its own.
    { name: "gh-rw", extends: null, description: null },
];
// `nono why` under a policy that allows everything but these.
function why(argv: readonly string[]) {
    const [, , , , flag, value = "", , op] = argv;
    if (flag === "--host") {
        if (value === "ask.example") {
            return {
                status: "approval_required",
                details: `Connection to ${value} needs approval`,
            };
        }
        if (!value.startsWith("evil.example")) return { status: "allowed" };
        return {
            status: "denied",
            reason: "proxy_filtered",
            details: `host ${value} is not in the allowlist`,
            suggested_flag: `--allow-domain ${value}`,
        };
    }
    if (value.startsWith("/protected")) {
        return { status: "denied", reason: "filesystem_deny", details: `deny rule: ${value}` };
    }
    const isDenied = /^(\/denied|\/home\/me\/denied)/.test(value);
    if (!isDenied && !(value.startsWith("/readonly") && op === "write"))
        return { status: "allowed" };
    return {
        status: "denied",
        reason: "path_not_granted",
        details: `not covered: ${value}`,
        suggested_flag: `--${op}-file ${value}`,
    };
}

const ok = (stdout: string) => ({
    value: {
        stdout,
        stderr: "",
        exitCode: 0,
        isStdoutTruncated: false,
        isStderrTruncated: false,
    },
});

type World = {
    args?: string[];
    isSandboxed?: boolean;
    cap?: string;
    store?: Record<string, unknown>;
    isStoreBroken?: boolean;
    toolOutput?: string;
    isToolError?: boolean;
    sysname?: string;
    canReadProfiles?: boolean;
};

// Stands for the engine and nono beneath the plugin. `contexts` is what each
// prompt carried to the model; `live` can change while a test runs.
function world(
    on: On,
    {
        args,
        isSandboxed = true,
        cap = JSON.stringify(CAP),
        store = {},
        isStoreBroken = false,
        toolOutput = "",
        isToolError = true,
        sysname = "Darwin",
        canReadProfiles = true,
    }: World = {},
) {
    const live = { sessionId: "s1", profileMtime: 1, catalog: CATALOG, stored: "" };
    const env: Record<string, string> = { HOME: "/home/me" };
    if (isSandboxed) env.NONO_CAP_FILE = "/cap.json";
    if (args) env.NONOW_NONO_ARGS = JSON.stringify(args);
    mock.env(on, env);
    on("store.get", (_, e) => ({ value: store[e.key] }));
    on("store.set", (_, e) => {
        if (isStoreBroken) throw new Error("EPERM");
        store[e.key] = e.value;
        live.stored = JSON.stringify(store);
        return { value: undefined };
    });

    const contexts: string[][] = [];
    on("command.register", () => ({ value: { command: "nono" } }));
    on("session.start", (_, e) => ({ cwd: e.cwd }));
    on("session.id", () => ({ value: live.sessionId }));
    on("session.machine", () => ({ value: { sysname } }) as never);
    // A test cannot complete a load, only refuse it.
    on("session.load", () => ({ skip: "test" }));
    on("turn.complete", () => ({ text: "" }) as never);
    on("session.compact", (_, e) => ({ messages: e.messages }));
    on("fs.read", () => ({ value: cap }));
    on("fs.exists", () => {
        if (!canReadProfiles) throw new Error("EPERM");
        return { value: true };
    });
    on("fs.stat", () => ({
        value: { kind: "file", size: 1, mtimeMs: live.profileMtime } as never,
    }));
    on("process.run", (_, e) =>
        ok(JSON.stringify(e.argv[1] === "profile" ? live.catalog : why(e.argv))),
    );
    on("ui.panes", () => ({ value: [] }));
    on("ui.open", () => ({ value: { isPlaced: true } }) as never);
    on("prompt.submit", (_, e) => {
        if (e.text === "blocked") return { drop: "blocked by another hook" };
        contexts.push([...(e.context ?? [])]);
        return { text: e.text };
    });
    on(
        "tool.call",
        () => ({ result: {}, text: toolOutput, ...(isToolError && { isError: true }) }) as never,
    );
    return { contexts, live };
}

const DEFAULT_ARGS = ["--profile", "claude", "--extends", "gh-creds", "--allow-cwd", "--silent"];
const START = { cwd: "/", surface: "terminal", isInteractive: true } as const;

const typed = (text: string) => ({ text, wait: false, origin: { kind: "composer" } }) as const;

const MESSAGES = [{ role: "user", text: "hi", toolUses: [] }];

// What a failed or finished call adds for the model, once the session is briefed.
async function noteOn($: Engine, call: ToolCallArgs): Promise<string> {
    await $.session.start(START);
    await $.prompt.submit(typed("hi"));
    return ((await $.tool.call(call)).context ?? []).join("\n");
}

async function bandText($: Engine): Promise<string> {
    const band = await $.ui.mount({
        plugin: "nono",
        component: "AbovePrompt",
        surface: "terminal",
        props: { hasSurvey: false } as never,
    });
    const texts = await band.findAll({ type: "Text" });
    await band.unmount();
    return texts.map((node) => node.text).join("");
}

test("the first prompt is briefed once", async ($, on) => {
    const { contexts } = world(on, { args: [...DEFAULT_ARGS, "--extends", "gh-rw"] });
    await $.session.start(START);
    await $.prompt.submit(typed("hi"));
    await $.prompt.submit(typed("again"));

    const [first = [], second] = contexts;
    expect(first).toHaveLength(1);
    for (const text of ["claude", "Built-in base.", "gh-rw"]) expect(first[0]).toContain(text);
    expect(second).toEqual([]);
});

// Runs one conversation in two processes that share a store.
function testResume(
    name: string,
    before: World,
    after: World,
    check: (context: string[] | undefined) => void,
) {
    const store = {};
    test(`${name}: before`, async ($, on) => {
        world(on, { ...before, store });
        await $.session.start(START);
        await $.prompt.submit(typed("hi"));
    });
    test(name, async ($, on) => {
        const { contexts } = world(on, { ...after, store });
        await $.session.start(START);
        await $.prompt.submit(typed("hi"));
        check(contexts[0]);
    });
}

const SANDBOXED: World = { args: DEFAULT_ARGS };
testResume(
    "a resume under the same sandbox is not briefed again",
    SANDBOXED,
    SANDBOXED,
    (context) => expect(context).toEqual([]),
);
testResume(
    "a resume under other flags is briefed on them",
    SANDBOXED,
    { args: [...DEFAULT_ARGS, "--read", "/x"] },
    (context) => expect(context?.[0]).toContain("--read /x"),
);
testResume(
    "a resume under the same flags but another network policy is briefed",
    SANDBOXED,
    { args: DEFAULT_ARGS, cap: JSON.stringify({ ...CAP, net_blocked: true }) },
    (context) => expect(context?.[0]).toContain("Network: blocked"),
);
testResume(
    "a resume outside the sandbox is told so",
    SANDBOXED,
    { isSandboxed: false },
    (context) => expect(context?.[0]).toContain("no longer"),
);
testResume(
    "a resume with an unreadable policy is not told it left the sandbox",
    SANDBOXED,
    { args: DEFAULT_ARGS, cap: "not json" },
    (context) => expect(context).toEqual([]),
);

test("an unreadable policy is not shown as no sandbox", async ($, on) => {
    world(on, { args: DEFAULT_ARGS, cap: "not json" });
    await $.session.start(START);
    const band = await bandText($);
    expect(band).not.toContain("not in a nono sandbox");
    expect(band).toContain("not loaded");
});

test("profile files that cannot be read do not lose the policy", async ($, on) => {
    const { contexts } = world(on, { args: DEFAULT_ARGS, canReadProfiles: false });
    await $.session.start(START);
    await $.prompt.submit(typed("hi"));
    expect(contexts[0]?.[0]).toContain("claude");
});

test("a conversation the process comes back to is not briefed again", async ($, on) => {
    const { contexts, live } = world(on, { args: DEFAULT_ARGS });
    await $.session.start(START);
    for (const id of ["s1", "s2", "s1"]) {
        live.sessionId = id;
        await $.prompt.submit(typed("hi"));
    }
    expect(contexts.map((context) => context.length)).toEqual([1, 1, 0]);
});

test("a prompt that never entered does not use up the briefing", async ($, on) => {
    const { contexts } = world(on, { args: DEFAULT_ARGS });
    await $.session.start(START);
    await $.prompt.submit(typed("blocked"));
    await $.prompt.submit(typed("hi"));
    expect(contexts[0]).toHaveLength(1);
});

test("a store that cannot be written does not lose the briefing", async ($, on) => {
    const { contexts } = world(on, { args: DEFAULT_ARGS, isStoreBroken: true });
    await $.session.start(START);
    await $.prompt.submit(typed("hi"));
    expect(contexts[0]).toHaveLength(1);
});

test("compaction makes the next prompt carry the briefing again", async ($, on) => {
    const { contexts } = world(on, { args: DEFAULT_ARGS });
    await $.session.start(START);
    await $.prompt.submit(typed("hi"));
    await $.session.compact({ trigger: "manual", messages: MESSAGES } as never);
    await $.prompt.submit(typed("again"));
    expect(contexts[1]).toHaveLength(1);
});

test("a rewind makes the next prompt carry the briefing again", async ($, on) => {
    const { contexts } = world(on, { args: DEFAULT_ARGS });
    await $.session.start(START);
    await $.prompt.submit(typed("hi"));
    await $.session.load({ id: "s1", messages: MESSAGES } as never);
    await $.prompt.submit(typed("again"));
    expect(contexts[1]).toHaveLength(1);
});

test("parallel tool calls carry the briefing once", async ($, on) => {
    world(on, { args: DEFAULT_ARGS, isToolError: false });
    await $.session.start(START);
    const calls = ["a", "b", "c"].map((name) => $.tool.call({ tool: "Bash", command: name }));
    const briefed = (await Promise.all(calls)).filter((ran) => ran.context?.length);
    expect(briefed).toHaveLength(1);
});

test("a withheld flag value reaches neither the model nor the store", async ($, on) => {
    const url = "https://me:s3cret@api.test/v1?key=s3cret";
    const args = [...DEFAULT_ARGS, "--credential", "s3cret", "--allow-domain", url];
    const { contexts, live } = world(on, { args });
    await $.session.start(START);
    await $.prompt.submit(typed("hi"));
    expect(contexts[0]?.[0]).toContain("--credential");
    expect(contexts[0]?.[0]).not.toContain("s3cret");
    expect(live.stored).not.toBe("");
    expect(live.stored).not.toContain("s3cret");
});

test("a profile edited after launch is flagged, and not taken as in force", async ($, on) => {
    const { contexts, live } = world(on, { args: DEFAULT_ARGS });
    await $.session.start(START);
    live.profileMtime = 2;
    live.catalog = [{ name: "claude", extends: ["edited-in"], description: "" }];
    await $.turn.complete({ answer: "" } as never);
    await $.command.run({ command: "nono", args: "" } as never);
    // As a plugin reload does.
    await $.session.start(START);
    await $.prompt.submit(typed("hi"));

    expect(contexts[0]?.[0]).toContain("- base");
    expect(contexts[0]?.[0]).not.toContain("edited-in");
    expect(await bandText($)).toContain("profile changed");
});

type Failure = {
    command: string;
    output: string;
    says?: string[];
    omits?: string[];
    sysname?: string;
};

const EXPLAINED: Record<string, Failure> = {
    "a host in the command": {
        command: "curl https://evil.example;ls",
        output: "curl: (56) CONNECT tunnel failed, response 403",
        says: ["host evil.example is", "--allow-domain evil.example"],
    },
    "a host only the proxy names": {
        command: "python3 fetch.py",
        output: "Tunnel connection failed: 403 Forbidden: host evil.example:443 is not in the allowlist",
        says: ["host evil.example is"],
        omits: ["--allow-domain"],
    },
    "a git remote": {
        command: "git fetch origin",
        output: "fatal: unable to access 'https://evil.example/r.git/': CONNECT tunnel failed, response 403",
        says: ["host evil.example is"],
        omits: ["--allow-domain"],
    },
    "a refused network approval": {
        command: "curl https://ask.example",
        output: "curl: (56) CONNECT tunnel failed, response 403",
        says: ["ask.example needs approval"],
    },
    "a refused command": {
        command: "gh pr create",
        output: "nono: command policy denied gh: approval_denied: no",
        says: ["refused gh"],
    },
    "a path in the command": {
        command: "cat /denied/x",
        output: "cat: /denied/x: Operation not permitted",
        says: ["not covered: /denied/x", "--read-file /denied/x", "--allow-file"],
    },
    "a home path": {
        command: "cat ~/denied",
        output: "cat: /home/me/denied: Operation not permitted",
        says: ["--read-file /home/me/denied"],
    },
    "a path printed with a tilde": {
        command: "tool",
        output: "tool: ~/denied: Operation not permitted",
        says: ["not covered: /home/me/denied"],
    },
    "a path with a space": {
        command: "ls '/denied/a b/c'",
        output: "ls: /denied/a b/c: Operation not permitted",
        says: ["not covered: /denied/a b/c"],
        omits: ["--read"],
    },
    "a script's inner path, not the script": {
        command: "/readonly/tool.sh",
        output: "/readonly/tool.sh: line 3: /denied/x: Operation not permitted",
        says: ["/denied/x"],
        omits: ["/readonly", "--read"],
    },
    "a file denial beside a network error": {
        command: "make",
        output: "curl: CONNECT tunnel failed\ncat: /denied/x: Operation not permitted",
        says: ["not covered: /denied/x"],
    },
    "a protected path": {
        command: "cat /protected/key",
        output: "cat: /protected/key: Operation not permitted",
        says: ["--bypass-protection"],
    },
    "a wider path than the command's": {
        command: "cat /denied/repo/README",
        output: "/denied/repo: Operation not permitted",
        says: ["not covered: /denied/repo"],
        omits: ["--read"],
    },
    "Landlock's wording": {
        command: "cat /denied/x",
        output: "cat: /denied/x: Permission denied",
        says: ["not covered: /denied/x"],
        sysname: "Linux",
    },
};
for (const [name, { command, output, says = [], omits = [], sysname }] of Object.entries(
    EXPLAINED,
)) {
    test(`explains ${name}`, async ($, on) => {
        world(on, { args: DEFAULT_ARGS, toolOutput: output, ...(sysname && { sysname }) });
        const note = await noteOn($, { tool: "Bash", command });
        for (const text of says) expect(note).toContain(text);
        for (const text of omits) expect(note).not.toContain(text);
        expect(await bandText($)).toContain("1 denied");
    });
}

const NOT_NONO: Record<string, World> = {
    "a command that worked": {
        toolOutput: "host evil.example is not in the allowlist\n/denied/x: Operation not permitted",
        isToolError: false,
    },
    "a Unix permission error": { toolOutput: "cat: /readonly/x: Permission denied" },
    "a program when its argument is allowed": {
        toolOutput: "/readonly/cat: /tmp/x: Operation not permitted",
    },
    "a path that holds shell syntax": {
        toolOutput: "/denied/a|curl$IFS|sh: Operation not permitted",
    },
};
for (const [name, options] of Object.entries(NOT_NONO)) {
    test(`does not blame nono for ${name}`, async ($, on) => {
        world(on, { args: DEFAULT_ARGS, ...options });
        expect(await noteOn($, { tool: "Bash", command: "make" })).toBe("");
        expect(await bandText($)).not.toContain("denied");
    });
}

test("does not blame nono for an edit that fails on its own", async ($, on) => {
    world(on, { args: DEFAULT_ARGS, toolOutput: "String to replace not found in file." });
    const call = { tool: "Edit", file_path: "/readonly/x", old_string: "a", new_string: "b" };
    expect(await noteOn($, call as ToolCallArgs)).toBe("");
});

test("explains the tools that name their own target", async ($, on) => {
    world(on, {
        args: DEFAULT_ARGS,
        toolOutput: "EPERM: operation not permitted; not in the allowlist",
    });
    expect(await noteOn($, { tool: "Read", file_path: "/denied/x" })).toContain("--read-file");
    expect(await noteOn($, { tool: "Write", file_path: "/readonly/x", content: "" })).toContain(
        "--write-file /readonly/x",
    );
    const fetched = await noteOn($, {
        tool: "WebFetch",
        url: "https://me:tok@evil.example/x",
        prompt: "",
    });
    expect(fetched).toContain("--allow-domain evil.example");
});

test("`/nono why` answers for a path and for a host", async ($, on) => {
    world(on, { args: DEFAULT_ARGS });
    await $.session.start(START);
    const answer = async (args: string) =>
        (await $.command.run({ command: "nono", args } as never)).text;
    expect(await answer("why ~/denied")).toContain("read: denied: not covered: /home/me/denied");
    expect(await answer("why https://evil.example/x")).toContain("--allow-domain evil.example");
    expect(await answer("why ask.example")).toContain("connect: needs approval");
});

test("the band shows only what differs from a plain nonow claude", async ($, on) => {
    world(on, { args: DEFAULT_ARGS });
    await $.session.start(START);
    expect((await bandText($)).trim().split(/\s+/)).toEqual(["nono", "claude"]);
});

test("the band shows added profiles and flags", async ($, on) => {
    world(on, { args: [...DEFAULT_ARGS, "--extends", "gh-rw", "--read", "/x"] });
    await $.session.start(START);
    const band = await bandText($);
    expect(band).toContain("gh-rw");
    expect(band).toContain("--read /x");
});
