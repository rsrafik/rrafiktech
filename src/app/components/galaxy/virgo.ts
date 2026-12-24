// The constellation Virgo, from catalogue positions (J2000 right ascension in
// hours, declination in degrees) and visual magnitudes. Colours follow each
// star's spectral class: Spica is a hot blue-white B star, Minelauva and
// Nu Virginis are red giants, Vindemiatrix a yellow giant.
export interface VirgoStar {
  id: string;
  name: string;
  ra: number;
  dec: number;
  mag: number;
  color: [number, number, number];
}

export const VIRGO_STARS: VirgoStar[] = [
  { id: "alpha", name: "Spica", ra: 13.4199, dec: -11.161, mag: 0.97, color: [0.68, 0.8, 1.0] },
  { id: "theta", name: "Theta Virginis", ra: 13.1658, dec: -5.539, mag: 4.38, color: [0.86, 0.91, 1.0] },
  { id: "gamma", name: "Porrima", ra: 12.6943, dec: -1.449, mag: 2.74, color: [1.0, 0.97, 0.88] },
  { id: "eta", name: "Zaniah", ra: 12.3318, dec: -0.667, mag: 3.89, color: [0.88, 0.92, 1.0] },
  { id: "beta", name: "Zavijava", ra: 11.8449, dec: 1.765, mag: 3.61, color: [1.0, 0.95, 0.82] },
  { id: "nu", name: "Nu Virginis", ra: 11.7643, dec: 6.529, mag: 4.03, color: [1.0, 0.68, 0.48] },
  { id: "omicron", name: "Omicron Virginis", ra: 12.0868, dec: 8.733, mag: 4.12, color: [1.0, 0.88, 0.66] },
  { id: "delta", name: "Minelauva", ra: 12.9267, dec: 3.397, mag: 3.38, color: [1.0, 0.62, 0.42] },
  { id: "epsilon", name: "Vindemiatrix", ra: 13.0363, dec: 10.959, mag: 2.83, color: [1.0, 0.87, 0.62] },
  { id: "zeta", name: "Heze", ra: 13.5782, dec: -0.596, mag: 3.37, color: [0.88, 0.92, 1.0] },
  { id: "tau", name: "Tau Virginis", ra: 14.0274, dec: 1.544, mag: 4.26, color: [0.88, 0.92, 1.0] },
  { id: "109", name: "109 Virginis", ra: 14.7708, dec: 1.893, mag: 3.72, color: [0.84, 0.9, 1.0] },
  { id: "kappa", name: "Kang", ra: 14.2149, dec: -10.274, mag: 4.19, color: [1.0, 0.74, 0.5] },
  { id: "iota", name: "Syrma", ra: 14.2669, dec: -6.001, mag: 4.08, color: [1.0, 0.95, 0.84] },
  { id: "mu", name: "Rijl al Awwa", ra: 14.7177, dec: -5.658, mag: 3.88, color: [1.0, 0.96, 0.86] },
];

// The stick figure, in the order it is drawn on load: out from Spica, around the
// body, along both arms to the head, then down the two legs.
export const VIRGO_LINES: [string, string][] = [
  ["alpha", "theta"],
  ["theta", "gamma"],
  ["gamma", "eta"],
  ["eta", "beta"],
  ["beta", "nu"],
  ["eta", "omicron"],
  ["gamma", "delta"],
  ["delta", "epsilon"],
  ["delta", "zeta"],
  ["zeta", "alpha"],
  ["zeta", "tau"],
  ["tau", "109"],
  ["alpha", "kappa"],
  ["kappa", "iota"],
  ["iota", "mu"],
];

const RA0 = 13.2;
const DEG = Math.PI / 180;

/** Gnomonic projection about the middle of the figure. East is +x here. */
export function virgoPlane(star: VirgoStar): { x: number; y: number } {
  const dRa = (star.ra - RA0) * 15 * DEG;
  const dec = star.dec * DEG;
  return { x: Math.tan(dRa), y: Math.tan(dec) / Math.cos(dRa) };
}
