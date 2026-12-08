// Bundles the TUI into one file, dist/tui.mjs, with every dependency in it:
// core's image and process mode run it with their Node, no node_modules.
import { build } from "esbuild";

await build({
  entryPoints: ["src/main.tsx"],
  outfile: "dist/tui.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  jsx: "automatic",
  minify: true,
  sourcemap: false,
  legalComments: "none",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      // Ink loads React DevTools only with DEV=true; an empty stand-in keeps it out of the bundle
      name: "no-devtools",
      setup(b) {
        b.onResolve({ filter: /^react-devtools-core$/ }, () => ({ path: "react-devtools-core", namespace: "stub" }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export default { initialize() {}, connectToDevTools() {} };" }));
      },
    },
  ],
  // CommonJS dependencies (react, signal-exit) call require() for Node's own modules
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "warning",
});
