// Compiles src/**/*.sol with the npm solc (no compiler download needed) into artifacts/<Contract>.json.
import solc from "solc";
import { readFileSync, readdirSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";

const files = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : f.endsWith(".sol") ? [join(d, f)] : []));
const sources = Object.fromEntries(files("src").map((f) => [f, { content: readFileSync(f, "utf8") }]));
const input = {
  language: "Solidity",
  sources,
  settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "paris", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
};
const findImports = (p) => { try { return { contents: readFileSync(join("node_modules", p), "utf8") }; } catch { return { error: `not found: ${p}` }; } };
const out = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));
const errors = (out.errors ?? []).filter((e) => e.severity === "error");
for (const e of out.errors ?? []) console.error(e.formattedMessage);
if (errors.length) process.exit(1);
mkdirSync("artifacts", { recursive: true });
for (const [, contracts] of Object.entries(out.contracts)) {
  for (const [name, c] of Object.entries(contracts)) {
    writeFileSync(join("artifacts", `${name}.json`), JSON.stringify({ abi: c.abi, bytecode: "0x" + c.evm.bytecode.object }));
  }
}
console.log("compiled:", Object.values(out.contracts).flatMap((c) => Object.keys(c)).join(", "), `(solc ${solc.version()})`);
