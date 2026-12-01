import { build } from "esbuild";
import { rmSync } from "node:fs";

const functions = ["processor", "history", "upload-url", "db-query"];

rmSync("dist", { recursive: true, force: true });

await Promise.all(
  functions.map((name) =>
    build({
      entryPoints: [`src/${name}.ts`],
      outfile: `dist/${name}/index.mjs`,
      bundle: true,
      platform: "node",
      target: "node22",
      format: "esm",
      minify: false,
      sourcemap: false,
      external: ["pg-native"],
      banner: { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" },
    }),
  ),
);

console.log(`built: ${functions.join(", ")}`);
