# Field Notes — Vol. 03

The personal portfolio of **Adharsh Prabaharan** — a single-page editorial site built with plain HTML, CSS, vanilla ES modules and Three.js. No framework, no bundler, no build step.

The concept treats a career as an engineer's field journal: the hero is a noise-displaced topographic field, work history is a 3D route with four stops, side projects are drag-to-spin "specimens", off-screen life is a wall of postcards and liner notes, and the closing chapter is a shader eclipse.

## Run locally

Everything is static, but the page uses ES modules and an import map, so it must be served over HTTP rather than opened as a `file://` URL.

```bash
# from this directory
python3 -m http.server 4173
# then open http://localhost:4173
```

Any static host works as-is (GitHub Pages, Cloudflare Pages, Netlify, S3, nginx). There is nothing to install or compile.

## What's inside

```
index.html                      All content, SEO metadata, JSON-LD, dialogs, import map
robots.txt                      Crawl policy + sitemap pointer
sitemap.xml                     Single-URL sitemap for the canonical domain
site.webmanifest                Name, theme colour and app icons for installable/PWA contexts
assets/
  css/
    base.css                    Fonts, design tokens, reset, typography, buttons, reveals
    chrome.css                  Loader, header, mobile menu, cursor, palette, lightbox, toast
    sections.css                Hero, work, projects, off-screen, contact + responsive rules
  fonts/                        Vendored woff2: Archivo (variable), Instrument Serif, DM Mono
  img/
    favicon.svg                 SVG mark
    apple-touch-icon.png        180×180 home-screen icon
    icon-192.png, icon-512.png  Manifest icons
    og-cover.jpg                1200×630 social preview card
    projects/                   Project screenshots
    travel/                     Travel photos
  js/
    main.js                     Boot + wiring of scenes and UI modules
    core/
      ticker.js                 One shared requestAnimationFrame loop for every scene
      gl.js                     Renderer creation, sizing, visibility, damping, palette
      glsl.js                   Shared GLSL (3D simplex noise, soft point mask)
    scenes/
      hero-field.js             Hero "Field" — topographic strands, ember glow, dust, bloom
      work-trajectory.js        Work "Trajectory" — dotted terrain, route spline, four nodes
      contact-eclipse.js        Contact "Eclipse" — shader orb, halo, orbit ring, dust
      travel-atlas.js           Off-screen "Atlas" — dotted 3D relief map, stop markers, route arcs
      artifacts/
        common.js               Shared specimen stage (sizing, drag inertia, visibility)
        vault.js                FShare — wireframe shell + molten shader core
        network.js              Go Discord — orbiting nodes + live distance-based links
        threads.js              Breadit — isometric pillar grid with radial waves
        index.js                initArtifact(canvas, kind, options)
    ui/
      loader.js                 Count-up intro + split-panel exit (skipped on revisit)
      header.js                 Theme switching, progress bar, active link, mobile menu, IST clock
      cursor.js                 Custom cursor (top-layer aware), hover/label states, magnetic buttons
      reveals.js                IntersectionObserver reveals + tilt cards
      kit.js                    Field-kit "living type wall" — per-word collage hover
      atlas.js                  Travel atlas ↔ postcard stop sync and lookup
      work.js                   Role accordions + readout/scene/tag sync
      postcards.js              Postcard lightbox with a shared-element photo flight
      palette.js                Command palette (sections, links, projects, roles, skills), copy-email, toast
    vendor/three/               Three.js r187 (module build + needed postprocessing addons)
docs/superpowers/
  specs/                        Design spec for this version
  plans/                        Implementation plan
```

## Editing content

- **Text, roles, projects, lists, links** — edit `index.html`. Work roles are `<article class="role" data-index="0..3">` elements; each carries `data-company`, `data-role`, `data-period` and `data-focus` on the article so the trajectory readout stays in sync without touching JS. Stop indices run oldest → newest (0 = Codingmart … 3 = IDFC FIRST Bank). The company tags drawn over the trajectory scene are the `.route-tag[data-tag="0..3"]` buttons in `.route__stage` — keep the same indices. Clicking a tag or a 3D node opens that role and scrolls to it.
- **Travel atlas** — `scenes/travel-atlas.js` embeds a simplified India outline and six stop coordinates matching the postcards. Each postcard button and each `.atlas-pin` / `.atlas-stop` carries a matching `data-lightbox` / `data-atlas-postcard` key (`coorg`, `manali`, `kochi`, `muzhappilangad`, `agra`, `bengaluru`); keep them in sync if you add or reorder a postcard.
- **Field kit / skills section** — one unified skills wall: a single dark stage listing all thirty-two tools grouped into five vertical discipline clusters (`.kit-group` → `.kit-group__tools` → `.kit-word`). Every skill has its official brand icon via the inline `#sk-*` sprite symbols and uses the same Instrument Serif italic face, size and resting colour. Icons gently drift on an idle loop and pop/rotate to vermilion on hover; `ui/kit.js` gives each word its own hover/leave colour cross-fade + transform transition with no layout shift. Touch devices keep the static poster.
- **Field index cards** — the four recommendation lists are `.rec-slot` → `.rec` cards with colour variants `rec--ink`, `rec--hot`, `rec--mat`, `rec--deep`. Rows are plain `.rec__row` list items (number, name, dotted leader, note). Pure HTML/CSS, so all four lists are always readable, with or without JS.
- **Icons** — arrows, close and copy are inline SVG symbols (`#i-arrow-ne`, `#i-arrow-down`, `#i-arrow-up`, `#i-close`, `#i-copy`) defined once at the top of `<body>`. Use `<svg class="ic" aria-hidden="true"><use href="#i-arrow-ne"></use></svg>` instead of literal glyphs like `↗`, which can fall back to colour emoji on phones.
- **Design tokens** — colours, fonts, gutter, max width and easing live at the top of `assets/css/base.css`. Each section declares `data-theme="dark"` or `"light"`; the header reads that attribute to re-theme itself. The skills section switches theme inside one section: `section.skills` is `light` (paper header), `.skills__stage` is `dark` (ink wall).
- **SEO** — `index.html` carries title/description, canonical, Open Graph + Twitter tags, an OG cover (`assets/img/og-cover.jpg`, 1200×630) and a JSON-LD `@graph` (WebSite, ProfilePage, Person). `robots.txt`, `sitemap.xml` and `site.webmanifest` sit at the repo root. The domain is set to **`https://adhupraba.com/`** in those tags, in the JSON-LD, and in `robots.txt` / `sitemap.xml` — update all of them if the site moves.
- **Command palette destinations** — `ITEMS` at the top of `assets/js/ui/palette.js` holds the static sections and links; projects, roles and all skills are discovered from the DOM at boot (so searching “Kafka” or “FShare” jumps straight to it). `icon: 'arrow-ne' | 'copy' | 'arrow-down'` renders a sprite icon; otherwise `idx` is shown as text.
- **WebGL scenes** — each scene is self-contained and exports an `init*` function returning a small handle (`setScroll`, `setActiveStop`, `react`, `dispose`). Counts, colours and camera framing are constants at the top of each file. Project link hovers trigger the specimen reactions; email hover/copy triggers the eclipse flare.

