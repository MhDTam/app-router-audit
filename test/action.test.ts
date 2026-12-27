import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ACTION_YML_PATH = path.join(ROOT_DIR, "action.yml");
const BIN_PATH = path.join(ROOT_DIR, "bin/app-router-audit.js");

function extractRunBlocks(yaml: string): string[] {
  const lines = yaml.split(/\r?\n/);
  const blocks: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const match = /^(\s*)run:\s*\|/.exec(lines[i]!);
    if (!match) continue;
    const baseIndent = match[1]!.length;
    const body: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j]!;
      if (line.trim() === "") {
        body.push("");
        continue;
      }
      const indent = /^(\s*)/.exec(line)![1]!.length;
      if (indent <= baseIndent) break;
      body.push(line);
      i = j;
    }
    blocks.push(body.join("\n"));
  }

  return blocks;
}

describe("GitHub Action (action.yml)", () => {
  const actionYml = fs.readFileSync(ACTION_YML_PATH, "utf8");

  it("defines required metadata, branding, composite runtime, and outputs", () => {
    assert.match(actionYml, /^name:\s*'App Router Audit'/m);
    assert.match(actionYml, /^description:\s*'.+'/m);
    assert.match(actionYml, /^branding:\s*$/m);
    assert.match(actionYml, /^\s+using:\s*'composite'/m);
    assert.match(actionYml, /^\s+exit-code:\s*$/m);
    assert.match(actionYml, /^\s+sarif-file:\s*$/m);
  });

  it("never interpolates untrusted GitHub expressions directly inside run blocks", () => {
    const runBlocks = extractRunBlocks(actionYml);
    assert.ok(runBlocks.length >= 2, "expected composite run blocks in action.yml");

    for (const block of runBlocks) {
      assert.doesNotMatch(
        block,
        /\$\{\{/,
        "pass action inputs and step outputs through env: instead of interpolating ${{ ... }} in shell scripts",
      );
    }
  });

  it("only passes CLI flags documented by app-router-audit --help", () => {
    const help = spawnSync(process.execPath, [BIN_PATH, "--help"], { encoding: "utf8" });
    assert.equal(help.status, 0, help.stderr);

    const runBlocks = extractRunBlocks(actionYml).join("\n");
    const cliFlags = [...runBlocks.matchAll(/"(--[a-z-]+)"/g)].map((m) => m[1]!);
    const uniqueFlags = [...new Set(cliFlags)];
    assert.ok(uniqueFlags.length > 0, "expected CLI flags in action.yml run blocks");

    for (const flag of uniqueFlags) {
      assert.ok(help.stdout.includes(flag), `CLI flag '${flag}' from action.yml is missing from --help output`);
    }
  });
});
