"use strict";

/*
 * astriage
 * Branching prototype
 *
 * Current capabilities:
 * - synthetic R0 image
 * - immutable representation nodes
 * - branching tree
 * - linear, log, sqrt and asinh transformations
 * - compact internal nodes
 * - hover provenance using browser title text
 * - up to four inspection panels
 */

const IMAGE_SIZE = 600;
const MAX_INSPECTION_PANELS = 4;
const DEFAULT_ASINH_SOFTENING = 0.08;

const representations = new Map();
const expandedNodeIds = new Set();
const inspectionOrder = [];

let nextRepresentationNumber = 1;


/* ============================================================
   Synthetic source image
   ============================================================ */

function createSyntheticSource() {
  const width = IMAGE_SIZE;
  const height = IMAGE_SIZE;
  const pixels = new Float32Array(width * height);

  let seed = 123456789;

  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  /* Low background level plus small variation. */
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = 0.006 + random() * 0.012;
  }

  /* Star field. */
  for (let i = 0; i < 180; i++) {
    const x = random() * width;
    const y = random() * height;
    const brightness = 0.14 + Math.pow(random(), 3) * 0.86;
    const sigma = 0.7 + random() * 1.6;

    addGaussianSource(
      pixels,
      width,
      height,
      x,
      y,
      brightness,
      sigma,
      sigma,
      0
    );
  }

  /* Extended elliptical source. */
  addGaussianSource(
    pixels,
    width,
    height,
    width * 0.58,
    height * 0.47,
    0.75,
    42,
    14,
    -0.38
  );

  /* Fainter outer structure. */
  addGaussianSource(
    pixels,
    width,
    height,
    width * 0.58,
    height * 0.47,
    0.18,
    88,
    28,
    -0.38
  );

  clampPixels(pixels);

  return {
    width: width,
    height: height,
    pixels: pixels
  };
}


function addGaussianSource(
  pixels,
  width,
  height,
  centreX,
  centreY,
  amplitude,
  sigmaX,
  sigmaY,
  angle
) {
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

      const rotatedX =
        dx * cosAngle - dy * sinAngle;

      const rotatedY =
        dx * sinAngle + dy * cosAngle;

      const xTerm =
        (rotatedX * rotatedX) / (sigmaX * sigmaX);

      const yTerm =
        (rotatedY * rotatedY) / (sigmaY * sigmaY);

      const value =
        amplitude * Math.exp(-0.5 * (xTerm + yTerm));

      const index = y * width + x;

      pixels[index] += value;
    }
  }
}


function clampPixels(pixels) {
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] < 0) {
      pixels[i] = 0;
    }

    if (pixels[i] > 1) {
      pixels[i] = 1;
    }
  }
}


/* ============================================================
   Root representation
   ============================================================ */

const syntheticSource = createSyntheticSource();

const rootRepresentation = {
  id: "R0",
  parentId: null,
  children: [],
  operation: "synthetic-root",
  parameters: {},
  comparison: null,
  label: "Synthetic astronomical field",
  tags: [],
  note: ""
};

representations.set("R0", rootRepresentation);
expandedNodeIds.add("R0");


/* ============================================================
   Image utilities
   ============================================================ */

function copyImage(image) {
  return {
    width: image.width,
    height: image.height,
    pixels: new Float32Array(image.pixels)
  };
}


function normaliseImage(image) {
  let minimum = Infinity;
  let maximum = -Infinity;

  for (let i = 0; i < image.pixels.length; i++) {
    const value = image.pixels[i];

    if (value < minimum) {
      minimum = value;
    }

    if (value > maximum) {
      maximum = value;
    }
  }

  const range = maximum - minimum;

  if (!Number.isFinite(range) || range <= 0) {
    image.pixels.fill(0);
    return image;
  }

  for (let i = 0; i < image.pixels.length; i++) {
    image.pixels[i] =
      (image.pixels[i] - minimum) / range;
  }

  return image;
}


/* ============================================================
   Transformations
   ============================================================ */

function transformLinear(image) {
  return normaliseImage(copyImage(image));
}


function transformLog(image) {
  const output = copyImage(image);

  const scale = 100;
  const denominator = Math.log1p(scale);

  for (let i = 0; i < output.pixels.length; i++) {
    const value = Math.max(0, output.pixels[i]);

    output.pixels[i] =
      Math.log1p(scale * value) / denominator;
  }

  return normaliseImage(output);
}


