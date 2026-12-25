# rrafik.tech

My personal site, live at [www.rrafik.tech](https://www.rrafik.tech).

It is a galaxy you can fly through. Every project is a planet on its own orbit around a
star that stands in for me. Select a planet and you land on it in a cockpit, where a
monitor shows the work and the mission computer types out its story.

![The galaxy: a star at the centre with the project planets on their orbits](public/og-image.jpg)

## Built with

- React 18 and TypeScript, bundled by Vite
- Three.js for the scene, with custom GLSL shaders for the star, the planets and the
  landscapes you land on
- React Router, which loads the galaxy on demand so the page paints before Three.js arrives
- Tailwind CSS for the base styles

## Running it

Needs Node 20 or newer.

```bash
npm install
npm run dev        # local server with hot reload
npm run typecheck  # check the TypeScript
npm run build      # production build into dist/
npm run preview    # serve the production build
```

## Where things are

| Path | What it holds |
| --- | --- |
| `src/app/data/projects.ts` | The projects and the bio. All of the site's words live here. |
| `src/app/components/galaxy/GalaxyLanding.tsx` | The page: the cockpit, the monitor, the mission computer, the loading screen. |
| `src/app/components/galaxy/GalaxyEngine.ts` | The Three.js scene: the star, the planets, the camera and the landings. |
| `src/app/components/galaxy/shaders.ts`, `surface.ts` | The GLSL shaders. |
| `src/app/components/galaxy/galaxy.css` | Every style the galaxy uses, and its typefaces. |
| `src/app/components/ErrorPage.tsx` | What a visitor sees if the galaxy cannot load. |
| `src/app/routes.ts` | The one route, and the redirect that sends every other address to it. |
| `public/` | Files served as they are: the icon, the link-preview image, the Star Jedi fonts. |

### Adding a project

Add an entry to `projects` in `src/app/data/projects.ts`. Each entry becomes a planet on
its own orbit. While there are fewer than five projects, the empty orbits get dark
placeholder planets.

## Deploying

Pushing to `main` runs `.github/workflows/deploy.yml`, which type-checks, builds, and
publishes `dist/` to GitHub Pages. The `CNAME` file points Pages at `www.rrafik.tech`.

Anything in `public/` is published to the open web, so nothing private belongs there.

## Credits

- Planet surface maps from [Solar System Scope](https://www.solarsystemscope.com/textures/),
  based on NASA imagery, CC BY 4.0.
- Landscape panoramas `kiara_1_dawn` and `goegap` from [Poly Haven](https://polyhaven.com), CC0.
- Ice landscape: "Port-charcot 20241228 130716728.PANO.jpg" by Bangerth, Wikimedia Commons,
  CC BY 4.0, cropped and retouched.
- Barren landscape: NASA, Apollo 17 lunar surface panorama (jsc2004e52776).
- Star Jedi lettering by Boba Fonts, free for personal use.
- Michroma, Exo 2, Share Tech Mono, Barlow Semi Condensed, Space Grotesk and IBM Plex Mono,
  all under the SIL Open Font License, bundled through [Fontsource](https://fontsource.org).
