import { defineConfig, type Plugin } from "vite";
import vue from "@vitejs/plugin-vue";
import { resolve } from "node:path";
import { generateClipPaths } from "@m3e/web/core";

// Both M3E components align the same static SVG paths on every document load.
// Keep the library's point ordering, indicator scaling and Lit styles intact.
function precomputeShapePaths(): Plugin {
  const initializer = `let shapes = new Array();
const indexMap = new Map();
for (const key in SHAPE_PATHS) {
  shapes.push(SHAPE_PATHS[key]);
  indexMap.set(key, shapes.length - 1);
}
const _ShapePolygon = {};
shapes = generateClipPaths(shapes, 300);`;
  return {
    name: "monica-m3e-shape-paths",
    apply: "build",
    enforce: "pre",
    transform(source, id) {
      if (!/\/@m3e\/web\/dist\/(shape|loading-indicator)\.js$/.test(id)) return;
      const code = source.replace(/\r\n/g, "\n");
      const paths = code.match(/const SHAPE_PATHS = (\{[^;]+\});\n/);
      // Only fold the known initializer. Review the input order on dependency upgrades.
      if (!paths || !code.includes(paths[0] + initializer)) this.error(`Unexpected M3E shape initializer in ${id}`);
      const svg: Record<string, string> = JSON.parse(paths[1].replace(/^(\s+)(\w+):/gm, '$1"$2":'));
      const polygons = generateClipPaths(Object.values(svg), 300);
      const replacement = `const shapes = ${JSON.stringify(polygons)};
const indexMap = new Map(${JSON.stringify(Object.keys(svg).map((key, i) => [key, i]))});
const _ShapePolygon = {};`;
      return code.replace(paths[0] + initializer, replacement);
    }
  };
}

export default defineConfig({
  plugins: [
    precomputeShapePaths(),
    vue({
      template: {
        compilerOptions: {
          isCustomElement: (tag) => tag.startsWith("m3e-")
        }
      }
    })
  ],
  base: "./",
  build: {
    outDir: process.env.MONICA_BUILD_OUT_DIR || "dist",
    modulePreload: false,
    rollupOptions: {
      input: {
        manager: resolve(__dirname, "index.html"),
        popup: resolve(__dirname, "popup.html"),
        passkeyVerify: resolve(__dirname, "passkey-verify.html"),
        autofillPicker: resolve(__dirname, "autofill-picker.html")
      }
    }
  },
  server: {
    port: 5173
  }
});
