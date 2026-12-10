import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";

await build({
  entryPoints: ["ui/popup.jsx"],
  outfile: "extension/popup.js",
  bundle: true,
  minify: true,
  format: "esm",
  jsx: "automatic",
  target: "chrome148",
  define: { "process.env.NODE_ENV": '"production"' },
  legalComments: "eof",
});

const files = {
  react: "LICENSE", "react-dom": "LICENSE", scheduler: "LICENSE",
  "@animate-ui/react": "LICENSE.md", motion: "LICENSE.md", "framer-motion": "LICENSE.md",
  "motion-dom": "LICENSE.md", "motion-utils": "LICENSE.md", tslib: "LICENSE.txt",
};
const licenses = await Promise.all(Object.entries(files).map(async ([name, file]) => {
  const text = await readFile(`node_modules/${name}/${file}`, "utf8");
  return `${name}\n\n${text.trim()}\n`;
}));
const gsapReadme = await readFile("node_modules/gsap/README.md", "utf8");
licenses.push("gsap\n\n" + gsapReadme.split("### License").at(-1).trim() + "\n");
await writeFile("extension/vendor/POPUP-LICENSES.txt", licenses.join("\n"));
