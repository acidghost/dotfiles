import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";
import { existsSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default function (pi: ExtensionAPI) {
    const { PI_REX_RESUME_FILE: record } = process.env;
    if (!record) return;

    const save = (ctx: ExtensionContext) => {
        const file = ctx.sessionManager.getSessionFile();
        const id = ctx.sessionManager.getSessionId();
        // An empty /new must not fall back to --continue on restart.
        const saved = file && existsSync(file) && uuid.test(id) ? id : "fresh";
        const tmp = `${record}.${randomUUID()}.tmp`;
        try {
            writeFileSync(tmp, `${saved}\n`, { flag: "wx", mode: 0o600 });
            renameSync(tmp, record);
        } finally {
            rmSync(tmp, { force: true });
        }
    };

    pi.on("session_start", (_event, ctx) => save(ctx));
    pi.on("agent_settled", (_event, ctx) => save(ctx));
    pi.on("session_shutdown", (event) => {
        if (event.reason !== "quit") return;
        const launchId = basename(record, ".id");
        if (uuid.test(launchId)) process.stdout.write(`Rex launch ID: ${launchId}\n`);
    });
}
