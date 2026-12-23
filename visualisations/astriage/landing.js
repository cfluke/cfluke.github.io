"use strict";
const feedback = document.getElementById("landing-feedback");
function report(message) { feedback.textContent = message; }
function readFile(file, mode) { return mode === "text" ? file.text() : file.arrayBuffer(); }
function parseFloatFITS(buffer, filename, low, high, mapping) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 2880) throw new Error("File is too short to be FITS.");
  const decoder = new TextDecoder("ascii");
  const header = {};
  let endAt = -1;
  for (let offset = 0; offset + 80 <= bytes.length; offset += 80) {
    const card = decoder.decode(bytes.subarray(offset, offset + 80));
    const key = card.slice(0, 8).trim();
    if (key === "END") { endAt = offset + 80; break; }
    if (card[8] === "=") header[key] = card.slice(10).split("/")[0].trim().replace(/^'|'$/g, "").trim();
  }
  if (endAt < 0) throw new Error("FITS END header card not found.");
  if (Number(header.BITPIX) !== -32 || Number(header.NAXIS) !== 2) throw new Error("Only uncompressed 2D BITPIX=-32 FITS images are supported.");
  if (header.XTENSION || header.ZIMAGE === "T") throw new Error("Compressed or extension images are not supported yet.");
  const width = Number(header.NAXIS1), height = Number(header.NAXIS2);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) throw new Error("Invalid FITS image dimensions.");
  const start = Math.ceil(endAt / 2880) * 2880;
  if (start + width * height * 4 > bytes.length) throw new Error("FITS pixel data are incomplete.");
  const cutW = Math.min(width, 2000), cutH = Math.min(height, 2000);
  const x0 = Math.floor((width - cutW) / 2), y0 = Math.floor((height - cutH) / 2);
  const view = new DataView(buffer);
  const pixels = new Float32Array(cutW * cutH);
  const bscale = header.BSCALE === undefined ? 1 : Number(header.BSCALE);
  const bzero = header.BZERO === undefined ? 0 : Number(header.BZERO);
  for (let y = 0; y < cutH; y++) {
    for (let x = 0; x < cutW; x++) {
      pixels[y * cutW + x] = view.getFloat32(start + ((y + y0) * width + x + x0) * 4, false) * bscale + bzero;
    }
  }
  return { type: "fits", source: { width: cutW, height: cutH, pixels, filename, cutout: {x:x0,y:y0,width:cutW,height:cutH}, originalSize:{width,height} }, root: { low, high, mapping } };
}
function validateProject(data) {
  if (!data || data.format !== "astriage-project" || data.version !== 1 || !data.source || !Array.isArray(data.nodes)) throw new Error("Not a supported astriage project.");
  if (data.nodes.length < 1 || data.nodes.length > 20000) throw new Error("Invalid project node count.");
  if (!Number.isInteger(data.source.width) || !Number.isInteger(data.source.height) || data.source.width < 1 || data.source.height < 1 || data.source.width > 2000 || data.source.height > 2000) throw new Error("Invalid source dimensions.");
  if (!Array.isArray(data.source.pixels) || data.source.pixels.length !== data.source.width * data.source.height) throw new Error("Invalid project pixel array.");
  const ids = new Set(data.nodes.map(n => n.id));
  if (ids.size !== data.nodes.length || !ids.has("R0")) throw new Error("Invalid representation IDs.");
  for (const n of data.nodes) {
    if (typeof n.id !== "string" || !/^R\d+$/.test(n.id) || (n.parentId !== null && !ids.has(n.parentId))) throw new Error("Invalid node ancestry.");
    if (!Array.isArray(n.children) || n.children.length > 2 || n.children.some(id => !ids.has(id))) throw new Error("Invalid node children.");
  }
  return data;
}
async function launch(payload) { await storeLaunch(payload); window.location.href = "explorer.html"; }
document.getElementById("start-mock").addEventListener("click", async () => {
  try { report("Preparing mock image..."); await launch({type:"mock"}); } catch(e) { report(e.message); }
});
document.getElementById("start-fits").addEventListener("click", async () => {
  try {
    const file = document.getElementById("fits-file").files[0];
    if (!file) throw new Error("Choose a FITS file first.");
    const low = Number(document.getElementById("root-low").value);
    const high = Number(document.getElementById("root-high").value);
    if (!Number.isFinite(low) || !Number.isFinite(high) || low < 0 || high > 100 || low >= high) throw new Error("Choose valid lower and upper percentiles.");
    report("Reading FITS image...");
    await launch(parseFloatFITS(await readFile(file, "array"), file.name, low, high, document.getElementById("root-mapping").value));
  } catch(e) { report(e.message); }
});
document.getElementById("start-project").addEventListener("click", async () => {
  try {
    const file = document.getElementById("project-file").files[0];
    if (!file) throw new Error("Choose a project JSON file first.");
    report("Reading project...");
    const project = validateProject(JSON.parse(await readFile(file,"text")));
    await launch({type:"project", project});
  } catch(e) { report(e.message); }
});


document.getElementById("start-random").addEventListener("click", async () => {
  try {
    report("Preparing complete depth-8 tree...");
    await launch({type:"random-tree",depth:8});
  } catch(error) { report(error.message); }
});
