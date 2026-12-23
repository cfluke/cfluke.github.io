"use strict";

const IMAGE_SIZE = 600;
const MAX_REFERENCE_PANELS = 4;
const DEFAULT_ASINH_SOFTENING = 0.08;

const TREE_LEFT = 115;
const TREE_TOP = 100;
const LEVEL_GAP = 235;
const ROW_GAP = 235;
const FRONTIER_GAP = 230;
const STAGE_PADDING = 120;

const representations = new Map();
const openNodeIds = new Set();
const inspectionOrder = [];
const referenceColours = new Map();
let histogramLog = false;
let histogramBins = 256;
let histogramSortedCache = null;
let currentRepresentationId = "R0";
let nextRepresentationNumber = 1;
let feedbackTimer = null;

function createSyntheticSource() {
  const width = IMAGE_SIZE;
  const height = IMAGE_SIZE;
  const pixels = new Float32Array(width * height);
  let seed = 123456789;

  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = 0.006 + random() * 0.012;
  }

  for (let i = 0; i < 180; i++) {
    const x = random() * width;
    const y = random() * height;
    const brightness = 0.14 + Math.pow(random(), 3) * 0.86;
    const sigma = 0.7 + random() * 1.6;
    addGaussianSource(pixels, width, height, x, y, brightness, sigma, sigma, 0);
  }

  addGaussianSource(pixels, width, height, width * 0.58, height * 0.47, 0.75, 42, 14, -0.38);
  addGaussianSource(pixels, width, height, width * 0.58, height * 0.47, 0.18, 88, 28, -0.38);
  clampPixels(pixels);

  return { width: width, height: height, pixels: pixels };
}

function addGaussianSource(pixels, width, height, centreX, centreY, amplitude, sigmaX, sigmaY, angle) {
  const extent = Math.ceil(Math.max(sigmaX, sigmaY) * 4);
  const minX = Math.max(0, Math.floor(centreX - extent));
  const maxX = Math.min(width - 1, Math.ceil(centreX + extent));
  const minY = Math.max(0, Math.floor(centreY - extent));
  const maxY = Math.min(height - 1, Math.ceil(centreY + extent));
  const cosAngle = Math.cos(angle);
  const sinAngle = Math.sin(angle);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x - centreX;
      const dy = y - centreY;
      const rotatedX = dx * cosAngle - dy * sinAngle;
      const rotatedY = dx * sinAngle + dy * cosAngle;
      const xTerm = (rotatedX * rotatedX) / (sigmaX * sigmaX);
      const yTerm = (rotatedY * rotatedY) / (sigmaY * sigmaY);
      pixels[y * width + x] += amplitude * Math.exp(-0.5 * (xTerm + yTerm));
    }
  }
}

function clampPixels(pixels) {
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = Math.max(0, Math.min(1, pixels[i]));
  }
}

let syntheticSource = createSyntheticSource();
let sourceKind = "mock";
let sourceMetadata = {};
let rootCache = null;

representations.set("R0", {
  id: "R0",
  parentId: null,
  children: [],
  operation: "synthetic-root",
  parameters: {},
  comparison: null,
  label: "Synthetic astronomical field",
  tags: [],
  note: ""
});
openNodeIds.add("R0");

function copyImage(image) {
  return { width: image.width, height: image.height, pixels: new Float32Array(image.pixels) };
}

function normaliseImage(image) {
  let minimum = Infinity;
  let maximum = -Infinity;

  for (let i = 0; i < image.pixels.length; i++) {
    const value = image.pixels[i];
    if (value < minimum) minimum = value;
    if (value > maximum) maximum = value;
  }

  const range = maximum - minimum;
  if (!Number.isFinite(range) || range <= 0) {
    image.pixels.fill(0);
    return image;
  }

  for (let i = 0; i < image.pixels.length; i++) {
    image.pixels[i] = (image.pixels[i] - minimum) / range;
  }
  return image;
}

function transformLinear(image) {
  return normaliseImage(copyImage(image));
}

function transformLog(image) {
  const output = copyImage(image);
  const scale = 100;
  const denominator = Math.log1p(scale);
  for (let i = 0; i < output.pixels.length; i++) {
    output.pixels[i] = Math.log1p(scale * Math.max(0, output.pixels[i])) / denominator;
  }
  return normaliseImage(output);
}

function transformSqrt(image) {
  const output = copyImage(image);
  for (let i = 0; i < output.pixels.length; i++) {
    output.pixels[i] = Math.sqrt(Math.max(0, output.pixels[i]));
  }
  return normaliseImage(output);
}

function transformIdentity(image) {
  return copyImage(image);
}

function transformInvert(image) {
  const output = copyImage(image);
  for (let i = 0; i < output.pixels.length; i++) output.pixels[i] = 1 - output.pixels[i];
  return normaliseImage(output);
}

function transformGamma(image, gamma) {
  const output = normaliseImage(copyImage(image));
  let g = Number(gamma);
  if (!Number.isFinite(g) || g <= 0) g = 0.5;
  for (let i = 0; i < output.pixels.length; i++) {
    output.pixels[i] = Math.pow(Math.max(0, output.pixels[i]), g);
  }
  return normaliseImage(output);
}

function transformClip(image, low, high) {
  const output = copyImage(image);
  let lo = Number(low);
  let hi = Number(high);
  if (!Number.isFinite(lo)) lo = 0.02;
  if (!Number.isFinite(hi)) hi = 0.98;
  lo = Math.max(0, Math.min(1, lo));
  hi = Math.max(lo + 0.0001, Math.min(1, hi));
  for (let i = 0; i < output.pixels.length; i++) {
    output.pixels[i] = Math.max(lo, Math.min(hi, output.pixels[i]));
  }
  return normaliseImage(output);
}

function transformGaussian(image, sigma) {
  let s = Number(sigma);
  if (!Number.isFinite(s) || s <= 0) s = 1.2;
  const radius = Math.max(1, Math.min(8, Math.ceil(s * 3)));
  const kernel = [];
  let total = 0;
  for (let i = -radius; i <= radius; i++) {
    const value = Math.exp(-(i * i) / (2 * s * s));
    kernel.push(value);
    total += value;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= total;

  const width = image.width;
  const height = image.height;
  const temp = new Float32Array(image.pixels.length);
  const out = new Float32Array(image.pixels.length);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        const xx = Math.max(0, Math.min(width - 1, x + k));
        sum += image.pixels[y * width + xx] * kernel[k + radius];
      }
      temp[y * width + x] = sum;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        const yy = Math.max(0, Math.min(height - 1, y + k));
        sum += temp[yy * width + x] * kernel[k + radius];
      }
      out[y * width + x] = sum;
    }
  }
  return normaliseImage({ width: width, height: height, pixels: out });
}

