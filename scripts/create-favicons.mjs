import sharp from "sharp";
import { fileURLToPath } from "node:url";

const logo = fileURLToPath(new URL("../public/brand/continental.png", import.meta.url));
const appDir = fileURLToPath(new URL("../src/app/", import.meta.url));

await sharp(logo)
  .resize(512, 512, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toFile(`${appDir}/icon.png`);

await sharp(logo)
  .resize(180, 180, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toFile(`${appDir}/apple-icon.png`);

console.log("Created Next.js icon.png and apple-icon.png from the transparent Continental logo.");
