/**
 * The release tarball must hold every file that package.json "exports" names,
 * for the root, ./voices and ./espeak entry points, with their type files.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
// npm 10 prints a list, npm 12 an object keyed by package name.
const [{ files }] = Object.values(
  JSON.parse(
    execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
      encoding: "utf8",
    }),
  ),
) as { files: { path: string }[] }[];
const packed = new Set<string>(files.map((f) => f.path));

for (const entry of [".", "./voices", "./espeak"]) {
  for (const [condition, target] of Object.entries<string>(pkg.exports[entry])) {
    test(`tarball holds ${entry} ${condition}: ${target}`, () => {
      assert.ok(packed.has(target.replace(/^\.\//, "")), `${target} is missing`);
    });
  }
}