function transformAsinh(image, softening) {
  const output = copyImage(image);
  let s = Number(softening);
  if (!Number.isFinite(s) || s <= 0) s = DEFAULT_ASINH_SOFTENING;
  const denominator = Math.asinh(1 / s);
  for (let i = 0; i < output.pixels.length; i++) {
    output.pixels[i] = Math.asinh(Math.max(0, output.pixels[i]) / s) / denominator;
  }
  return normaliseImage(output);
}

function transformFitsRoot(image, parameters) {
  const valid = [];
  for (const value of image.pixels) if (Number.isFinite(value)) valid.push(value);
  if (!valid.length) return { width:image.width, height:image.height, pixels:new Float32Array(image.pixels.length) };
  valid.sort(function(a,b){ return a-b; });
  function percentile(p) {
    const index = Math.min(valid.length - 1, Math.max(0, Math.floor((valid.length - 1) * p / 100)));
    return valid[index];
  }
  const lo = percentile(parameters.low), hi = percentile(parameters.high);
  const output = copyImage(image);
  const range = hi - lo;
  for (let i=0;i<output.pixels.length;i++) {
    const v = output.pixels[i];
    output.pixels[i] = Number.isFinite(v) && range > 0 ? Math.max(0,Math.min(1,(v-lo)/range)) : 0;
  }
  if (parameters.mapping === "asinh") return transformAsinh(output, DEFAULT_ASINH_SOFTENING);
  if (parameters.mapping === "sqrt") return transformSqrt(output);
  if (parameters.mapping === "log") return transformLog(output);
  return output;
}

function getRepresentationPath(representationId) {
  const path = [];
  let current = representations.get(representationId);
  while (current) {
    path.unshift(current);
    if (current.parentId === null) break;
    current = representations.get(current.parentId);
  }
  return path;
}

function reconstructRepresentation(representationId) {
  const path = getRepresentationPath(representationId);
  if (path.length === 0) throw new Error("No representation path for " + representationId);
  let image = copyImage(syntheticSource);
  if (path[0].operation === "fits-root") {
    if (!rootCache) rootCache = transformFitsRoot(image, path[0].parameters);
    image = copyImage(rootCache);
  }

  for (let i = 1; i < path.length; i++) {
    const node = path[i];
    if (node.operation === "identity") image = transformIdentity(image);
    else if (node.operation === "linear") image = transformLinear(image);
    else if (node.operation === "log") image = transformLog(image);
    else if (node.operation === "sqrt") image = transformSqrt(image);
    else if (node.operation === "asinh") image = transformAsinh(image, node.parameters.softening);
    else if (node.operation === "invert") image = transformInvert(image);
    else if (node.operation === "gamma") image = transformGamma(image, node.parameters.gamma);
    else if (node.operation === "clip") image = transformClip(image, node.parameters.low, node.parameters.high);
    else if (node.operation === "gaussian") image = transformGaussian(image, node.parameters.sigma);
    else throw new Error("Unknown operation: " + node.operation);
  }
  return image;
}

function createBranch(parentId, operation, parameters) {
  const parent = representations.get(parentId);
  if (!parent) return;

  if (parent.children.length >= 2) {
    closeAllBranchChoosers();
    setFeedback(parentId + " already has two branches");
    return;
  }

  const id = "R" + nextRepresentationNumber;
  nextRepresentationNumber += 1;

  const node = {
    id: id,
    parentId: parentId,
    children: [],
    operation: operation,
    parameters: Object.assign({}, parameters),
    comparison: null,
    label: operationDisplayName(operation),
    tags: [],
    note: ""
  };

  representations.set(id, node);
  parent.children.push(id);
  openNodeIds.add(id);
  closeAllBranchChoosers();
  renderTree();
  renderInspectionPanels();
  updateFooter();
  setFeedback(id + " created from " + parentId);

  requestAnimationFrame(function () {
    locateNode(id, false);
  });
}

function createCopies(parentId) {
  const parent = representations.get(parentId);
  if (!parent || parent.children.length !== 0) {
    setFeedback("Copy is available for leaves only");
    return;
  }

  const created = [];
  for (let i = 0; i < 2; i++) {
    const id = "R" + nextRepresentationNumber;
    nextRepresentationNumber += 1;
    representations.set(id, {
      id: id,
      parentId: parentId,
      children: [],
      operation: "identity",
      parameters: {},
      comparison: null,
      label: "Copy",
      tags: [],
      note: ""
    });
    parent.children.push(id);
    openNodeIds.add(id);
    created.push(id);
  }

  closeAllBranchChoosers();
  renderTree();
  renderInspectionPanels();
  updateFooter();
  setFeedback(created[0] + " and " + created[1] + " copied from " + parentId);
}

function calculateTreeLayout() {
  const depths = new Map();
  let maxDepth = 0;

  function assignDepth(id, depth) {
    depths.set(id, depth);
    maxDepth = Math.max(maxDepth, depth);
    const node = representations.get(id);
    for (const childId of node.children) assignDepth(childId, depth + 1);
  }
  assignDepth("R0", 0);

  const treeViewport = document.getElementById("representation-tree");
  const viewportWidth = treeViewport ? treeViewport.clientWidth : window.innerWidth / 2;
  const viewportHeight = treeViewport ? treeViewport.clientHeight : 600;
  const positions = new Map();

  if (representations.size === 1) {
    positions.set("R0", { x: viewportWidth / 2, y: viewportHeight / 2, open: true });
    return {
      positions: positions,
      width: Math.max(viewportWidth, 520),
      height: viewportHeight,
      solo: true
    };
  }

  const OPEN_HEIGHT = 220;
  const COMPACT_HEIGHT = 46;
  const SUBTREE_GAP = 40;
  const TOP_PADDING = 70;

  function ownHeight(id) {
    return openNodeIds.has(id) ? OPEN_HEIGHT : COMPACT_HEIGHT;
  }

  function requiredHeight(id) {
    const node = representations.get(id);
    const own = ownHeight(id);
    if (!node || node.children.length === 0) return own;
    if (node.children.length === 1) return Math.max(own, requiredHeight(node.children[0]));
    const children = requiredHeight(node.children[0]) + SUBTREE_GAP + requiredHeight(node.children[1]);
    return Math.max(own, children);
  }

  function place(id, left, top, allocatedHeight) {
    const node = representations.get(id);
    const depth = depths.get(id);
    positions.set(id, {
      x: TREE_LEFT + depth * LEVEL_GAP,
      y: top + allocatedHeight / 2,
      open: openNodeIds.has(id)
    });
    if (!node || node.children.length === 0) return;

    if (node.children.length === 1) {
      place(node.children[0], left + LEVEL_GAP, top, allocatedHeight);
      return;
    }

    const firstId = node.children[0];
    const secondId = node.children[1];
    const firstH = requiredHeight(firstId);
    const secondH = requiredHeight(secondId);
    const totalChildren = firstH + SUBTREE_GAP + secondH;
    const childTop = top + Math.max(0, (allocatedHeight - totalChildren) / 2);
    place(firstId, left + LEVEL_GAP, childTop, firstH);
    place(secondId, left + LEVEL_GAP, childTop + firstH + SUBTREE_GAP, secondH);
  }

  const rootHeight = requiredHeight("R0");
  const contentHeight = Math.max(rootHeight, viewportHeight - TOP_PADDING * 2);
  const stageHeight = contentHeight + TOP_PADDING * 2;
  place("R0", TREE_LEFT, TOP_PADDING, contentHeight);

  const stageWidth = Math.max(
    TREE_LEFT + maxDepth * LEVEL_GAP + 220 + STAGE_PADDING,
    viewportWidth
  );

  return {
    positions: positions,
    width: stageWidth,
    height: stageHeight,
    solo: false
  };
}