function transformSqrt(image) {
  const output = copyImage(image);

  for (let i = 0; i < output.pixels.length; i++) {
    const value = Math.max(0, output.pixels[i]);

    output.pixels[i] = Math.sqrt(value);
  }

  return normaliseImage(output);
}


function transformAsinh(image, softening) {
  const output = copyImage(image);

  let s = Number(softening);

  if (!Number.isFinite(s) || s <= 0) {
    s = DEFAULT_ASINH_SOFTENING;
  }

  const denominator = Math.asinh(1 / s);

  for (let i = 0; i < output.pixels.length; i++) {
    const value = Math.max(0, output.pixels[i]);

    output.pixels[i] =
      Math.asinh(value / s) / denominator;
  }

  return normaliseImage(output);
}


/* ============================================================
   Representation paths and reconstruction
   ============================================================ */

function getRepresentationPath(representationId) {
  const path = [];

  let current = representations.get(representationId);

  while (current) {
    path.unshift(current);

    if (current.parentId === null) {
      break;
    }

    current = representations.get(current.parentId);
  }

  return path;
}


function reconstructRepresentation(representationId) {
  const path = getRepresentationPath(representationId);

  if (path.length === 0) {
    throw new Error(
      "No representation path for " + representationId
    );
  }

  let image = copyImage(syntheticSource);

  for (let i = 1; i < path.length; i++) {
    const node = path[i];

    if (node.operation === "linear") {
      image = transformLinear(image);
    }

    else if (node.operation === "log") {
      image = transformLog(image);
    }

    else if (node.operation === "sqrt") {
      image = transformSqrt(image);
    }

    else if (node.operation === "asinh") {
      image = transformAsinh(
        image,
        node.parameters.softening
      );
    }

    else {
      throw new Error(
        "Unknown operation: " + node.operation
      );
    }
  }

  return image;
}


/* ============================================================
   Create a branch
   ============================================================ */

function createBranch(parentId, operation, parameters) {
  const parent = representations.get(parentId);

  if (!parent) {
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

  /*
   * Parent becomes compact.
   * New child becomes expanded.
   */
  expandedNodeIds.delete(parentId);
  expandedNodeIds.add(id);

  renderTree();
  updateFooter();

  setFeedback(
    id + " created from " + parentId
  );

  requestAnimationFrame(function () {
    const element = document.querySelector(
      '[data-representation-id="' + id + '"]'
    );

    if (element) {
      element.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "center"
      });
    }
  });
}


/* ============================================================
   Render representation tree
   ============================================================ */

function renderTree() {
  const tree =
    document.getElementById("representation-tree");

  tree.innerHTML = "";

  const rootContainer =
    document.createElement("div");

  rootContainer.className = "tree-root";

  rootContainer.appendChild(
    renderTreeBranch("R0")
  );

  tree.appendChild(rootContainer);

  renderVisibleNodeImages();
}


function renderTreeBranch(representationId) {
  const representation =
    representations.get(representationId);

  const branch =
    document.createElement("div");

  branch.className = "tree-branch";

  branch.appendChild(
    createNodeElement(representation)
  );

  if (representation.children.length > 0) {
    const children =
      document.createElement("div");

    children.className = "tree-children";

    if (representation.children.length > 1) {
      children.classList.add(
        "multiple-children"
      );
    }

    for (const childId of representation.children) {
      const childWrapper =
        document.createElement("div");

      childWrapper.className = "tree-child";

      childWrapper.appendChild(
        renderTreeBranch(childId)
      );

      children.appendChild(childWrapper);
    }

    branch.appendChild(children);
  }

  return branch;
}


