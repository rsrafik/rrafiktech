import imgCharcoal from "../../assets/artwork-1.png";
import imgCharcoal2 from "../../assets/artwork-2.png";
import imgCharcoal3 from "../../assets/artwork-3.png";
import imgCharcoal4 from "../../assets/artwork-4.png";
import imgCharcoal5 from "../../assets/artwork-5.png";
import imgCharcoal6 from "../../assets/artwork-6.png";
import imgSite from "../../assets/pond-in-the-woods.png";
import imgElemental from "../../assets/elemental-beauty.jpg";
import imgJurix from "../../assets/jurix.jpg";
import imgGeoProbe from "../../assets/geoprobe-placeholder.svg";
import imgPortrait from "../../assets/rachel-rafik.webp";

/**
 * Every entry here becomes one planet on its own orbit ring in the galaxy.
 * The entries are in orbit order, innermost first: hot rock nearest the star, then
 * the temperate worlds, then the giants out past the frost line.
 * Add a project and a new ring + planet appears; while there are fewer than
 * MIN_ORBITS projects the remaining rings get dim, unlit placeholder planets.
 */
export interface Project {
  id: string;
  name: string;
  /** Short line shown under the name. */
  tagline: string;
  description: string;
  image: string;
  imageAlt: string;
  /**
   * More pictures for the cockpit monitor, in order, starting with `image`. With more
   * than one, the monitor gets a pair of keys to wind through them.
   */
  gallery?: { src: string; alt: string }[];
  /**
   * How the monitor shows this project's pictures. "cover" (the default) crops them to fill
   * the screen; "contain" shows each one whole, with blank screen where its shape differs.
   */
  fit?: "cover" | "contain";
  tech?: string[];
  link?: { label: string; href: string; external?: boolean };
  /** Which kind of planet this project is. Left out, the kinds are dealt out in order. */
  planet?: PlanetKind;
}

/** The planet kinds, in the order the galaxy deals them out. */
export const PLANET_KINDS = ["terran", "ringed", "volcanic", "ice", "desert", "ocean"] as const;
export type PlanetKind = (typeof PLANET_KINDS)[number];

export const MIN_ORBITS = 5;

