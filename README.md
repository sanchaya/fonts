# ಫಾಂಟ್ಸ್ ಸಂಚಯ - Kannada Fonts Showcase

**🔗 https://fonts.sanchaya.net** — the Kannada font index & directory, and home of the Sanchaya Type Foundry (original and historical revival typefaces, open-source downloads).

The Express app (`npm start`) is the site. `npm run build` additionally pre-renders the SEO layer into `dist/` (family, foundry, directory, category and guide pages, specimen images, `sitemap.xml`, `robots.txt`, homepage SEO fragments); `index.js` serves it alongside the existing pages when `dist/` exists. Run the build on deploy (Docker does; Heroku-style hosts run it automatically).

Sanchaya is building an index for Kannada fonts to locate, preview, and identify fonts. This project is crowdsourced from the community.

## Font License Notes

Fonts stored in this project are for educational and research purposes only. Each font retains its own license (SIL OFL, Proprietary, Free, etc.) as noted in its metadata and folder.

## Project License

The project code (Express server, views, scripts) is licensed under the **MIT License**. See [LICENSE](./LICENSE).

## Features

- **Font Browser** — Browse, search, and filter 70+ Kannada font families
- **Font Detail** — View glyphs, OpenType features, and font metadata per font
- **Statistics** — Dashboard showing font counts, foundries, and license distribution
- **Visualizations** — Word cloud, font comparison, glyph gallery, and font bingo
- **Unicode Character Blocks** — Reference table of all 346 Unicode blocks (Unicode 17.0). Click any block to expand its character grid; paste a character into the search to find which block it belongs to.
- **RENDERING QA** — Dual-engine font rendering comparison (browser native vs HarfBuzz) on each font detail page
- **Bug Reports** — Submit and acknowledge font rendering issues
- **Font Suggestions** — Community-driven font submission

## Tulu–Tigalari collection

The [Tulu collection](https://fonts.sanchaya.net/tulu) indexes nine families (14 audited binaries), separate from the Kannada catalogue. Each version has source and license information, cmap coverage, OpenType features and a glyph inventory. The two licensed Mallige Unicode releases provide browser previews, syllabary, TypeTest comparison and HarfBuzz/FreeType inspection. Other records link to their upstream sources until redistribution rights are confirmed.

Coverage uses the 80 officially assigned Unicode 17.0 characters. Unassigned proposal positions are reported separately; legacy Latin/Malayalam mappings have no Unicode coverage grade. Browser fallback and missing-glyph diagnostics do not prove correct shaping. Tulu conjoiner, virama and looped virama are tested separately.

`npm run build` fetches only commit-pinned Mallige assets and verifies their SHA-256 hashes (the original OFL notice is included). `npm run test:tulu` verifies the catalogue, coverage and rendered templates after asset preparation. `npm start` without prepared assets shows metadata and upstream links, rather than misleading previews. The existing Python HarfBuzz/FreeType renderer is required for the dual-engine check.

## Installation

### Prerequisites

- Node.js (v18 or higher)
- npm (comes with Node.js)

### Setup

1. **Clone the repository**

   ```bash
   git clone <repository-url>
   cd fonts
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Start the server**

   ```bash
   node index.js
   ```

4. **Access the application**
   - Open your browser and go to: `http://localhost:4040`

### Server Configuration

- Default port: `4040`
- To change the port, set the `PORT` environment variable:
  ```bash
  PORT=3000 node index.js
  ```
- Admin credentials (set both before starting the server):
  ```bash
  export ADMIN_USERNAME=admin
  export ADMIN_PASSWORD="your-secure-password"
  node index.js
  ```

## Admin Panel

The application includes an admin panel for managing font metadata.

### Access Admin Panel

Go to `/login` and sign in with the admin credentials configured on the server (set via `ADMIN_USERNAME` and `ADMIN_PASSWORD` environment variables).

### Admin Features

- View and edit font metadata (author, license, source, foundry, description)
- Export font data for GitHub Pages deployment
- Manage font suggestions

## Adding New Fonts

1. Place the font file(s) in `static/Fonts/<Font-Name>/`
2. Run the indexer:
   ```bash
   node fontAdded.js
   ```
3. Update `fontMetadata.json` with author, license, source, and foundry info

## Deployment to GitHub Pages

1. Log in to the admin panel at `/admin`
2. Click "Export" to download the font data with metadata
3. Copy the exported JSON to your GitHub Pages repository

## Contributing

Feel free to contribute by:

- Adding new Kannada fonts
- Improving font metadata
- Fixing bugs
- Enhancing the UI/UX

## Project Structure

```
fonts/
├── index.js              # Main Express server
├── fonts.json            # Font index (auto-generated)
├── fontMetadata.json     # Font metadata (admin-managed)
├── fontAdded.js          # Font indexer script
├── configuration.js      # Configuration settings
├── unicodeBlocksData.js  # Unicode block definitions (Unicode 17.0)
├── LICENSE               # MIT License
├── engine-inspector/     # Dual-engine font rendering comparison tool
│   ├── bin/              # Python HarfBuzz+FreeType render CLI
│   └── public/           # Theme assets
├── Main/                 # Core application logic
│   └── fontSelectedPage/ # Font listing and filtering
├── static/               # Static assets
│   ├── css/              # Stylesheets
│   ├── Fonts/            # Font files (70+ families)
│   ├── img/              # Images
│   └── js/               # JavaScript files
└── views/                # EJS templates
    ├── admin.ejs         # Admin panel
    ├── fontSelectedPage/ # Font detail views
    ├── home/             # Home page with filters
    ├── unicodeBlocks/    # Unicode Character Blocks table
    └── visualizations/   # Font visualization tools
```
