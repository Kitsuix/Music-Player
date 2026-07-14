import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const outDir = path.resolve("assets");
const source = path.join(outDir, "kitsune-mark.png");
const pngPath = path.join(outDir, "icon.png");

if (!fs.existsSync(source)) throw new Error(`Missing logo source: ${source}`);

const resizeScript = [
  "Add-Type -AssemblyName System.Drawing",
  `$source=[System.Drawing.Image]::FromFile('${source.replaceAll("'", "''")}')`,
  "$canvas=New-Object System.Drawing.Bitmap 256,256",
  "$graphics=[System.Drawing.Graphics]::FromImage($canvas)",
  "$graphics.Clear([System.Drawing.Color]::FromArgb(16,20,29))",
  "$graphics.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic",
  "$graphics.DrawImage($source,0,0,256,256)",
  `$canvas.Save('${pngPath.replaceAll("'", "''")}',[System.Drawing.Imaging.ImageFormat]::Png)`,
  "$graphics.Dispose(); $canvas.Dispose(); $source.Dispose()"
].join("; ");

const result = spawnSync("powershell.exe", ["-NoProfile", "-Command", resizeScript], { stdio: "inherit" });
if (result.status !== 0) throw new Error("Could not resize the Windows app icon.");

const png = fs.readFileSync(pngPath);
const icoHead = Buffer.alloc(22);
icoHead.writeUInt16LE(0, 0);
icoHead.writeUInt16LE(1, 2);
icoHead.writeUInt16LE(1, 4);
icoHead.writeUInt16LE(1, 10);
icoHead.writeUInt16LE(32, 12);
icoHead.writeUInt32LE(png.length, 14);
icoHead.writeUInt32LE(22, 18);
fs.writeFileSync(path.join(outDir, "icon.ico"), Buffer.concat([icoHead, png]));