// DRAFT CONTENT: Charcoal Portfolio and rrafik.tech are built from what is already
// on this site, Jurix and Elemental Beauty from the projects' own READMEs, and
// GeoProbe from the résumé. Replace / extend freely.
export const projects: Project[] = [
  {
    id: "jurix",
    name: "Jurix",
    tagline: "Legal research for people without legal training",
    description:
      "A team project at Purdue. You describe your situation, confirm the facts the model pulls out of it, and Jurix searches statutes and case law for you. Every sentence of its answer links to the passage it came from, and a second pass removes any sentence its sources don't support. It also explains uploaded documents clause by clause.",
    image: imgJurix,
    imageAlt: "A courtroom, from the Jurix landing page",
    tech: ["Next.js", "React", "FastAPI", "PostgreSQL", "pgvector", "Clerk"],
    link: { label: "View the source", href: "https://github.com/ShreyAgarwal71/Jurix", external: true },
    planet: "desert",
  },
  {
    id: "elemental-beauty",
    name: "Elemental Beauty",
    tagline: "The site a Purdue cosmetic science club runs on",
    description:
      "Elemental Beauty is the student-run cosmetic science and formulation club I co-founded at Purdue, where I'm the software designer and engineer. The public page has soap bubbles drawn by a single hand-written WebGL shader. Behind it are the tools the club uses every day: lab sign-ups with waitlists, QR check-in, a shared calendar, dues and the treasurer's ledger.",
    image: imgElemental,
    imageAlt: "The Elemental Beauty landing page",
    tech: ["Next.js", "React", "Tailwind", "Express", "Prisma", "PostgreSQL", "WebGL"],
    link: { label: "Visit elementalbeauty.org", href: "https://elementalbeauty.org", external: true },
    planet: "terran",
  },
  {
    // The repository is private and the paper is not out: everything said here is
    // already on the résumé, and there is no link to the code.
    id: "geoprobe",
    name: "GeoProbe",
    tagline: "Research on whether LLMs can answer questions about real places",
    description:
      "Ongoing research with PhD researchers at Purdue on making language models reliable at real-world location questions. I wrote a benchmark of 165 queries over OpenStreetMap data, with the ground truth computed in PostGIS, covering nearest-neighbour search, routing and spatial joins. Answering on their own, the models scored near-zero F1. Grounded in deterministic PostGIS tools through the Model Context Protocol, they reached 100% accuracy.",
    // a drawn stand-in until there is a figure that can be shown
    image: imgGeoProbe,
    imageAlt: "A drawn street map with a route and a nearest-place search marked on it",
    tech: ["Python", "PostgreSQL", "PostGIS", "OpenStreetMap", "MCP", "LLMs"],
    planet: "ocean",
  },
  {
    id: "rrafik-tech",
    name: "rrafik.tech",
    tagline: "The site you are flying through",
    description:
      "My personal site, built as a galaxy you can fly through. Every project is a planet on its own orbit around a star that stands in for me. Select one and you land on it in a cockpit, where a monitor shows the work and the mission computer types out its story. The stars, planets and landscapes are drawn with Three.js and custom GLSL shaders.",
    image: imgSite,
    imageAlt: "Pond in the Woods, the painting from the site's first home page",
    tech: ["React", "TypeScript", "Vite", "Three.js", "GLSL", "TailwindCSS"],
    link: { label: "View the source", href: "https://github.com/rsrafik/rrafiktech", external: true },
    planet: "ringed",
  },
  {
    id: "charcoal-portfolio",
    name: "Charcoal Portfolio",
    tagline: "Selected works in charcoal and graphite",
    description:
      "A gallery of six drawings, among them The Performer, Bound, Severed Soul and King Among Gods. Charcoal is my specialization, and this collection is where the art side of my work lives.",
    image: imgCharcoal,
    imageAlt: "The Performer, charcoal on paper",
    gallery: [
      { src: imgCharcoal, alt: "The Performer, charcoal on paper" },
      { src: imgCharcoal2, alt: "Bound, charcoal on canvas" },
      { src: imgCharcoal3, alt: "Severed Soul, charcoal on paper" },
      { src: imgCharcoal4, alt: "The Chosen One, charcoal on paper" },
      { src: imgCharcoal5, alt: "King Among Gods, graphite on paper" },
      { src: imgCharcoal6, alt: "Skullborne, charcoal on paper" },
    ],
    fit: "contain",
    tech: ["Charcoal", "Graphite", "Paper", "Canvas"],
    planet: "ice",
  },
];

export const bio = {
  name: "Rachel Rafik",
  role: "Developer, Artist, Designer",
  /** shown on the cockpit monitor while the ship holds station over the star */
  portrait: imgPortrait,
  portraitAlt: "Rachel Rafik",
  paragraphs: [
    "I'm a mixed-culture (50/50 mix) person born and raised in the US. I speak 3 languages, and my goal is to learn one per continent.",
    "I'm a Computer Science major at Purdue University and have been coding for 6 years. I'm concentrating in Software Engineering and Machine Intelligence, with a strong interest in web and database development and machine learning. I have two minors: Management and Arabic.",
    "I'm also an artist. My specialization is in charcoal.",
  ],
  links: [
    { label: "GitHub", href: "https://github.com/rsrafik" },
    { label: "LinkedIn", href: "https://www.linkedin.com/in/rachel-rafik-29841b2b1/" },
    // Hidden for now, and the PDF itself is off the site: it carries a phone number and
    // an email, so it sits in archive/ (never published). To bring the link back, put a
    // copy without those details in public/ and uncomment this.
    // { label: "Résumé", href: "/Rachel_Rafik_Resume.pdf" },
  ],
};