function renderTree() {
  const stage = document.getElementById("tree-stage");
  const nodeLayer = document.getElementById("tree-nodes");
  const edgeLayer = document.getElementById("tree-edges");
  const layout = calculateTreeLayout();

  stage.style.width = layout.width + "px";
  stage.style.height = layout.height + "px";
  stage.classList.toggle("solo", layout.solo);
  stage.style.removeProperty("--dynamic-image-size");
  nodeLayer.innerHTML = "";
  edgeLayer.innerHTML = "";
  edgeLayer.setAttribute("width", layout.width);
  edgeLayer.setAttribute("height", layout.height);
  edgeLayer.setAttribute("viewBox", "0 0 " + layout.width + " " + layout.height);

  for (const node of representations.values()) {
    const parentPos = layout.positions.get(node.id);
    for (const childId of node.children) {
      const childPos = layout.positions.get(childId);
      const child = representations.get(childId);
      const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
      group.setAttribute("class", "tree-edge-group");
      group.dataset.tooltip = edgeTransformLabel(child);

      const hit = document.createElementNS("http://www.w3.org/2000/svg", "line");
      const parentHalf = parentPos.open ? 94 : 23;
      const childHalf = childPos.open ? 94 : 23;
      hit.setAttribute("x1", parentPos.x + parentHalf);
      hit.setAttribute("y1", parentPos.y);
      hit.setAttribute("x2", childPos.x - childHalf);
      hit.setAttribute("y2", childPos.y);
      hit.setAttribute("class", "tree-edge-hit");
      group.appendChild(hit);

      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", parentPos.x + parentHalf);
      line.setAttribute("y1", parentPos.y);
      line.setAttribute("x2", childPos.x - childHalf);
      line.setAttribute("y2", childPos.y);
      line.setAttribute("class", "tree-edge");
      group.appendChild(line);
      edgeLayer.appendChild(group);
    }
  }

  for (const node of representations.values()) {
    const position = layout.positions.get(node.id);
    const wrapper = document.createElement("div");
    wrapper.className = "tree-node";
    wrapper.dataset.treeWrapperFor = node.id;
    wrapper.style.left = position.x + "px";
    wrapper.style.top = position.y + "px";
    wrapper.appendChild(createNodeElement(node, position.open));
    nodeLayer.appendChild(wrapper);
  }

  renderVisibleNodeImages();
}

function createNodeElement(representation, isOpen) {
  const node = document.createElement("article");
  node.className = "representation-node " + (isOpen ? "image-node" : "compact-node");
  node.dataset.representationId = representation.id;
  if (representation.id === currentRepresentationId) node.classList.add("inspection-current");
  if (referenceColours.has(representation.id)) node.classList.add("inspection-" + referenceColours.get(representation.id));
  node.dataset.tooltip = makeNodeTooltip(representation.id);

  const toolbar = document.createElement("div");
  toolbar.className = "node-toolbar";

  const idButton = document.createElement("button");
  idButton.type = "button";
  idButton.className = "rep-number";
  idButton.textContent = representation.id;
  idButton.dataset.action = "toggle-node";
  idButton.dataset.representation = representation.id;
  toolbar.appendChild(idButton);

  if (isOpen) {
    const actions = document.createElement("div");
    actions.className = "node-actions";
    const inspectButton = makeButton("I", "inspect", representation.id, "node-action");
    inspectButton.title = "Inspect";
    actions.appendChild(inspectButton);
    const branchButton = makeButton("B", "toggle-branch-chooser", representation.id, "node-action");
    branchButton.title = "Branch";
    actions.appendChild(branchButton);
    if (representation.children.length === 0) {
      const copyButton = makeButton("C", "copy-leaf", representation.id, "node-action");
      copyButton.title = "Copy leaf into two identical children";
      actions.appendChild(copyButton);
    }
    if (representation.id !== "R0") {
      const deleteButton = makeButton("D", "delete-branch", representation.id, "node-action delete-action");
      deleteButton.title = "Permanently delete this representation and all descendants";
      actions.appendChild(deleteButton);
    }
    toolbar.appendChild(actions);
  }

  node.appendChild(toolbar);

  if (isOpen) {
    const imageArea = document.createElement("div");
    imageArea.className = "node-image-area";
    const canvas = document.createElement("canvas");
    canvas.className = "node-thumbnail";
    canvas.width = syntheticSource.width;
    canvas.height = syntheticSource.height;
    canvas.dataset.renderRepresentation = representation.id;
    canvas.dataset.action = "set-current";
    canvas.dataset.representation = representation.id;
    canvas.title = "";
    canvas.setAttribute("aria-label", "Make " + representation.id + " current");
    imageArea.appendChild(canvas);
    node.appendChild(imageArea);

  }

  return node;
}

function makeButton(label, action, representationId, className) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.dataset.action = action;
  button.dataset.representation = representationId;
  return button;
}

const TRANSFORM_FIELDS = {
  linear: [], log: [], sqrt: [], invert: [],
  asinh: [{ name: "softening", label: "Softening", value: 0.08, min: 0.0001, max: 10, step: 0.01 }],
  gamma: [{ name: "gamma", label: "Gamma", value: 0.5, min: 0.05, max: 5, step: 0.05 }],
  clip: [
    { name: "low", label: "Lower limit", value: 0.02, min: 0, max: 0.99, step: 0.01 },
    { name: "high", label: "Upper limit", value: 0.98, min: 0.01, max: 1, step: 0.01 }
  ],
  gaussian: [{ name: "sigma", label: "Sigma (pixels)", value: 1.2, min: 0.1, max: 8, step: 0.1 }]
};

function createBranchChooser(representationId) {
  const chooser = document.createElement("div");
  chooser.className = "branch-chooser hidden";
  chooser.dataset.branchChooserFor = representationId;
  chooser.innerHTML = '<div class="branch-title">New branch from ' + representationId + '</div>' +
    '<label class="branch-label">Transformation<select class="branch-mode" data-action="change-branch-mode">' +
    '<optgroup label="Intensity"><option value="linear">Linear</option><option value="log">Logarithmic</option>' +
    '<option value="sqrt">Square root</option><option value="asinh">Asinh</option><option value="gamma">Gamma</option></optgroup>' +
    '<optgroup label="Range"><option value="clip">Clip</option></optgroup>' +
    '<optgroup label="Polarity"><option value="invert">Invert</option></optgroup>' +
    '<optgroup label="Spatial"><option value="gaussian">Gaussian smoothing</option></optgroup></select></label>' +
    '<div class="branch-parameters"></div><p class="branch-error" role="alert"></p>' +
    '<div class="branch-buttons"><button type="button" data-action="cancel-branch">Cancel</button>' +
    '<button type="button" class="branch-apply" data-action="apply-branch">Apply</button></div>';
  renderBranchParameters(chooser);
  return chooser;
}

