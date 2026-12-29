import { spawn } from "node:child_process";
import { resolve } from "node:path";
export function run(model, message, path) {
  return new Promise((ok, fail) => {
    const child = spawn(
      process.env.OPENCODE_BIN || "C:/Users/28337/.local/bin/opencode.exe",
      [
        "run",
        "--pure",
        "--dir",
        process.cwd(),
        "--format",
        "json",
        "-m",
        "bailian-token-plan/" + model,
        message,
        "-f",
        resolve(path),
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        timeout: 240000,
        env: {
          ...process.env,
          OPENCODE_CONFIG_CONTENT: JSON.stringify({
            permission: "deny",
            snapshot: false,
          }),
        },
      },
    );

    let buf = "",
      err = "";
    child.stdout.setEncoding("utf8").on("data", (s) => (buf += s));
    child.stderr.setEncoding("utf8").on("data", (s) => (err += s));
    child.on("error", fail);
    child.on("close", (code) => {
      const events = buf.split("\n").flatMap((s) => {
        try {
          return [JSON.parse(s)];
        } catch {
          return [];
        }
      });
      const result = events
        .filter((x) => x.type === "text")
        .map((x) => x.part.text)
        .join("\n");
      if (code !== 0 || !result)
        fail(
          Error(
            (
              events.find((x) => x.type === "error")?.error?.data?.message ||
              err ||
              buf.slice(-150) ||
              "empty response"
            ).slice(0, 180),
          ),
        );
      else ok(result);
    });
  });
}