## Behaviour worth knowing

- **One RAF loop.** `core/ticker.js` runs every scene from a single `requestAnimationFrame`; each task is paused when its section scrolls offscreen, and the loop sleeps when nothing is visible or the tab is hidden.
- **Loader can't trap you.** Shown once per session (`sessionStorage` `ap:visited`), skipped under reduced motion, and hard-capped by timers in both the inline head script and `ui/loader.js`. If the module never boots, `loader-failed` unlocks the page and reveals all content.
- **Reduced motion.** The loader is skipped, CSS transitions collapse, auto-rotations stop and each WebGL scene renders a single static frame. The postcard collage keeps its composed rotations.
- **No JavaScript.** Content is never hidden (all reveal states are gated behind `.js`), canvases are hidden, and dead controls (palette hint, mobile menu toggle) are removed. The hero falls back to solid ink.
- **No WebGL.** Renderer creation is wrapped and failures add `.webgl-fallback`, which hides canvases and keeps the CSS stage frames and ink/ember radial backgrounds.
- **Postcard lightbox flight.** The lightbox `<dialog>` is a transparent full-viewport top-layer stage. On open, `ui/postcards.js` clones the photo and animates it (FLIP-style) from the clicked postcard into the centred frame while the scrim and caption fade in; closing (button, Esc, backdrop) flies it back to its card before the dialog closes and focus returns. Under reduced motion it's an instant modal.
- **Travel atlas.** The Off-the-clock map is a dotted 3D relief of India with six glowing stops and connecting route arcs. Drag to tilt; hovering or focusing a map pin, ledger stop, or postcard highlights its marker on both surfaces; clicking a pin or ledger stop opens that postcard in the same lightbox.
- **Keyboard.** Skip link, native `<dialog>` modals for palette and lightbox (focus trapping/return handled by the browser), `aria-expanded`/`aria-controls` disclosures, focus preview on role cards, Esc closes the mobile menu and lightbox, `⌘K`/`Ctrl+K` or `/` opens the palette, arrow keys + Enter drive it.
- **Cursor over modals.** `<dialog>` sits in the browser's top layer, above any z-index. The custom cursor carries `popover="manual"`, so `ui/cursor.js` re-shows it after a dialog opens and it stays visible over the lightbox and palette; browsers without the Popover API fall back to the native pointer while a dialog is open.
- **Touch.** The custom cursor and tilt/magnetic effects only run on fine pointers; postcards become a horizontal snap carousel, the skills wall stays static, and the route/atlas/specimens support drag-orbit with vertical page scroll preserved. Icons are SVG everywhere, so nothing turns into an emoji on iOS/Android.
- **No third-party requests.** Fonts, Three.js and images are all served locally.

## Browser support

Modern evergreen browsers: Chrome/Edge, Firefox and Safari (recent versions). Uses ES modules + import maps, CSS custom properties, `clamp()`, `svh` units, native `<dialog>`, `:has()`, `overflow: clip` and WebGL2.

## Credits

- [Three.js](https://threejs.org/) r187 (MIT) — vendored build plus `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `OutputPass`, `ShaderPass`, `MaskPass`, `Pass` and their shader dependencies.
- Fonts (SIL Open Font License): **Archivo** (Omnibus-Type), **Instrument Serif** (Instrument), **DM Mono** (Colophon Foundry).
- Skills wall icons: brand marks from [Simple Icons](https://simpleicons.org/) (CC0), the React Native and Go-chi glyphs from Tabler Icons (MIT), and the Microservices glyph from Carbon Icons (Apache-2.0), inlined into the page sprite.
- India outline coordinates for the travel atlas derived from [Natural Earth](https://www.naturalearthdata.com/) public-domain data.
- 3D simplex noise GLSL by Ian McEwan / Stefan Gustavson (Ashima Arts / stegu), MIT.
- Photography, project screenshots and written content are Adharsh's own.
