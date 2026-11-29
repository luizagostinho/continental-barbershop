import sharp from "sharp";

async function extractLogo() {
  const input = "C:/Users/parad/Downloads/continental.webp";
  const output = "C:/Users/parad/OneDrive/Documentos/Estudos/Projetos/barbearia/public/brand/continental.png";
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const seen = new Uint8Array(width * height);
  const queue = [];
  const isBackground = (pixel) => {
    const offset = pixel * 4;
    const colors = [data[offset], data[offset + 1], data[offset + 2]];
    return Math.min(...colors) > 232 && Math.max(...colors) - Math.min(...colors) < 18;
  };

  for (let x = 0; x < width; x += 1) queue.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y += 1) queue.push(y * width, (y + 1) * width - 1);
  for (let index = 0; index < queue.length; index += 1) {
    const pixel = queue[index];
    if (pixel < 0 || pixel >= width * height || seen[pixel] || !isBackground(pixel)) continue;
    seen[pixel] = 1;
    data[pixel * 4 + 3] = 0;
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    if (x > 0) queue.push(pixel - 1);
    if (x < width - 1) queue.push(pixel + 1);
    if (y > 0) queue.push(pixel - width);
    if (y < height - 1) queue.push(pixel + width);
  }

  await sharp(data, { raw: info })
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 8 })
    .png()
    .toFile(output);
  console.log(`Created ${output}`);
}

extractLogo().catch((error) => { console.error(error); process.exit(1); });