function renderBranchParameters(chooser) {
  const mode = chooser.querySelector(".branch-mode").value;
  const holder = chooser.querySelector(".branch-parameters");
  holder.replaceChildren();
  const fields = TRANSFORM_FIELDS[mode] || [];
  if (fields.length === 0) {
    const note = document.createElement("p");
    note.className = "no-parameters";
    note.textContent = "No parameters required.";
    holder.appendChild(note);
  }
  for (const field of fields) {
    const label = document.createElement("label");
    label.textContent = field.label;
    const input = document.createElement("input");
    input.type = "number";
    input.name = field.name;
    input.value = String(field.value);
    input.min = String(field.min);
    input.max = String(field.max);
    input.step = String(field.step);
    input.required = true;
    label.appendChild(input);
    holder.appendChild(label);
  }
  chooser.querySelector(".branch-error").textContent = "";
}

function applyBranch(chooser) {
  const representationId = chooser.dataset.branchChooserFor;
  const operation = chooser.querySelector(".branch-mode").value;
  const parameters = {};
  for (const field of TRANSFORM_FIELDS[operation] || []) {
    const input = chooser.querySelector('[name="' + field.name + '"]');
    const value = Number(input.value);
    if (!input.value.trim() || !Number.isFinite(value) || value < field.min || value > field.max) {
      chooser.querySelector(".branch-error").textContent = field.label + " must be between " + field.min + " and " + field.max + ".";
      input.focus();
      return;
    }
    parameters[field.name] = value;
  }
  if (operation === "clip" && parameters.low >= parameters.high) {
    chooser.querySelector(".branch-error").textContent = "Lower limit must be less than upper limit.";
    return;
  }
  createBranch(representationId, operation, parameters);
}

function renderVisibleNodeImages() {
  const canvases = document.querySelectorAll("canvas[data-render-representation]");
  for (const canvas of canvases) {
    drawImageToCanvas(reconstructRepresentation(canvas.dataset.renderRepresentation), canvas);
  }
}

function drawImageToCanvas(image, canvas) {
  if (canvas.width !== image.width || canvas.height !== image.height) {
    canvas.width = image.width;
    canvas.height = image.height;
  }
  const context = canvas.getContext("2d");
  const imageData = context.createImageData(image.width, image.height);
  for (let i = 0; i < image.pixels.length; i++) {
    const intensity = Math.round(Math.max(0, Math.min(1, image.pixels[i])) * 255);
    const index = i * 4;
    imageData.data[index] = intensity;
    imageData.data[index + 1] = intensity;
    imageData.data[index + 2] = intensity;
    imageData.data[index + 3] = 255;
  }
  context.putImageData(imageData, 0, 0);
}

function toggleNodeExpansion(representationId) {
  if (!representations.has(representationId)) return;
  if (openNodeIds.has(representationId)) openNodeIds.delete(representationId);
  else openNodeIds.add(representationId);
  renderTree();
}

function toggleBranchChooser(representationId, anchor) {
  const existing = document.querySelector("body > .branch-chooser");
  if (existing && existing.dataset.branchChooserFor === representationId) {
    closeAllBranchChoosers();
    return;
  }
  closeAllBranchChoosers();
  const chooser = createBranchChooser(representationId);
  chooser.classList.remove("hidden");
  document.body.appendChild(chooser);
  hideTooltip();
  const box = anchor.closest(".representation-node");
  const rect = (box || anchor).getBoundingClientRect();
  const width = 300;
  chooser.style.left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.right + 16)) + "px";
  chooser.style.top = Math.max(8, Math.min(window.innerHeight - chooser.offsetHeight - 8, rect.top)) + "px";
  chooser.querySelector(".branch-mode").focus();
}

function closeAllBranchChoosers() {
  document.querySelectorAll("body > .branch-chooser").forEach(function (chooser) { chooser.remove(); });
}

function collectSubtreeIds(representationId) {
  const ids = [];
  function visit(id) {
    const node = representations.get(id);
    if (!node) return;
    ids.push(id);
    for (const childId of node.children) visit(childId);
  }
  visit(representationId);
  return ids;
}

function deleteBranch(representationId) {
  if (representationId === "R0") {
    setFeedback("R0 cannot be deleted");
    return;
  }

  const node = representations.get(representationId);
  if (!node) return;

  const subtreeIds = collectSubtreeIds(representationId);
  const description = subtreeIds.length === 1
    ? representationId
    : representationId + " and its " + (subtreeIds.length - 1) + " descendant representations";

  const parent = representations.get(node.parentId);
  if (parent) {
    parent.children = parent.children.filter(function (id) {
      return id !== representationId;
    });
  }

  if (subtreeIds.includes(currentRepresentationId)) {
    currentRepresentationId = parent ? parent.id : "R0";
  }

  for (const id of subtreeIds) {
    representations.delete(id);
    openNodeIds.delete(id);
    referenceColours.delete(id);
  }

  for (let i = inspectionOrder.length - 1; i >= 0; i--) {
    if (subtreeIds.includes(inspectionOrder[i])) inspectionOrder.splice(i, 1);
  }

  if (parent && parent.children.length === 0) openNodeIds.add(parent.id);

  closeAllBranchChoosers();
  renderTree();
  renderInspectionPanels();
  updateFooter();
  setFeedback("Deleted " + description);
}

function setCurrentRepresentation(representationId) {
  if (!representations.has(representationId)) return;
  currentRepresentationId = representationId;
  closeAllBranchChoosers();
  renderTree();
  renderInspectionPanels();
  setFeedback(representationId + " is current");
}

function inspectRepresentation(representationId) {
  const existing = inspectionOrder.indexOf(representationId);
  if (existing >= 0) {
    inspectionOrder.splice(existing, 1);
    referenceColours.delete(representationId);
    renderTree();
    renderInspectionPanels();
    setFeedback(representationId + " removed from references");
    return;
  }

  if (inspectionOrder.length >= MAX_REFERENCE_PANELS) {
    setFeedback("Four reference representations already selected");
    return;
  }

  const used = new Set(referenceColours.values());
  const slot = [1,2,3,4].find(function(n){ return !used.has(n); });
  referenceColours.set(representationId, slot);
  inspectionOrder.push(representationId);
  renderTree();
  renderInspectionPanels();
  setFeedback(representationId + " held as reference " + inspectionOrder.length);
}

