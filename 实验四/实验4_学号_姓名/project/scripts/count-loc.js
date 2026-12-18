import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";

const extensions = new Set([".js", ".jsx", ".css"]);

async function collect(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await collect(path)));
    else if (extensions.has(extname(entry.name))) files.push(path);
  }
  return files;
}

const files = await collect("src");
let total = 0;
for (const file of files) {
  const content = await readFile(file, "utf8");
  const count = content.split(/\r?\n/u).filter((line) => line.trim()).length;
  total += count;
  console.log(`${String(count).padStart(5)}  ${file}`);
}
console.log(`${String(total).padStart(5)}  total non-blank source lines`);

