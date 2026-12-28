import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// Always rebuild the native UI from this source before packaging.
const root = fileURLToPath(new URL("../", import.meta.url));
const destination = process.argv[2];
if (!destination) {
  throw new Error("Usage: node scripts/package.mjs <new-package-directory>");
}
await import("./build.mjs");
await fs.mkdir(destination, { recursive: false });
const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
const manifest = JSON.parse(
  await fs.readFile(path.join(root, "dist/openclaw.plugin.json"), "utf8"),
);
await build({
  entryPoints: [path.join(root, "index.ts")],
  outfile: path.join(destination, "dist", "index.js"),
  platform: "node",
  format: "esm",
  target: "node24",
  bundle: true,
  external: ["openclaw/plugin-sdk/*"],
});
const assets = path.dirname(manifest.controlUi.entry);
await fs.cp(path.join(root, assets), path.join(destination, assets), { recursive: true });
for (const name of ["README.md", "LICENSE", "THIRD_PARTY_NOTICES.md", "CHANGELOG.md"]) {
  await fs.copyFile(path.join(root, name), path.join(destination, name));
}
await fs.writeFile(
  path.join(destination, "openclaw.plugin.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
await fs.writeFile(
  path.join(destination, "package.json"),
  JSON.stringify(
    {
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      type: "module",
      license: pkg.license,
      engines: pkg.engines,
      files: [
        "openclaw.plugin.json",
        "dist",
        "README.md",
        "LICENSE",
        "THIRD_PARTY_NOTICES.md",
        "CHANGELOG.md",
      ],
      openclaw: {
        extensions: ["./dist/index.js"],
        compat: pkg.openclaw.compat,
        build: pkg.openclaw.build,
      },
    },
    null,
    2,
  ) + "\n",
);
console.log(path.resolve(destination));