function closeInspectionPanel(representationId) {
  const index = inspectionOrder.indexOf(representationId);
  if (index === -1) return;
  inspectionOrder.splice(index, 1);
  referenceColours.delete(representationId);
  renderTree();
  renderInspectionPanels();
  setFeedback(representationId + " inspection closed");
}

function renderInspectionPanels() {
  const area = document.getElementById("inspection-area");
  const row = document.getElementById("inspection-row");
  row.innerHTML = "";
  area.classList.remove("empty");
  row.className = "inspection-row current-reference-layout";
  row.removeAttribute("data-count");

  const current = representations.get(currentRepresentationId);
  if (!current) return;

  const currentPanel = document.createElement("article");
  currentPanel.className = "current-panel inspection-current";
  currentPanel.dataset.inspectionRepresentation = current.id;

  const currentImageArea = document.createElement("div");
  currentImageArea.className = "current-image-area";
  const currentCanvas = document.createElement("canvas");
  currentCanvas.className = "inspection-canvas current-canvas";
  currentCanvas.width = syntheticSource.width;
  currentCanvas.height = syntheticSource.height;
  currentImageArea.appendChild(currentCanvas);

  const meta = document.createElement("aside");
  meta.className = "current-metadata";
  const path = getRepresentationPath(current.id).map(function (node) { return node.id; });
  const parameters = Object.entries(current.parameters);
  const parameterText = parameters.length
    ? parameters.map(function (entry) { return entry[0] + " = " + entry[1]; }).join("\n")
    : "none";
  const summary = current.id + "  |  Parent: " + (current.parentId || "source") +
    "  |  " + operationDisplayName(current.operation) +
    (parameters.length ? " (" + parameters.map(function(entry){return entry[0]+"="+entry[1];}).join(", ") + ")" : "") +
    "  |  Path: " + path.join(" → ") +
    "  |  " + current.children.length + " children" + (current.children.length===0 ? ", leaf" : "");
  const summaryElement = document.createElement("div");
  summaryElement.className = "current-summary";
  summaryElement.textContent = summary;
  meta.appendChild(summaryElement);
  const holdButton = makeButton(
    inspectionOrder.includes(current.id) ? "Remove reference" : "I Hold as reference",
    "inspect",
    current.id,
    "panel-button hold-reference"
  );
  meta.appendChild(holdButton);

  currentPanel.appendChild(currentImageArea);
  const histogramBox = document.createElement("section");
  histogramBox.className = "histogram-box";
  histogramBox.innerHTML = '<div class="histogram-toolbar"><strong>Pixel histogram</strong>' +
    '<label>Y scale <select id="histogram-scale"><option value="linear">Linear</option><option value="log">Log</option></select></label>' +
    '<label>Bins <input id="histogram-bins" type="number" min="16" max="2048" step="1" value="' + histogramBins + '"></label></div>' +
    '<canvas id="current-histogram" width="512" height="150" aria-label="Histogram of source image values"></canvas>' +
    '<div class="histogram-key">Grey: full data range · Cyan lines: clip limits</div>';
  histogramBox.querySelector("#histogram-scale").value = histogramLog ? "log" : "linear";
  currentPanel.appendChild(histogramBox);
  currentPanel.appendChild(meta);
  row.appendChild(currentPanel);
  drawImageToCanvas(reconstructRepresentation(current.id), currentCanvas);
  drawCurrentHistogram();

  const referenceRow = document.createElement("div");
  referenceRow.className = "reference-row";
  referenceRow.dataset.count = String(inspectionOrder.length);

  inspectionOrder.forEach(function (representationId, index) {
    const panel = document.createElement("article");
    panel.className = "reference-panel inspection-" + referenceColours.get(representationId);
    if (representationId === currentRepresentationId) panel.classList.add("inspection-current");
    panel.dataset.inspectionRepresentation = representationId;

    const toolbar = document.createElement("div");
    toolbar.className = "panel-toolbar reference-toolbar";
    const label = document.createElement("span");
    label.className = "panel-representation";
    label.textContent = representationId;
    label.dataset.action = "locate-node";
    label.dataset.representation = representationId;
    toolbar.appendChild(label);
    const actions = document.createElement("div");
    actions.className = "panel-actions";
    actions.appendChild(makeButton("Locate", "locate-node", representationId, "panel-button"));
    actions.appendChild(makeButton("Delete", "close-panel", representationId, "panel-button"));
    toolbar.appendChild(actions);
    panel.appendChild(toolbar);

    const imageArea = document.createElement("div");
    imageArea.className = "reference-image-area";
    const canvas = document.createElement("canvas");
    canvas.className = "inspection-canvas reference-canvas";
    canvas.width = syntheticSource.width;
    canvas.height = syntheticSource.height;
    imageArea.appendChild(canvas);
    panel.appendChild(imageArea);
    panel.draggable = true;
    panel.dataset.referenceId = representationId;
    panel.setAttribute("aria-label", "Drag to reorder reference " + representationId);
    panel.addEventListener("mouseenter", function() { showReferenceMetadata(representationId); });
    panel.addEventListener("focusin", function() { showReferenceMetadata(representationId); });
    referenceRow.appendChild(panel);
    drawImageToCanvas(reconstructRepresentation(representationId), canvas);
  });

  if (inspectionOrder.length === 0) {
    const empty = document.createElement("div");
    empty.className = "reference-empty";
    empty.textContent = "No reference representations selected";
    referenceRow.appendChild(empty);
  }

  row.appendChild(referenceRow);
  const referenceMeta = document.createElement("div");
  referenceMeta.className = "reference-metadata";
  referenceMeta.id = "reference-metadata";
  referenceMeta.textContent = "Hover over a reference image to see its metadata.";
  row.appendChild(referenceMeta);
  const rgbBar = document.createElement("div");
  rgbBar.className = "rgb-bar";
  const rgbButton = document.createElement("button");
  rgbButton.type = "button";
  rgbButton.textContent = "Create RGB";
  rgbButton.dataset.action = "create-rgb";
  rgbButton.disabled = inspectionOrder.length !== 3;
  rgbButton.title = "Combine exactly three inspected references in their displayed order: red, green, blue";
  rgbBar.appendChild(rgbButton);
  row.appendChild(rgbBar);
}

function locateNode(representationId, pulse) {
  if (!representations.has(representationId)) return;
  renderTree();

  requestAnimationFrame(function () {
    const wrapper = document.querySelector('[data-tree-wrapper-for="' + representationId + '"]');
    if (!wrapper) return;
    wrapper.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    if (pulse !== false) {
      wrapper.classList.remove("locate-pulse");
      void wrapper.offsetWidth;
      wrapper.classList.add("locate-pulse");
      window.setTimeout(function () { wrapper.classList.remove("locate-pulse"); }, 950);
    }
  });
}

