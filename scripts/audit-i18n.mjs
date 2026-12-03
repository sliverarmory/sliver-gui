// Review aid for application-owned copy that still appears directly in TSX.
// This is intentionally an inventory, not a gate: server data and technical
// identifiers need human review before deciding whether to translate them.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import babelParser from "@babel/parser";

const root = path.resolve("src/renderer/src");
const exposedAttributes = new Set([
  "alt", "aria-description", "aria-label", "ariaLabel", "description",
  "label", "placeholder", "textValue", "title", "tooltip",
]);
const details = process.argv.includes("--details");
const matches = [];

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "i18n" && entry.name !== "__snapshots__") await walk(filename);
    } else if (entry.name.endsWith(".tsx") && !entry.name.includes(".test.") && !entry.name.includes(".spec.")) {
      const source = babelParser.parse(await readFile(filename, "utf8"), {
        sourceType: "module",
        plugins: ["typescript", "jsx"],
      });
      const add = (node, kind, value) => {
        const text = value.replace(/\s+/gu, " ").trim();
        if (!/[\p{L}]{2,}/u.test(text)) return;
        const line = node.loc.start.line;
        matches.push({ file: path.relative(process.cwd(), filename), line, kind, text });
      };
      const visit = (node) => {
        if (node.type === "JSXText") add(node, "text", node.value);
        if (node.type === "JSXAttribute" && exposedAttributes.has(node.name.name) && node.value?.type === "StringLiteral") {
          add(node, node.name.name, node.value.value);
        }
        if (node.type === "JSXExpressionContainer" && node.expression?.type === "StringLiteral") {
          add(node, "expression", node.expression.value);
        }
        if (node.type === "CallExpression" && node.callee?.type === "MemberExpression" && node.callee.object?.name === "toast") {
          const first = node.arguments?.[0];
          if (first?.type === "StringLiteral") add(first, "toast", first.value);
        }
        for (const value of Object.values(node)) {
          if (Array.isArray(value)) {
            for (const child of value) if (child && typeof child === "object" && typeof child.type === "string") visit(child);
          } else if (value && typeof value === "object" && typeof value.type === "string") {
            visit(value);
          }
        }
      };
      visit(source);
    }
  }
}

await walk(root);
matches.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
if (details) {
  for (const item of matches) console.log(`${item.file}:${item.line} [${item.kind}] ${item.text}`);
} else {
  const counts = new Map();
  for (const item of matches) counts.set(item.file, (counts.get(item.file) ?? 0) + 1);
  for (const [file, count] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`${String(count).padStart(4)} ${file}`);
  console.log(`${matches.length} review candidates in ${counts.size} files`);
}
