// Liquid glass: gives every `.gx-liquid` element a real lens.
//
// The clear capsule look needs refraction, which CSS alone cannot do. Each
// element gets its own SVG filter whose displacement map is shaped to the
// element: neutral in the middle (the view passes straight through) and
// increasingly bent toward the rim, so whatever is behind the button is
// squeezed and magnified at its edges the way a thick piece of glass does it.
// Red, green and blue are bent by slightly different amounts for a faint
// colour fringe on the rim.
//
// Only Chromium renders SVG filters inside backdrop-filter. Everywhere else
// the stylesheet's plain clear-glass fallback stays in place.

const SVG_NS = "http://www.w3.org/2000/svg";

function supportsLens(): boolean {
  if (typeof navigator === "undefined" || typeof CSS === "undefined") return false;
  return /Chrom(e|ium)\//.test(navigator.userAgent) && CSS.supports("backdrop-filter", "url(#a)");
}

/** Displacement map for a w x h capsule: R carries the x shift, B the y shift. */
function lensMap(w: number, h: number, radius: number): string {
  const edge = Math.max(3, Math.min(w, h) * 0.26);
  const soft = edge * 0.5;
  const svg = `<svg xmlns="${SVG_NS}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs>
<linearGradient id="r" x1="100%" y1="0%" x2="0%" y2="0%"><stop offset="0%" stop-color="#000"/><stop offset="100%" stop-color="#f00"/></linearGradient>
<linearGradient id="b" x1="0%" y1="100%" x2="0%" y2="0%"><stop offset="0%" stop-color="#000"/><stop offset="100%" stop-color="#00f"/></linearGradient>
<filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${soft}"/></filter>
</defs>
<rect width="${w}" height="${h}" fill="#7f007f"/>
<rect width="${w}" height="${h}" rx="${radius}" fill="url(#r)"/>
<rect width="${w}" height="${h}" rx="${radius}" fill="url(#b)" style="mix-blend-mode:screen"/>
<rect x="${edge}" y="${edge}" width="${Math.max(0, w - 2 * edge)}" height="${Math.max(0, h - 2 * edge)}" rx="${Math.max(0, radius - edge)}" fill="#7f007f" filter="url(#s)"/>
</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

interface Lens {
  filter: SVGFilterElement;
  image: SVGFEImageElement;
  bends: SVGFEDisplacementMapElement[];
  w: number;
  h: number;
}

let seq = 0;

function createLens(defs: SVGDefsElement): Lens & { id: string } {
  const id = `gx-lens-${++seq}`;
  const filter = el("filter", { id, x: 0, y: 0, width: "100%", height: "100%", "color-interpolation-filters": "sRGB" });
  const image = el("feImage", { x: 0, y: 0, result: "map", preserveAspectRatio: "none" });
  filter.appendChild(image);
  const bends: SVGFEDisplacementMapElement[] = [];
  const channels: [string, string][] = [
    ["r", "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"],
    ["g", "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"],
    ["b", "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"],
  ];
  for (const [name, matrix] of channels) {
    const bend = el("feDisplacementMap", {
      in: "SourceGraphic",
      in2: "map",
      xChannelSelector: "R",
      yChannelSelector: "B",
      result: `bent-${name}`,
    });
    bends.push(bend);
    filter.appendChild(bend);
    filter.appendChild(el("feColorMatrix", { in: `bent-${name}`, type: "matrix", values: matrix, result: name }));
  }
  filter.appendChild(el("feBlend", { in: "r", in2: "g", mode: "screen", result: "rg" }));
  filter.appendChild(el("feBlend", { in: "rg", in2: "b", mode: "screen", result: "rgb" }));
  filter.appendChild(el("feGaussianBlur", { in: "rgb", stdDeviation: 0.35 }));
  defs.appendChild(filter);
  return { id, filter, image, bends, w: 0, h: 0 };
}

function shapeLens(lens: Lens, target: HTMLElement) {
  const w = Math.round(target.offsetWidth);
  const h = Math.round(target.offsetHeight);
  if (!w || !h || (w === lens.w && h === lens.h)) return;
  lens.w = w;
  lens.h = h;
  const radius = Math.min(parseFloat(getComputedStyle(target).borderTopLeftRadius) || 0, Math.min(w, h) / 2);
  lens.image.setAttribute("width", String(w));
  lens.image.setAttribute("height", String(h));
  lens.image.setAttribute("href", lensMap(w, h, radius));
  // how far the rim bends the view, in px; a little more per colour channel
  const bend = Math.min(Math.min(w, h) * 0.95, 64);
  lens.bends.forEach((node, i) => node.setAttribute("scale", String(bend * (1 + i * 0.09))));
}

/**
 * Watches `root` and fits a lens to every `.gx-liquid` element in it, including
 * ones added later. Returns a function that undoes everything.
 */
export function attachLiquidGlass(root: HTMLElement): () => void {
  if (!supportsLens()) return () => {};

  const svg = el("svg", { width: 0, height: 0, "aria-hidden": "true", focusable: "false" });
  svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
  const defs = el("defs", {});
  svg.appendChild(defs);
  root.appendChild(svg);

  const lenses = new Map<HTMLElement, Lens & { id: string }>();
  const sizes = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const lens = lenses.get(entry.target as HTMLElement);
      if (lens) shapeLens(lens, entry.target as HTMLElement);
    }
  });

  const scan = () => {
    for (const node of root.querySelectorAll<HTMLElement>(".gx-liquid")) {
      if (lenses.has(node)) continue;
      const lens = createLens(defs);
      lenses.set(node, lens);
      shapeLens(lens, node);
      node.style.backdropFilter = `url(#${lens.id}) saturate(1.6) brightness(1.1)`;
      node.dataset.lens = "1";
      sizes.observe(node);
    }
    for (const [node, lens] of lenses) {
      if (node.isConnected) continue;
      sizes.unobserve(node);
      lens.filter.remove();
      lenses.delete(node);
    }
  };

  scan();
  const tree = new MutationObserver(scan);
  tree.observe(root, { childList: true, subtree: true });

  return () => {
    tree.disconnect();
    sizes.disconnect();
    for (const node of lenses.keys()) {
      node.style.backdropFilter = "";
      delete node.dataset.lens;
    }
    lenses.clear();
    svg.remove();
  };
}