function makeNodeTooltip(representationId) {
  const representation = representations.get(representationId);
  const path = getRepresentationPath(representationId).map(function (node) { return node.id; }).join(" -> ");
  const entries = Object.entries(representation.parameters);
  let text = representation.id + "\nParent: " + (representation.parentId === null ? "source" : representation.parentId);
  text += "\nTransform: " + operationDisplayName(representation.operation);
  if (entries.length > 0) {
    text += "\nParameters: " + entries.map(function (entry) { return entry[0] + "=" + entry[1]; }).join(", ");
  }
  text += "\nPath: " + path;
  return text;
}

function edgeTransformLabel(node) {
  if (!node) return "";
  const entries = Object.entries(node.parameters);
  if (entries.length === 0) return operationDisplayName(node.operation);
  return operationDisplayName(node.operation) + " (" + entries.map(function (entry) {
    return entry[0] + "=" + entry[1];
  }).join(", ") + ")";
}

function foldedPathHtml(path) {
  if (path.length <= 6) return path.join(" &rarr; ");
  const first = path.slice(0, 2);
  const last = path.slice(-3);
  return first.join(" &rarr; ") + ' &rarr; <button type="button" class="path-expand" data-action="expand-current-path">&hellip;</button> &rarr; ' + last.join(" &rarr; ");
}

function operationDisplayName(operation) {
  const names = {
    "synthetic-root": "Synthetic root",
    "fits-root": "FITS root mapping",
    "identity": "Copy (no transformation)",
    "linear": "Linear",
    "log": "Logarithmic",
    "sqrt": "Square root",
    "asinh": "Asinh",
    "invert": "Invert",
    "gamma": "Gamma",
    "clip": "Clip",
    "gaussian": "Gaussian smoothing"
  };
  return names[operation] || operation;
}

function updateFooter() {
  const count = representations.size;
  document.getElementById("status").textContent = count + (count === 1 ? " representation" : " representations");
}

function setFeedback(message) {
  const feedback = document.getElementById("feedback");
  feedback.textContent = message;
  if (feedbackTimer !== null) window.clearTimeout(feedbackTimer);
  feedbackTimer = window.setTimeout(function () { feedback.textContent = "Ready"; }, 2500);
}

let tooltipTimer = null;
let tooltipTarget = null;
function hideTooltip() {
  window.clearTimeout(tooltipTimer);
  tooltipTarget = null;
  const tip = document.getElementById("astriage-tooltip");
  if (tip) tip.hidden = true;
}
function positionTooltip(event) {
  const tip = document.getElementById("astriage-tooltip");
  if (!tip || tip.hidden) return;
  const x = Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, event.clientX + 16));
  const y = Math.max(8, Math.min(window.innerHeight - tip.offsetHeight - 8, event.clientY + 16));
  tip.style.left = x + "px";
  tip.style.top = y + "px";
}
function installTooltipHandlers() {
  const tip = document.createElement("div");
  tip.id = "astriage-tooltip";
  tip.hidden = true;
  document.body.appendChild(tip);
  document.addEventListener("pointerover", function (event) {
    const target = event.target.closest("[data-tooltip]");
    if (target === tooltipTarget) return;
    hideTooltip();
    if (!target) return;
    tooltipTarget = target;
    const text = target.dataset.tooltip;
    const x = event.clientX, y = event.clientY;
    tooltipTimer = window.setTimeout(function () {
      if (tooltipTarget !== target) return;
      tip.textContent = text;
      tip.hidden = false;
      positionTooltip({ clientX: x, clientY: y });
    }, 180);
  });
  document.addEventListener("pointermove", function (event) {
    if (!tip.hidden) positionTooltip(event);
  });
  document.addEventListener("pointerout", function (event) {
    if (tooltipTarget && !tooltipTarget.contains(event.relatedTarget)) hideTooltip();
  });
  document.addEventListener("scroll", hideTooltip, true);
}

function installEventHandlers() {
  document.addEventListener("click", function (event) {
    const actionElement = event.target.closest("[data-action]");
    if (!actionElement) {
      if (!event.target.closest(".branch-chooser")) closeAllBranchChoosers();
      return;
    }

    const action = actionElement.dataset.action;
    const representationId = actionElement.dataset.representation;

    if (action === "inspect") inspectRepresentation(representationId);
    else if (action === "set-current") setCurrentRepresentation(representationId);
    else if (action === "create-rgb") createRGBPopup();
    else if (action === "copy-leaf") createCopies(representationId);
    else if (action === "delete-branch") deleteBranch(representationId);
    else if (action === "close-panel") closeInspectionPanel(representationId);
    else if (action === "locate-node") locateNode(representationId, true);
    else if (action === "toggle-node") toggleNodeExpansion(representationId);
    else if (action === "toggle-branch-chooser") {
      event.stopPropagation();
      toggleBranchChooser(representationId, actionElement);
    } else if (action === "change-branch-mode") {
      renderBranchParameters(actionElement.closest(".branch-chooser"));
    } else if (action === "apply-branch") {
      applyBranch(actionElement.closest(".branch-chooser"));
    } else if (action === "cancel-branch") {
      closeAllBranchChoosers();
    } else if (action === "expand-current-path") {
      const pathElement = actionElement.closest(".current-path");
      if (pathElement) pathElement.innerHTML = pathElement.dataset.fullPath;
    }
  });

  document.addEventListener("change", function (event) {
    if (event.target.matches(".branch-mode")) renderBranchParameters(event.target.closest(".branch-chooser"));
    if (event.target.id === "histogram-scale") {
      histogramLog = event.target.value === "log";
      drawCurrentHistogram();
    }
    if (event.target.id === "histogram-bins") {
      const n = Number(event.target.value);
      if (Number.isInteger(n) && n >= 16 && n <= 2048) {
        histogramBins = n;
        drawCurrentHistogram();
      } else {
        event.target.value = String(histogramBins);
      }
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") closeAllBranchChoosers();
  });

  window.addEventListener("resize", function () {
    renderTree();
  });
}

function showReferenceMetadata(id) {
  const el = document.getElementById("reference-metadata");
  if (!el) return;
  const node = representations.get(id);
  if (!node) return;
  const path = getRepresentationPath(id).map(function(n){ return n.id; }).join(" → ");
  const params = Object.entries(node.parameters).map(function(e){return e[0]+"="+e[1];}).join(", ");
  el.textContent = id + "  |  Parent: " + (node.parentId || "source") +
    "  |  " + operationDisplayName(node.operation) + (params ? " (" + params + ")" : "") +
    "  |  Path: " + path;
}

function getClipLimits() {
  const root = representations.get("R0");
  let lower = root && root.operation === "fits-root" ? Number(root.parameters.low) : 0;
  let upper = root && root.operation === "fits-root" ? Number(root.parameters.high) : 100;
  // Clip operations on the current path are on transformed values, not original FITS units.
  return { lower:lower, upper:upper };
}

function drawCurrentHistogram() {
  const canvas = document.getElementById("current-histogram");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w=canvas.width, h=canvas.height, pad=28;
  ctx.fillStyle="#101820"; ctx.fillRect(0,0,w,h);
  let lo=Infinity,hi=-Infinity,finite=0;
  const pixels=syntheticSource.pixels;
  for (let i=0;i<pixels.length;i++) {
    const v=pixels[i]; if (!Number.isFinite(v)) continue;
    lo=Math.min(lo,v); hi=Math.max(hi,v); finite++;
  }
  if (!finite) return;
  const range=hi-lo;
  const bins=new Float64Array(histogramBins);
  for (let i=0;i<pixels.length;i++) {
    const v=pixels[i]; if (!Number.isFinite(v)) continue;
    const index=range>0?Math.max(0,Math.min(histogramBins-1,Math.floor((v-lo)/range*histogramBins))):0;
    bins[index]++;
  }
  let max=0; for(const n of bins) max=Math.max(max,histogramLog?Math.log1p(n):n);
  const plotW=w-pad*2, plotH=h-pad*2;
  ctx.fillStyle="#8395a5";
  for(let i=0;i<bins.length;i++) {
    const value=histogramLog?Math.log1p(bins[i]):bins[i];
    const bh=max?value/max*plotH:0;
    ctx.fillRect(pad+i/bins.length*plotW,h-pad-bh,Math.max(.5,plotW/bins.length),bh);
  }
  ctx.strokeStyle="#b7c5d0";ctx.beginPath();ctx.moveTo(pad,pad);ctx.lineTo(pad,h-pad);ctx.lineTo(w-pad,h-pad);ctx.stroke();
  const clip=getClipLimits();
  // Percentile boundaries computed from source values; retain original full-range axis.
  if (!histogramSortedCache) {
    histogramSortedCache=[];
    for(const v of pixels) if(Number.isFinite(v)) histogramSortedCache.push(v);
    histogramSortedCache.sort(function(a,b){return a-b;});
  }
  const sorted=histogramSortedCache;
  for(const percentile of [clip.lower,clip.upper]) {
    const v=sorted[Math.min(sorted.length-1,Math.max(0,Math.floor((sorted.length-1)*percentile/100)))];
    const x=pad+(range>0?(v-lo)/range:0)*plotW;
    ctx.strokeStyle="#46d7ff";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,pad);ctx.lineTo(x,h-pad);ctx.stroke();
  }
  ctx.font="11px sans-serif";ctx.fillStyle="#d9e6ee";
  ctx.fillText(lo.toPrecision(4),pad,h-7);
  const maxLabel=hi.toPrecision(4);
  ctx.fillText(maxLabel,w-pad-ctx.measureText(maxLabel).width,h-7);
}

