import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

test("egress gateway starts with a non-empty allowlist", async (t) => {
  const script = new URL("../egress-gateway.js", import.meta.url);
  const child = spawn(process.execPath, [script.pathname], {
    env: { ...process.env, KIT_EGRESS_ALLOWED_HOSTS: '["example.com"]', KIT_EGRESS_PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", chunk => { stdout += chunk; });
  child.stderr.on("data", chunk => { stderr += chunk; });
  t.after(() => { if (child.exitCode === null) child.kill("SIGTERM"); });
  const ready = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("EGRESS_GATEWAY_START_TIMEOUT: " + stderr)), 3000);
    child.stdout.on("data", () => {
      const line = stdout.split("\n").find(value => value.includes('"gateway_ready"'));
      if (line) { clearTimeout(timeout); try { resolve(JSON.parse(line)); } catch (error) { reject(error); } }
    });
    child.once("exit", code => { clearTimeout(timeout); reject(new Error("EGRESS_GATEWAY_EXIT_" + code + ": " + stderr)); });
  });
  assert.equal(ready.event, "gateway_ready");
  assert.ok(ready.port > 0 && ready.port <= 65535);
  assert.equal(ready.allowlistCount, 1);
});