function createNodeElement(representation) {
  const isLeaf =
    representation.children.length === 0;

  const isExpanded =
    isLeaf ||
    expandedNodeIds.has(representation.id);

  const node =
    document.createElement("article");

  node.dataset.representationId =
    representation.id;

  node.className =
    "representation-node";

  if (representation.id === "R0") {
    node.classList.add("root-node");
  }

  if (isExpanded) {
    node.classList.add("image-node");
  } else {
    node.classList.add("compact-node");
  }

  /*
   * Native browser tooltip.
   *
   * This is deliberately simpler and more robust
   * than maintaining a custom hover widget.
   */
  node.title =
    makeNodeTooltip(representation.id);

  const toolbar =
    document.createElement("div");

  toolbar.className = "node-toolbar";

  const idButton =
    document.createElement("button");

  idButton.type = "button";
  idButton.className = "rep-number";

  idButton.textContent =
    representation.id;

  idButton.dataset.action =
    "toggle-node";

  idButton.dataset.representation =
    representation.id;

  toolbar.appendChild(idButton);

  if (isExpanded) {
    const actions =
      document.createElement("div");

    actions.className = "node-actions";

    const inspectButton =
      document.createElement("button");

    inspectButton.type = "button";
    inspectButton.className = "node-action";

    inspectButton.textContent = "Inspect";

    inspectButton.dataset.action = "inspect";
    inspectButton.dataset.representation =
      representation.id;

    actions.appendChild(inspectButton);


    const branchButton =
      document.createElement("button");

    branchButton.type = "button";
    branchButton.className = "node-action";

    branchButton.textContent = "Branch";

    branchButton.dataset.action =
      "toggle-branch-chooser";

    branchButton.dataset.representation =
      representation.id;

    actions.appendChild(branchButton);

    toolbar.appendChild(actions);
  }

  node.appendChild(toolbar);

  if (isExpanded) {
    const imageArea =
      document.createElement("div");

    imageArea.className = "node-image-area";

    const canvas =
      document.createElement("canvas");

    canvas.className = "node-thumbnail";

    canvas.width = IMAGE_SIZE;
    canvas.height = IMAGE_SIZE;

    canvas.dataset.renderRepresentation =
      representation.id;

    imageArea.appendChild(canvas);

    node.appendChild(imageArea);

    node.appendChild(
      createBranchChooser(representation.id)
    );
  }

  return node;
}


/* ============================================================
   Transformation chooser
   ============================================================ */

function createBranchChooser(representationId) {
  const chooser =
    document.createElement("div");

  chooser.className =
    "branch-chooser hidden";

  chooser.dataset.branchChooserFor =
    representationId;


  const title =
    document.createElement("div");

  title.className = "branch-title";
  title.textContent =
    "Create child transformation";

  chooser.appendChild(title);


  const options =
    document.createElement("div");

  options.className = "transform-options";


  addTransformButton(
    options,
    representationId,
    "linear",
    "Linear"
  );

  addTransformButton(
    options,
    representationId,
    "log",
    "Log"
  );

  addTransformButton(
    options,
    representationId,
    "sqrt",
    "Square root"
  );

  addTransformButton(
    options,
    representationId,
    "asinh",
    "Asinh"
  );

  chooser.appendChild(options);


  const asinhControls =
    document.createElement("div");

  asinhControls.className =
    "asinh-controls";


  const label =
    document.createElement("label");

  label.textContent = "Asinh softness";


  const input =
    document.createElement("input");

  input.type = "number";
  input.min = "0.0001";
  input.max = "10";
  input.step = "0.01";

  input.value =
    String(DEFAULT_ASINH_SOFTENING);

  input.dataset.asinhValueFor =
    representationId;


  asinhControls.appendChild(label);
  asinhControls.appendChild(input);

  chooser.appendChild(asinhControls);

  return chooser;
}


function addTransformButton(
  container,
  representationId,
  operation,
  label
) {
  const button =
    document.createElement("button");

  button.type = "button";
  button.className = "transform-option";

  button.textContent = label;

  button.dataset.action = "create-branch";

  button.dataset.representation =
    representationId;

  button.dataset.operation = operation;

  container.appendChild(button);
}


function toggleBranchChooser(representationId) {
  const chooser =
    document.querySelector(
      '[data-branch-chooser-for="' +
      representationId +
      '"]'
    );

  if (!chooser) {
    return;
  }

  const isHidden =
    chooser.classList.contains("hidden");

  closeAllBranchChoosers();

  if (isHidden) {
    chooser.classList.remove("hidden");
  }
}


function closeAllBranchChoosers() {
  const choosers =
    document.querySelectorAll(
      ".branch-chooser"
    );

  for (const chooser of choosers) {
    chooser.classList.add("hidden");
  }
}


/* ============================================================
   Render tree images
   ============================================================ */

function renderVisibleNodeImages() {
  const canvases =
    document.querySelectorAll(
      "canvas[data-render-representation]"
    );

  for (const canvas of canvases) {
    const representationId =
      canvas.dataset.renderRepresentation;

    const image =
      reconstructRepresentation(
        representationId
      );

    drawImageToCanvas(image, canvas);
  }
}


