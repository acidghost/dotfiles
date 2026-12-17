import { spawn } from "node:child_process";
import { once } from "node:events";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

type Review = { action: "review" | "annotate"; target?: string; staged?: boolean };

const parameters = {
    type: "object",
    properties: {
        action: { type: "string", enum: ["review", "annotate"] },
        target: { type: "string", description: "Local file path for annotate; omit for review." },
        staged: { type: "boolean", description: "Open the staged Git diff (review only)." },
    },
    required: ["action"],
    additionalProperties: false,
};

const loopbackUrl = /\bhttp:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d{1,5}(?=\s|\/)/;
const statusKey = "plannotator";
const maxDecisionLength = 1024 * 1024;

async function annotatePath(cwd: string, target: string | undefined) {
    if (!target) throw new Error("Specify a file in the current working directory.");

    const root = await realpath(cwd);
    const file = await realpath(resolve(root, target));
    const path = relative(root, file);

    if (!path || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) {
        throw new Error("Plannotator can only annotate files in the current working directory.");
    }

    if (!(await stat(file)).isFile()) throw new Error("Plannotator annotation requires a file.");

    return { file, label: path };
}

async function reviewCommand(review: Review, cwd: string) {
    if (review.action === "annotate") {
        if (review.staged) throw new Error("Staged changes require the review action.");

        const { file, label } = await annotatePath(cwd, review.target);
        return { label, args: ["annotate", file] };
    }

    if (review.target !== undefined) {
        throw new Error("Code review uses the current working directory and takes no target.");
    }

    const args = ["review", "--no-git-remote-check"];
    if (review.staged) {
        args.push("--git", "--diff-type", "staged");
        return { label: "staged changes", args };
    }

    return { label: "current changes", args };
}

function decisionMessage(review: Review, label: string, stdout: string): string | undefined {
    const result = JSON.parse(stdout) as {
        decision?: unknown;
        message?: unknown;
        feedback?: unknown;
    } | null;

    if (result?.decision === "dismissed") return;
    if (result?.decision !== "approved" && result?.decision !== "annotated") {
        throw new Error("Unexpected decision from the Plannotator CLI.");
    }

    const isAnnotation = review.action === "annotate";
    const { feedback = "", message } = result;
    const body = isAnnotation ? feedback : message;
    if (typeof body !== "string") throw new Error("Invalid feedback from the Plannotator CLI.");

    const approved = result.decision === "approved";
    const heading = `Plannotator: ${label} — ${approved ? "Approved" : "Feedback"}.`;
    if (!body) return heading;

    if (approved && isAnnotation) {
        return `${heading}\n\nNotes (guidance, not a change request):\n${body}`;
    }

    return `${heading}\n\n${body}`;
}

function errorText(error: unknown) {
    return stripVTControlCharacters(error instanceof Error ? error.message : String(error));
}