function createRGBPopup() {
  if (inspectionOrder.length !== 3) return;
  const images=inspectionOrder.map(reconstructRepresentation);
  const width=images[0].width,height=images[0].height;
  if (images.some(function(im){return im.width!==width||im.height!==height;})) {
    setFeedback("RGB images must have identical dimensions");return;
  }
  const existing=document.getElementById("rgb-overlay");if(existing)existing.remove();
  const overlay=document.createElement("div");overlay.id="rgb-overlay";overlay.className="rgb-overlay";
  const dialog=document.createElement("div");dialog.className="rgb-dialog";
  const toolbar=document.createElement("div");toolbar.className="rgb-dialog-toolbar";
  const title=document.createElement("strong");title.textContent="RGB: R="+inspectionOrder[0]+"  G="+inspectionOrder[1]+"  B="+inspectionOrder[2];
  const close=document.createElement("button");close.type="button";close.textContent="Close";
  close.addEventListener("click",function(){overlay.remove();});
  toolbar.append(title,close);
  const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext("2d");const data=ctx.createImageData(width,height);
  for(let i=0;i<width*height;i++) {
    for(let c=0;c<3;c++) data.data[4*i+c]=Math.round(255*Math.max(0,Math.min(1,images[c].pixels[i])));
    data.data[4*i+3]=255;
  }
  ctx.putImageData(data,0,0);
  dialog.append(toolbar,canvas);overlay.appendChild(dialog);document.body.appendChild(overlay);
  overlay.addEventListener("click",function(e){if(e.target===overlay)overlay.remove();});
}

function installTreePan() {
  const tree=document.getElementById("representation-tree");
  let active=null;
  tree.addEventListener("pointerdown",function(event){
    if(event.button!==0 || event.target.closest(".representation-node, button, input, select"))return;
    active={x:event.clientX,y:event.clientY,left:tree.scrollLeft,top:tree.scrollTop,id:event.pointerId};
    tree.setPointerCapture(event.pointerId);tree.classList.add("panning");
  });
  tree.addEventListener("pointermove",function(event){
    if(!active)return;
    tree.scrollLeft=active.left-(event.clientX-active.x);
    tree.scrollTop=active.top-(event.clientY-active.y);
  });
  function end(){active=null;tree.classList.remove("panning");}
  tree.addEventListener("pointerup",end);tree.addEventListener("pointercancel",end);
}

function installReferenceDragDrop() {
  let draggedId = null;
  document.addEventListener("dragstart", function(event) {
    const panel = event.target.closest(".reference-panel");
    if (!panel) return;
    draggedId = panel.dataset.referenceId;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", draggedId);
  });
  document.addEventListener("dragover", function(event) {
    if (draggedId && event.target.closest(".reference-panel")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    }
  });
  document.addEventListener("drop", function(event) {
    const target = event.target.closest(".reference-panel");
    if (!target || !draggedId) return;
    event.preventDefault();
    const from = inspectionOrder.indexOf(draggedId);
    const to = inspectionOrder.indexOf(target.dataset.referenceId);
    if (from >= 0 && to >= 0 && from !== to) {
      inspectionOrder.splice(from, 1);
      inspectionOrder.splice(to, 0, draggedId);
      renderTree();
      renderInspectionPanels();
      setFeedback("Reference order updated");
    }
    draggedId = null;
  });
  document.addEventListener("dragend", function() { draggedId = null; });
}

function makeProject() {
  return {
    format: "astriage-project", version: 1,
    savedAt: new Date().toISOString(),
    sourceKind: sourceKind,
    sourceMetadata: sourceMetadata,
    source: {
      width: syntheticSource.width,
      height: syntheticSource.height,
      pixels: Array.from(syntheticSource.pixels)
    },
    nodes: Array.from(representations.values()).map(function(node) {
      return {
        id:node.id, parentId:node.parentId, children:node.children.slice(),
        operation:node.operation, parameters:Object.assign({},node.parameters),
        comparison:node.comparison, label:node.label, tags:node.tags.slice(), note:node.note
      };
    }),
    nextRepresentationNumber: nextRepresentationNumber,
    currentRepresentationId: currentRepresentationId,
    inspectionOrder: inspectionOrder.slice(),
    referenceColours: Object.fromEntries(referenceColours),
    openNodeIds: Array.from(openNodeIds)
  };
}

