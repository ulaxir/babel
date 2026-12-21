# The Library of Babel

An endless, realistic 3D library where every possible book is already written. Type any sentence and the library takes you to the exact hexagon, wall, shelf, volume and page where it exists.

Inspired by Jorge Luis Borges' short story *La biblioteca de Babel* (1941). Available in Spanish and English.

![The library](public/og.jpg)

## How it works

Nothing is stored. Each page has an address, and a reversible function maps the address to the page's text and back:

```
address  ──►  index N  ──►  A·N + B (mod 29³²⁰⁰)  ──►  diffusion  ──►  3200 symbols
```

- **The alphabet** has 29 symbols: 26 letters, space, comma and period. A page is 40 lines of 80 symbols, so there are 29³²⁰⁰ possible pages, a number with 4,680 digits.
- **The address** (hexagon, wall 1–4, shelf 1–5, volume 1–32, page 1–410) becomes a single integer `N`.
- **An affine map** `A·N + B mod 29³²⁰⁰` scatters neighbouring indices across the whole space. `A` is not divisible by 29, so it has a modular inverse.
- **Two diffusion passes** make every symbol depend on all the others, so consecutive pages look nothing alike. Each pass can be undone.
- **Searching** runs the same steps backwards: place your sentence on a page, undo the diffusion, multiply by `A⁻¹` and read the address. It takes milliseconds.

All of this lives in [`src/babel.js`](src/babel.js) and uses `BigInt`. The tests in [`test/babel.test.js`](test/babel.test.js) check that every round trip is exact.

## The scene

- **Three.js** with physically based materials and photographic textures (parquet, walnut, plaster).
- **Lighting:** two lamps per hexagon, with soft shadows. N8AO ambient occlusion gives the contact shadows between books, and bloom makes the glass glow. AgX tone mapping, a vignette and film grain finish the image.
- **Books:** 640 per hexagon, drawn as one instanced mesh. Each spine picks one of 64 bindings from an atlas generated at load time: leather, raised bands, gold leaf and paper labels.
- **Floors:** the well shows the floors above and below. Moving between floors animates the camera, then quietly swaps the content, so the library never ends.
- **Lower quality on touch devices:** fewer floors, no shadows and half-resolution AO.

## Run it

```bash
npm install
npm run dev      # local server with hot reload
npm test         # tests for the bijection
npm run build    # production build in dist/
```

Set `VITE_SITE_URL` in `.env` to the public domain (for example `https://example.com`) so the social preview image gets an absolute URL.

## Deploy

The site is static. On Cloudflare Pages: connect the repository, build command `npm run build`, output directory `dist`. `public/_headers` sets the caching rules.

## Credits

- Textures: [Poly Haven](https://polyhaven.com), CC0.
- Typeface: EB Garamond by Georg Duffner, SIL Open Font License.
- Idea: Jorge Luis Borges. This project contains no text from the story.

## License

[MIT](LICENSE)
