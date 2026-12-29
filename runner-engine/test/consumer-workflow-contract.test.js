import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const reusableWorkflowUrl = new URL("../../.github/workflows/runner-build.yml", import.meta.url);
const consumerWorkflowUrl = new URL("../consumer-workflow.example.yml", import.meta.url);

test("private build workflow targets only the unique Runner-host self-hosted worker", async () => {
  const workflow = await readFile(reusableWorkflowUrl, "utf8");
  assert.match(
    workflow,
    /runs-on:\s*\[self-hosted,\s*linux,\s*"\$\{\{\s*inputs\.kit_runner_label\s*\}\}"\]/,
  );
  assert.doesNotMatch(workflow, /runs-on:\s*(ubuntu|windows|macos)-/);
});

test("setup-node receives the supported node-version action input", async () => {
  const workflow = await readFile(reusableWorkflowUrl, "utf8");
  const setupNode = workflow.match(/- name: Set up Node\.js([\s\S]*?)(?=\n      - name:|$)/)?.[1];
  assert.ok(setupNode, "Set up Node.js step must exist");
  assert.match(setupNode, /^\s+node-version:\s*\$\{\{\s*inputs\.node_version\s*\}\}/m);
  assert.doesNotMatch(setupNode, /^\s+node_version:/m);
});

test("private consumer workflow is a dispatch-only wrapper", async () => {
  const workflow = await readFile(consumerWorkflowUrl, "utf8");
  assert.match(workflow, /uses:\s+znth8\/Runner\/\.github\/workflows\/runner-build\.yml@main/);
  assert.doesNotMatch(workflow, /^\s*runs-on:/m);
});
