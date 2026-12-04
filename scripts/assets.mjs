// Keep the published site self-contained, including model shards and WASM binaries.
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
const output = "public/vendor";
await mkdir(output, { recursive: true });
await cp("node_modules/@spotify/basic-pitch/model", output + "/basic-pitch", {
  recursive: true,
});
const wasm = "node_modules/@tensorflow/tfjs-backend-wasm/dist";
await mkdir(output + "/wasm", { recursive: true });
for (const item of await readdir(wasm)) {
  if (item.endsWith(".wasm"))
    await cp(wasm + "/" + item, output + "/wasm/" + item);
}
const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
const notices = [];
for (const [dir, pkg] of Object.entries(lock.packages)) {
  if (!dir || pkg.dev) continue;
  for (const file of await readdir(dir)) {
    if (/^(licen[sc]e|notice|copying)([.-].*)?$/i.test(file)) {
      notices.push(
        dir +
          " " +
          pkg.version +
          " / " +
          file +
          "\n" +
          (await readFile(dir + "/" + file, "utf8")),
      );
    }
  }
}
await writeFile(output + "/THIRD-PARTY.txt", notices.join("\n\n"));