async function saveProject() {
  const data = JSON.stringify(makeProject());
  const suggestedName = "astriage-project.json";
  try {
    if (typeof window.showSaveFilePicker === "function") {
      const handle = await window.showSaveFilePicker({
        suggestedName: suggestedName,
        types: [{description:"astriage project",accept:{"application/json":[".json"]}}]
      });
      const writer = await handle.createWritable();
      await writer.write(data);
      await writer.close();
      setFeedback("Project saved: " + handle.name);
      return;
    }
    const name = window.prompt("Project file name (browser chooses download directory):", suggestedName);
    if (name === null) return;
    const safeName = name.trim().replace(/[\\/:*?"<>|]/g,"_");
    if (!safeName) { setFeedback("File name is required"); return; }
    const filename = safeName.toLowerCase().endsWith(".json") ? safeName : safeName + ".json";
    const blob = new Blob([data], {type:"application/json"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click(); link.remove();
    window.setTimeout(function(){ URL.revokeObjectURL(url); },30000);
    setFeedback("Project download requested: " + filename);
  } catch(error) {
    if (error.name !== "AbortError") setFeedback("Save failed: " + error.message);
  }
}

function restoreProject(project) {
  rootCache = null;
  histogramSortedCache = null;
  syntheticSource = {
    width:project.source.width, height:project.source.height,
    pixels:new Float32Array(project.source.pixels)
  };
  sourceKind = project.sourceKind || "mock";
  sourceMetadata = project.sourceMetadata || {};
  representations.clear();
  for (const node of project.nodes) {
    representations.set(node.id, {
      id:node.id, parentId:node.parentId, children:node.children.slice(),
      operation:node.operation, parameters:Object.assign({},node.parameters),
      comparison:node.comparison || null, label:node.label || "",
      tags:Array.isArray(node.tags)?node.tags.slice():[], note:node.note || ""
    });
  }
  const highestId = Math.max.apply(null,project.nodes.map(function(n){return Number(n.id.slice(1));}));
  nextRepresentationNumber = Math.max(highestId+1, Number(project.nextRepresentationNumber)||1);
  currentRepresentationId = representations.has(project.currentRepresentationId)?project.currentRepresentationId:"R0";
  inspectionOrder.length = 0;
  referenceColours.clear();
  for (const id of project.inspectionOrder || []) {
    if (representations.has(id) && !inspectionOrder.includes(id) && inspectionOrder.length < 4) inspectionOrder.push(id);
  }
  const usedColours = new Set();
  for (const id of inspectionOrder) {
    let slot = Number(project.referenceColours && project.referenceColours[id]);
    if (!Number.isInteger(slot) || slot < 1 || slot > 4 || usedColours.has(slot)) {
      slot = [1,2,3,4].find(function(n){ return !usedColours.has(n); });
    }
    referenceColours.set(id, slot);
    usedColours.add(slot);
  }
  openNodeIds.clear();
  for (const id of project.openNodeIds || ["R0"]) if (representations.has(id)) openNodeIds.add(id);
}

function buildRandomTree(depth) {
  if (depth !== 8) throw new Error("Only depth 8 is supported for this stress test.");
  rootCache = null;
  histogramSortedCache = null;
  syntheticSource = createSyntheticSource();
  sourceKind = "mock";
  sourceMetadata = {testTree:true,depth:depth};
  representations.clear();
  representations.set("R0", {
    id:"R0",parentId:null,children:[],operation:"synthetic-root",
    parameters:{},comparison:null,label:"Synthetic astronomical field",tags:[],note:""
  });
  inspectionOrder.length=0;
  referenceColours.clear();
  openNodeIds.clear();
  let seed = (Date.now() >>> 0) || 12345;
  function random() { seed=(1664525*seed+1013904223)>>>0;return seed/4294967296; }
  const modes=["linear","log","sqrt","asinh","invert","gamma","clip"];
  let frontier=["R0"];
  nextRepresentationNumber=1;
  for(let level=1;level<=depth;level++) {
    const next=[];
    for(const parentId of frontier) {
      const parent=representations.get(parentId);
      for(let branch=0;branch<2;branch++) {
        const id="R"+nextRepresentationNumber++;
        const operation=modes[Math.floor(random()*modes.length)];
        const parameters={};
        if(operation==="asinh")parameters.softening=Number((.03+random()*.4).toFixed(3));
        if(operation==="gamma")parameters.gamma=Number((.3+random()*1.6).toFixed(3));
        if(operation==="clip") {parameters.low=Number((random()*.15).toFixed(3));parameters.high=Number((.85+random()*.15).toFixed(3));}
        if(operation==="gaussian")parameters.sigma=Number((.5+random()*2).toFixed(2));
        representations.set(id,{id:id,parentId:parentId,children:[],operation:operation,
          parameters:parameters,comparison:null,label:operationDisplayName(operation),tags:[],note:""});
        parent.children.push(id);
        next.push(id);
      }
    }
    frontier=next;
  }
  const eligible=Array.from(representations.keys()).filter(function(id){return id!=="R0";});
  for(let i=0;i<3;i++) {
    const index=Math.floor(random()*eligible.length);
    const id=eligible.splice(index,1)[0];
    inspectionOrder.push(id);
    referenceColours.set(id,i+1);
    openNodeIds.add(id);
  }
  currentRepresentationId=inspectionOrder[0];
}

async function initialiseFromLanding() {
  const launch = await readLaunch();
  if (!launch) { window.location.href = "index.html"; return false; }
  if (launch.type === "project") {
    restoreProject(launch.project);
  } else if (launch.type === "fits") {
    rootCache = null;
    histogramSortedCache = null;
    syntheticSource = {width:launch.source.width,height:launch.source.height,pixels:new Float32Array(launch.source.pixels)};
    sourceKind = "fits";
    sourceMetadata = {filename:launch.source.filename,cutout:launch.source.cutout,originalSize:launch.source.originalSize};
    representations.clear();
    representations.set("R0", {
      id:"R0",parentId:null,children:[],operation:"fits-root",
      parameters:launch.root,comparison:null,label:"FITS root",tags:[],note:""
    });
    nextRepresentationNumber = 1;
    currentRepresentationId = "R0";
    inspectionOrder.length = 0;
    referenceColours.clear();
    openNodeIds.clear();openNodeIds.add("R0");
  } else if (launch.type === "random-tree") {
    buildRandomTree(8);
  } else if (launch.type !== "mock") {
    throw new Error("Unsupported start mode");
  }
  return true;
}

async function initialiseAstriage() {
  try {
    if (!await initialiseFromLanding()) return;
    installEventHandlers();
    installTooltipHandlers();
    installReferenceDragDrop();
    installTreePan();
    document.getElementById("save-project").addEventListener("click", saveProject);
    renderTree();
    renderInspectionPanels();
    updateFooter();
    console.log("astriage v13 initialised");
  } catch (error) {
    console.error(error);
    document.getElementById("feedback").textContent = "Startup error: " + error.message;
  }
}

initialiseAstriage();
