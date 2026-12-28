import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { transform } from "@solidjs/compiler";

const root = fileURLToPath(new URL("../", import.meta.url));
const manifest = JSON.parse(await fs.readFile(path.join(root, "openclaw.plugin.json"), "utf8"));
const output = await build({
  absWorkingDir: root,
  entryPoints: ["src/control-ui.tsx"],
  outfile: path.join(root, "dist/control-ui/build/index.js"),
  bundle: true,
  write: false,
  platform: "browser",
  format: "esm",
  target: "es2022",
  minify: true,
  legalComments: "inline",
  metafile: true,
  plugins: [
    {
      name: "solid-local-errors",
      setup(builder) {
        // Use Solid's ordinary Error path, not its V8 stack suppression:
        // the Control UI shares Error with the host and other plugins.
        builder.onLoad({ filter: /@solidjs\/signals\/dist\/prod\/core\/error\.js$/ }, async ({ path }) => {
          const source = await fs.readFile(path, "utf8");
          const optimization = `const o = Error;
        const t = o.stackTraceLimit;
        if (t !== undefined) o.stackTraceLimit = 0;
        super();
        if (t !== undefined) o.stackTraceLimit = t;`;
          return { contents: source.replace(optimization, "super();"), loader: "js" };
        });
      },
    },
    {
      name: "solid",
      setup(builder) {
        builder.onLoad({ filter: /\.tsx$/ }, async ({ path: sourcePath }) => ({
          contents: transform(await fs.readFile(sourcePath, "utf8"), {
            filename: sourcePath,
            generate: "dom",
            dev: false,
            sourceMap: false,
          }).code,
          loader: "ts",
          resolveDir: path.dirname(sourcePath),
        }));
      },
    },
  ],
});
if (output.outputFiles.some((file) => file.text.includes("stackTraceLimit"))) {
  throw new Error("Review Solid stack handling before shipping the shared Control UI bundle.");
}
const files = output.outputFiles.map((file) => ({
  name: path.basename(file.path),
  contents: file.contents,
}));
const hash = createHash("sha256");
for (const file of files.toSorted((a, b) => a.name.localeCompare(b.name))) {
  hash.update(`${file.name}\0${file.contents.length}\0`).update(file.contents);
}
const directory = `dist/control-ui/${hash.digest("hex")}`;
await fs.mkdir(path.join(root, directory), { recursive: true });
for (const file of files) await fs.writeFile(path.join(root, directory, file.name), file.contents);
await fs.writeFile(
  path.join(root, "dist/openclaw.plugin.json"),
  JSON.stringify(
    {
      ...manifest,
      controlUi: { entry: `${directory}/index.js`, styles: [`${directory}/index.css`] },
    },
    null,
    2,
  ) + "\n",
);
await fs.writeFile(
  path.join(root, "dist/build-inputs.json"),
  JSON.stringify(output.metafile, null, 2) + "\n",
);
console.log(directory);
