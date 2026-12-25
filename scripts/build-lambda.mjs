// Bundles every entry in lambda/ into one file, so that a cold function reads
// one file instead of several hundred. Writes the content of the deployment
// package to dist/.
import { build } from "esbuild";
import { cpSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "dist");
rmSync(out, { recursive: true, force: true });

await build({
  absWorkingDir: root,
  entryPoints: readdirSync(path.join(root, "lambda")).map((file) => `lambda/${file}`),
  outdir: path.join(out, "lambda"),
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  // Function names stay as they are, so stack traces in the logs can be read.
  minifyWhitespace: true,
  minifySyntax: true,
  // Loads a compiled binary from its own folder.
  external: ["bcrypt"],
  // The app is CommonJS, and an ES module has none of these.
  banner: {
    js: [
      'import { createRequire as createBundleRequire } from "node:module";',
      "const require = createBundleRequire(import.meta.url);",
      "const __filename = import.meta.filename, __dirname = import.meta.dirname;",
    ].join("\n"),
  },
  logLevel: "warning",
});

// Lambda runs on linux-x64, so the binaries for other systems stay out.
function copyPackage(name, require) {
  const from = path.dirname(require.resolve(`${name}/package.json`));
  cpSync(from, path.join(out, "node_modules", name), {
    recursive: true,
    dereference: true,
    filter: (file) => {
      const [folder, target] = path.relative(from, file).split(path.sep);
      return folder !== "node_modules" && (folder !== "prebuilds" || !target || target === "linux-x64");
    },
  });
  return createRequire(path.join(from, "package.json"));
}
const fromBcrypt = copyPackage("bcrypt", createRequire(import.meta.url));
copyPackage("node-gyp-build", fromBcrypt);
