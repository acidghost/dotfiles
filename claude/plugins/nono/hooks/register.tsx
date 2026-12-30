import type { Register } from "claude-code";

import { registerClaude } from "./claude";
import { loadSandbox, refreshStaleness } from "./sandbox";
import { registerScreen } from "./screen";

export const register: Register = (on) => {
    on("session.start", async ($, e, next) => {
        await $.command.register({
            name: "nono",
            description:
                "Toggle the nono sandbox pane; `/nono why <path|host>` explains one access",
        });
        await loadSandbox($);
        return next(e);
    });

    on("turn.complete", async ($, e, next) => {
        const completed = await next(e);
        await refreshStaleness($);
        return completed;
    });

    registerClaude(on);
    registerScreen(on);
};