export default function (pi: ExtensionAPI) {
    let stopReview: (() => void) | undefined;
    let ended = false;
    let sbxEnabled = false;

    pi.events.on("nono:sbx:state", (state) => {
        sbxEnabled = (state as { enabled?: boolean } | null)?.enabled === true;
    });

    pi.on("session_shutdown", (_event, ctx) => {
        ended = true;
        stopReview?.();
        ctx.ui.setStatus(statusKey, undefined);
    });

    function checkLaunch(ctx: ExtensionContext, signal?: AbortSignal) {
        if (!ctx.hasUI) throw new Error("Plannotator needs an interactive Pi session.");
        if (ended || signal?.aborted) throw new Error("Plannotator launch cancelled.");
        if (stopReview) throw new Error("A Plannotator review is already open in this session.");

        // Extension subprocesses inherit outer nono, but do not use sbx's Bash executor.
        const { NONO_CAP_FILE: capFile } = process.env;
        if (!capFile || sbxEnabled) {
            throw new Error(
                "Plannotator requires Pi to be launched inside nono without an additional sbx mode.",
            );
        }
    }

    async function start(review: Review, ctx: ExtensionContext, signal?: AbortSignal) {
        checkLaunch(ctx, signal);
        const { label, args } = await reviewCommand(review, ctx.cwd);

        // While resolving the target, launch state can change (shutdown, cancellation,
        // another review, or a sandbox mode switch).
        checkLaunch(ctx, signal);

        const child = spawn("plannotator", [...args, "--gate", "--json"], {
            cwd: ctx.cwd,
            stdio: ["ignore", "pipe", "pipe"],
        });
        const spawned = once(child, "spawn");

        let stdout = "";
        let stderr = "";
        let url: string | undefined;
        let started = false;
        let overflow = false;
        let forceKill: ReturnType<typeof setTimeout> | undefined;

        child.on("error", (error) => {
            if (started && !ended) ctx.ui.notify(errorText(error), "error");
        });

        stopReview = () => {
            if (forceKill || !child.kill()) return;
            forceKill = setTimeout(() => child.kill("SIGKILL"), 5000);
            forceKill.unref();
        };

        child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
            if (overflow) return;
            if (stdout.length + chunk.length > maxDecisionLength) {
                overflow = true;
                stopReview?.();
                return;
            }

            stdout += chunk;
        });

        child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
            stderr = (stderr + chunk).slice(-4096);
            if (ended || url) return;

            url = loopbackUrl.exec(stripVTControlCharacters(stderr))?.[0];
            if (!url) return;

            const link = `\x1b]8;;${url}\x1b\\${url}\x1b]8;;\x1b\\`;
            ctx.ui.setStatus(statusKey, `Plannotator: ${link}`);
            ctx.ui.notify(`Plannotator: ${url}`, "info");
        });

        // Wait for close, not exit: the final JSON can still be in the stdout pipe.
        child.once("close", (code, exitSignal) => {
            clearTimeout(forceKill);
            stopReview = undefined;
            if (ended || !started) return;

            ctx.ui.setStatus(statusKey, undefined);

            try {
                if (overflow) throw new Error("Plannotator decision exceeded the output limit.");
                if (code !== 0) {
                    throw new Error(
                        `Plannotator exited (${exitSignal ?? code}). ${stderr.trim()}`.trim(),
                    );
                }

                const message = decisionMessage(review, label, stdout);
                if (!message) {
                    ctx.ui.notify("Plannotator closed without feedback.", "info");
                    return;
                }

                pi.sendUserMessage(message, ctx.isIdle() ? undefined : { deliverAs: "followUp" });
            } catch (error) {
                ctx.ui.notify(errorText(error), "error");
            }
        });

        await spawned;
        started = true;
        if (!ended && !url) ctx.ui.setStatus(statusKey, "Plannotator: awaiting review");

        return `Plannotator started for ${label}. The decision will arrive as a follow-up.`;
    }

    async function startFromCommand(review: Review, ctx: ExtensionContext) {
        try {
            await start(review, ctx);
        } catch (error) {
            if (!ended) ctx.ui.notify(errorText(error), "error");
        }
    }

    pi.registerCommand("plannotator-review", {
        description: "Open the current changes in Plannotator (use --staged for the staged diff)",
        async handler(args, ctx) {
            const option = args.trim();
            if (option && option !== "--staged") {
                ctx.ui.notify("Usage: /plannotator-review [--staged]", "error");
                return;
            }

            await startFromCommand({ action: "review", staged: option === "--staged" }, ctx);
        },
    });

    pi.registerCommand("plannotator-annotate", {
        description: "Open a local plan or document for approval in Plannotator",
        handler: (args, ctx) => startFromCommand({ action: "annotate", target: args.trim() }, ctx),
    });

    pi.registerTool({
        name: "plannotator",
        label: "Plannotator",
        promptSnippet:
            "Open the current changes or a local plan for browser review when the user asks.",
        description:
            "When asked, open the current diff (review) or a local plan/document (annotate) for review. Call after edits are done, in a separate tool batch. The user's decision arrives later; wait for it.",
        parameters,
        async execute(_id, input, signal, _onUpdate, ctx) {
            const text = await start(input as Review, ctx, signal);
            return { content: [{ type: "text", text }], details: undefined, terminate: true };
        },
    });
}