function drawImageToCanvas(image, canvas) {
  if (
    canvas.width !== image.width ||
    canvas.height !== image.height
  ) {
    canvas.width = image.width;
    canvas.height = image.height;
  }

  const ctx = canvas.getContext("2d");

  const imageData =
    ctx.createImageData(
      image.width,
      image.height
    );

  for (let i = 0; i < image.pixels.length; i++) {
    const value =
      Math.max(
        0,
        Math.min(1, image.pixels[i])
      );

    const intensity =
      Math.round(value * 255);

    const index = i * 4;

    imageData.data[index] = intensity;
    imageData.data[index + 1] = intensity;
    imageData.data[index + 2] = intensity;
    imageData.data[index + 3] = 255;
  }

  ctx.putImageData(
    imageData,
    0,
    0
  );
}


/* ============================================================
   Compact / expanded nodes
   ============================================================ */

function toggleNodeExpansion(representationId) {
  const representation =
    representations.get(representationId);

  if (!representation) {
    return;
  }

  /*
   * Leaves stay open.
   */
  if (representation.children.length === 0) {
    return;
  }

  if (expandedNodeIds.has(representationId)) {
    expandedNodeIds.delete(
      representationId
    );
  } else {
    expandedNodeIds.add(
      representationId
    );
  }

  renderTree();
}


/* ============================================================
   Tooltip information
   ============================================================ */

function makeNodeTooltip(representationId) {
  const representation =
    representations.get(representationId);

  const path =
    getRepresentationPath(representationId)
      .map(function (node) {
        return node.id;
      })
      .join(" -> ");

  let text =
    representation.id +
    "\nParent: " +
    (
      representation.parentId === null
        ? "source"
        : representation.parentId
    ) +
    "\nTransform: " +
    operationDisplayName(
      representation.operation
    );

  const entries =
    Object.entries(
      representation.parameters
    );

  if (entries.length > 0) {
    text += "\nParameters: ";

    text += entries
      .map(function (entry) {
        return (
          entry[0] +
          "=" +
          entry[1]
        );
      })
      .join(", ");
  }

  text += "\nPath: " + path;

  return text;
}


/* ============================================================
   Inspection panels
   ============================================================ */

function inspectRepresentation(representationId) {
  if (
    inspectionOrder.includes(
      representationId
    )
  ) {
    flashInspectionPanel(
      representationId
    );

    return;
  }

  if (
    inspectionOrder.length >=
    MAX_INSPECTION_PANELS
  ) {
    setFeedback(
      "Four inspection panels already open"
    );

    return;
  }

  /*
   * Append at right-hand end.
   */
  inspectionOrder.push(
    representationId
  );

  renderInspectionPanels();

  setFeedback(
    representationId +
    " opened for inspection"
  );
}


function closeInspectionPanel(representationId) {
  const index =
    inspectionOrder.indexOf(
      representationId
    );

  if (index === -1) {
    return;
  }

  inspectionOrder.splice(index, 1);

  renderInspectionPanels();

  setFeedback(
    representationId +
    " inspection closed"
  );
}


function renderInspectionPanels() {
  const inspectionArea =
    document.getElementById(
      "inspection-area"
    );

  const row =
    document.getElementById(
      "inspection-row"
    );

  row.innerHTML = "";

  if (inspectionOrder.length === 0) {
    inspectionArea.classList.add("empty");

    row.style.removeProperty(
      "--panel-count"
    );

    return;
  }

  inspectionArea.classList.remove("empty");

  row.style.setProperty(
    "--panel-count",
    inspectionOrder.length
  );

  for (const representationId of inspectionOrder) {
    const panel =
      document.createElement("article");

    panel.className =
      "inspection-panel";

    panel.dataset.inspectionRepresentation =
      representationId;


    const toolbar =
      document.createElement("div");

    toolbar.className = "panel-toolbar";


    const repLabel =
      document.createElement("span");

    repLabel.className =
      "panel-representation";

    repLabel.textContent =
      representationId;

    repLabel.title =
      "Locate " +
      representationId +
      " in tree";

    repLabel.dataset.action =
      "locate-node";

    repLabel.dataset.representation =
      representationId;

    toolbar.appendChild(repLabel);


    const actions =
      document.createElement("div");

    actions.className = "panel-actions";


    const locateButton =
      document.createElement("button");

    locateButton.type = "button";
    locateButton.className = "panel-button";

    locateButton.textContent = "Locate";

    locateButton.dataset.action =
      "locate-node";

    locateButton.dataset.representation =
      representationId;

    actions.appendChild(locateButton);


    const closeButton =
      document.createElement("button");

    closeButton.type = "button";
    closeButton.className = "panel-button";

    closeButton.textContent = "Close";

    closeButton.dataset.action =
      "close-panel";

    closeButton.dataset.representation =
      representationId;

    actions.appendChild(closeButton);


    toolbar.appendChild(actions);

    panel.appendChild(toolbar);


    const imageArea =
      document.createElement("div");

    imageArea.className =
      "inspection-image-area";


    const canvas =
      document.createElement("canvas");

    canvas.className =
      "inspection-canvas";

    canvas.width = IMAGE_SIZE;
    canvas.height = IMAGE_SIZE;

    imageArea.appendChild(canvas);

    panel.appendChild(imageArea);

    row.appendChild(panel);


    const image =
      reconstructRepresentation(
        representationId
      );

    drawImageToCanvas(
      image,
      canvas
    );
  }
}


function flashInspectionPanel(representationId) {
  const panel =
    document.querySelector(
      '[data-inspection-representation="' +
      representationId +
      '"]'
    );

  if (!panel) {
    return;
  }

  panel.classList.add("flash");

  window.setTimeout(function () {
    panel.classList.remove("flash");
  }, 700);
}


/* ============================================================
   Locate node
   ============================================================ */

function locateNode(representationId) {
  const representation =
    representations.get(representationId);

  if (!representation) {
    return;
  }

  /*
   * Expand historical nodes so that locating them
   * also reveals their image.
   */
  if (representation.children.length > 0) {
    expandedNodeIds.add(
      representationId
    );

    renderTree();
  }

  requestAnimationFrame(function () {
    const node =
      document.querySelector(
        '[data-representation-id="' +
        representationId +
        '"]'
      );

    if (!node) {
      return;
    }

    node.scrollIntoView({
      behavior: "smooth",
      block: "center",
      inline: "center"
    });
  });
}


/* ============================================================
   Labels and footer
   ============================================================ */

function operationDisplayName(operation) {
  const names = {
    "synthetic-root": "Synthetic root",
    "linear": "Linear",
    "log": "Logarithmic",
    "sqrt": "Square root",
    "asinh": "Asinh"
  };

  if (names[operation]) {
    return names[operation];
  }

  return operation;
}


function updateFooter() {
  const count = representations.size;

  const status =
    document.getElementById("status");

  if (count === 1) {
    status.textContent =
      "1 representation";
  } else {
    status.textContent =
      count + " representations";
  }
}


let feedbackTimer = null;


function setFeedback(message) {
  const feedback =
    document.getElementById("feedback");

  feedback.textContent = message;

  if (feedbackTimer !== null) {
    window.clearTimeout(
      feedbackTimer
    );
  }

  feedbackTimer =
    window.setTimeout(function () {
      feedback.textContent = "Ready";
    }, 2500);
}


/* ============================================================
   Events
   ============================================================ */

function installEventHandlers() {
  document.addEventListener(
    "click",
    function (event) {
      const actionElement =
        event.target.closest(
          "[data-action]"
        );

      if (!actionElement) {
        if (
          !event.target.closest(
            ".branch-chooser"
          )
        ) {
          closeAllBranchChoosers();
        }

        return;
      }

      const action =
        actionElement.dataset.action;

      const representationId =
        actionElement.dataset.representation;


      if (action === "inspect") {
        inspectRepresentation(
          representationId
        );

        return;
      }


      if (action === "close-panel") {
        closeInspectionPanel(
          representationId
        );

        return;
      }


      if (action === "locate-node") {
        locateNode(
          representationId
        );

        return;
      }


      if (action === "toggle-node") {
        toggleNodeExpansion(
          representationId
        );

        return;
      }


      if (
        action ===
        "toggle-branch-chooser"
      ) {
        event.stopPropagation();

        toggleBranchChooser(
          representationId
        );

        return;
      }


      if (action === "create-branch") {
        const operation =
          actionElement.dataset.operation;

        const parameters = {};

        if (operation === "asinh") {
          const input =
            document.querySelector(
              '[data-asinh-value-for="' +
              representationId +
              '"]'
            );

          let value =
            Number(input.value);

          if (
            !Number.isFinite(value) ||
            value <= 0
          ) {
            value =
              DEFAULT_ASINH_SOFTENING;
          }

          parameters.softening =
            value;
        }

        createBranch(
          representationId,
          operation,
          parameters
        );

        return;
      }
    }
  );


  document.addEventListener(
    "keydown",
    function (event) {
      if (event.key === "Escape") {
        closeAllBranchChoosers();
      }
    }
  );
}


/* ============================================================
   Initialise astriage
   ============================================================ */

function initialiseAstriage() {
  installEventHandlers();

  renderTree();

  renderInspectionPanels();

  updateFooter();

  console.log(
    "astriage branching prototype initialised"
  );
}


initialiseAstriage();
