// SEO build: fonts.json + fontMetadata.json -> dist/ (HTML, specimens, sitemap, robots, home fragments).
// index.js mounts dist/ next to the existing Express app; the app's own pages and tools are untouched.
// The Express app (index.js) stays the interactive app; this output is the crawlable layer.
const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')
const opentype = require('opentype.js')
const { Resvg } = require('@resvg/resvg-js')

const ROOT = path.join(__dirname, '..')
const DIST = path.join(ROOT, 'dist')
const FONTS = path.join(ROOT, 'static', 'Fonts')
const SITE = 'https://fonts.sanchaya.net'
const read = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'))
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const write = (rel, content) => { const p = path.join(DIST, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content) }
const slugify = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

let LASTMOD = new Date().toISOString().slice(0, 10)
try { LASTMOD = execSync('git log -1 --format=%cs', { cwd: ROOT }).toString().trim() || LASTMOD } catch {}

// ---------- data ----------
const fontsJson = read('fonts.json')
const meta = read('fontMetadata.json')

function findFontFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) { if (!/^(sources|tests|woff2?|web)$/i.test(e.name)) findFontFiles(p, out) }
    else if (/\.(ttf|otf)$/i.test(e.name)) out.push(p)
  }
  return out
}
function pickPrimary(files) {
  const score = f => { const n = path.basename(f).toLowerCase()
    return (/variable/.test(n) ? 4 : 0) + (/regular/.test(n) ? 3 : 0) - (/svg|color|bold|italic|black|dot|led/.test(n) ? 3 : 0) + (/\.ttf$/.test(n) ? 1 : 0) }
  return [...files].sort((a, b) => score(b) - score(a))[0]
}
const OPEN = /ofl|open font|\bgpl|gnu|apache|\bmit\b|ubuntu font/i // redistribution-safe licenses
const LICENSE_URL = [[/ofl|open font/i, 'https://openfontlicense.org/'], [/apache/i, 'https://www.apache.org/licenses/LICENSE-2.0'], [/\bgpl|gnu/i, 'https://www.gnu.org/licenses/gpl-3.0.html'], [/\bmit\b/i, 'https://opensource.org/license/mit']]
const BLOCKS = [['Kannada', 0xC80, 0xCFF], ['Basic Latin', 0x20, 0x7E], ['Latin-1 Supplement', 0xA0, 0xFF], ['General Punctuation', 0x2000, 0x206F], ['Devanagari', 0x900, 0x97F]]
const WEIGHTS = ['Thin', 'ExtraLight', 'Light', 'Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold', 'Black']

const families = Object.entries(fontsJson).map(([key, f]) => {
  const m = meta[key] || {}
  const dir = [key.replace(/-/g, '_'), key, key.replace(/-/g, ' ')].map(d => path.join(FONTS, d)).find(fs.existsSync)
  const file = dir && (files => files.length ? pickPrimary(files) : null)(findFontFiles(dir))
  const styles = [...new Set((f.fonts || []).map(x => x.font))]
  const weights = WEIGHTS.filter(w => styles.some(s => s.replace(/\s/g, '').toLowerCase().includes(w.toLowerCase())))
  let unicode = null, axes = [], glyphCount = 0, features = [], blocks = []
  if (file) try {
    const ot = opentype.loadSync(file)
    unicode = ot.charToGlyphIndex('ಕ') > 0
    axes = (ot.tables.fvar?.axes || []).map(a => ({ tag: a.tag, min: a.minValue, max: a.maxValue }))
    var psName = ot.names.fontFamily?.en
    glyphCount = ot.glyphs.length
    features = [...new Set(['gsub', 'gpos'].flatMap(t => (ot.tables[t]?.features || []).map(x => x.tag)))].sort()
    const cps = new Set(); for (let i = 0; i < ot.glyphs.length; i++) for (const u of ot.glyphs.get(i).unicodes || []) cps.add(u)
    blocks = BLOCKS.map(([n, a, b]) => [n, [...cps].filter(c => c >= a && c <= b).length, b - a + 1]).filter(x => x[1] > 0)
  } catch (e) { console.warn('! cannot parse', path.basename(file), e.message) }
  const desc = (m.description || '').toLowerCase(), name = f.family.toLowerCase()
  const cols = m.collections || []
  const isVar = axes.length > 0
  const cats = []
  if (isVar) cats.push('variable-fonts')
  if (/sans/.test(desc + name)) cats.push('sans-serif')
  else if (/serif/.test(desc + name)) cats.push('serif')
  if (/handwrit|calligraph|cursive|brush|script/.test(desc + name)) cats.push('handwriting-calligraphy')
  if (cols.includes('print-era') || cols.includes('kingdom') || /revival|historic|inscription|mission press|archiv|narayan rao/.test(desc)) cats.push('historical-revival')
  return {
    key, slug: slugify(key), name: f.family, m, dir, file, unicode, axes, isVar, cats, cols, weights, styles: styles.length,
    glyphCount, features, blocks,
    open: OPEN.test(m.license || ''),
    // class: sanchaya (own releases) | open | system (institutional) | external (proprietary or freeware, link out)
    kind: /^sanchaya$/i.test(m.foundry || '') ? 'sanchaya' : /microsoft|government|apple/i.test(m.foundry || '') ? 'system' : OPEN.test(m.license || '') ? 'open' : 'external',
    free: /free/i.test(m.license || '') || OPEN.test(m.license || ''),
    cssFamily: psName || f.family,
    fileUrl: file && OPEN.test(m.license || '') ? '/Fonts/' + path.relative(FONTS, file).split(path.sep).map(encodeURIComponent).join('/') : null, // served by the app's static/Fonts mount
    appLink: f.fonts?.[0]?.link ? `/font/${encodeURIComponent(key)}/${encodeURIComponent(f.fonts[0].link)}` : `/family/${encodeURIComponent(key)}`,
  }
})

// ---------- layout ----------
const FOOTER = `<footer><p>
<a href="https://sanchaya.org">Sanchaya</a> · <a href="https://sanchifoundation.org">Sanchi Foundation</a> ·
<a href="https://converter.sanchaya.net">Nudi → Unicode Converter</a> · <a href="https://ocr.sanchaya.net">Kannada OCR</a> · <a href="https://kittel.sanchaya.net">Kittel</a> · <a href="https://vachana.sanchaya.net">Vachana</a> ·
<a href="/tools/typetest">Type Test</a></p>
<p>ಫಾಂಟ್ಸ್ ಸಂಚಯ — each font keeps its own license; check it before use.</p></footer>`

const crumbsLd = items => ({ '@type': 'BreadcrumbList', itemListElement: items.map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: SITE + u })) })
const crumbsHtml = items => `<nav class="crumbs" aria-label="Breadcrumb">${items.map(([n, u], i) => i === items.length - 1 ? `<span>${esc(n)}</span>` : `<a href="${u}">${esc(n)}</a>`).join(' › ')}</nav>`

function seoHead({ url, title, description, image, ld = [], crumbs }) {
  const img = SITE + (image || '/assets/social/default.png') + '?v=2'
  const graph = { '@context': 'https://schema.org', '@graph': [...ld, ...(crumbs && crumbs.length > 1 ? [crumbsLd(crumbs)] : [])] }
  return `<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Fonts Sanchaya">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE}${url}"><meta property="og:locale" content="kn_IN"><meta property="og:image" content="${img}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(title)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${img}"><meta name="twitter:image:alt" content="${esc(title)}">
<script type="application/ld+json">${JSON.stringify(graph)}</script>`
}

// home is rendered by the existing Express page; index.js injects these two fragments into it
const homeFragments = opts => {
  write('_home/head.html', seoHead(opts))
  write('_home/az.html', opts.az)
  write('_home/hero.html', `<div class="container home-hero"><h1>Kannada Fonts — ಕನ್ನಡ ಫಾಂಟ್‌ಗಳು</h1><p>Type your own text below to see it in every font. ${STATS.families} families · ${STATS.styles.toLocaleString('en')} styles · ${STATS.open} free &amp; open-source.</p></div>`)
  write('_home/body.html', opts.body + (opts.script || '')) // styled by static/css/home.css (app theme variables)
}

// Pages are fragments rendered inside the app layout by index.js (views/seo-page.ejs, or the family view for /family/<Key>)
function page({ url, title, description, image, ld = [], crumbs, body, head = '', script = '', dir, nocrumbs }) {
  const d = dir || ('_pages' + url)
  write(d + 'head.html', seoHead({ url, title, description, image, ld, crumbs }) + head)
  write(d + 'body.html', `<section class="seo seo-wrap">${nocrumbs ? '' : crumbsHtml(crumbs || [['Home', '/']])}${body}${FOOTER}</section>${script}`)
}
const famUrl = f => '/family/' + encodeURIComponent(f.key) // one URL per font: the app's own family page

const BADGE = { sanchaya: 'Open Source / Direct Download', open: 'Open Source / Direct Download', system: 'System / Institutional', external: 'Commercial / Foundry Link' }
const badge = f => f.kind === 'external' && /free/i.test(f.m.license || '') ? 'Free / Foundry Link' : BADGE[f.kind]
const card = f => `<li><a href="${famUrl(f)}"><img src="/assets/specimens/${f.slug}.png" alt="${esc(f.name)} Kannada Unicode font specimen preview" loading="lazy" width="600" height="315"><strong>${esc(f.name)}</strong></a><span class="badge b-${f.kind}">${badge(f)}</span><span>${esc(f.m.foundry || '')} · ${esc(f.m.license || '')}</span></li>`
const grid = list => `<ul class="grid">${list.map(card).join('')}</ul>`

// ---------- specimens ----------
// resvg's own shaping breaks Kannada conjuncts, so shape with HarfBuzz and draw the glyphs as paths.
const hb = require('harfbuzzjs/hbjs.js')(new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(require.resolve('harfbuzzjs/hb.wasm')))))
const hbFonts = new Map()
const LATIN = { font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' } }
function knText(file, text, x, y, size, fill, maxWidth = 1070) {
  if (!hbFonts.has(file)) {
    const face = hb.createFace(hb.createBlob(new Uint8Array(fs.readFileSync(file))), 0)
    hbFonts.set(file, { font: hb.createFont(face), upem: face.upem })
  }
  const { font, upem } = hbFonts.get(file)
  const buf = hb.createBuffer()
  buf.addText(text)
  buf.guessSegmentProperties()
  hb.shape(font, buf)
  const glyphs = buf.json()
  buf.destroy()
  const scale = Math.min(size / upem, maxWidth / (glyphs.reduce((n, g) => n + g.ax, 0) || 1))
  let pen = 0
  const paths = glyphs.map(g => {
    const d = g.g ? `<path transform="translate(${pen + g.dx} ${g.dy})" d="${font.glyphToPath(g.g)}"/>` : '' // .notdef: no tofu boxes
    pen += g.ax
    return d
  }).join('')
  return `<g fill="${fill}" transform="translate(${x} ${y}) scale(${scale} ${-scale})">${paths}</g>`
}
function specimen(f) {
  const kn = f.unicode
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#fff"/>
<rect x="0" y="0" width="1200" height="14" fill="#4361ee"/>
${kn ? knText(f.file, 'ಕನ್ನಡ ಫಾಂಟ್', 70, 270, 130, '#111') + knText(f.file, 'ಅ ಆ ಇ ಈ ಉ ಊ ಕ ಖ ಗ ಘ', 70, 400, 78, '#333') : ''}
<text x="70" y="${kn ? 500 : 300}" font-family="sans-serif" font-size="64" font-weight="700" fill="#4361ee">${esc(f.name)}</text>
<text x="70" y="${kn ? 560 : 360}" font-family="sans-serif" font-size="30" fill="#555">Kannada font · fonts.sanchaya.net</text></svg>`
  const png = new Resvg(svg, LATIN).render().asPng()
  write(`assets/specimens/${f.slug}.png`, png)
}

function glyphSheet(f) {
  const rows = f.unicode ? [VOWELS, CONS.split(' ').slice(0, 17).join(' '), CONS.split(' ').slice(17).join(' '), 'ಕನ್ನಡ ನಾಡು ನುಡಿ ೧೨೩೪೫೬೭೮೯೦'] : []
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${120 + rows.length * 110}"><rect width="100%" height="100%" fill="#fff"/>` +
    rows.map((r, i) => knText(f.file, r, 40, 90 + i * 110, 64, '#111', 1120)).join('') +
    `<text x="40" y="${100 + rows.length * 110}" font-family="sans-serif" font-size="26" fill="#777">${esc(f.name)} · glyph sheet rendered at build time</text></svg>`
  write(`assets/specimens/${f.slug}-glyphs.png`, new Resvg(svg, LATIN).render().asPng())
}

// ---------- build ----------
fs.rmSync(DIST, { recursive: true, force: true })
// default 1200x630 share card for the homepage and app pages
{
  const kn = findFontFiles(path.join(FONTS, 'NotoSansKannada-Unhinted')).filter(f => /NotoSansKannada-(Bold|Regular)\.ttf$/.test(f))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#1a1a2e"/><rect x="0" y="0" width="14" height="630" fill="#4361ee"/>
${knText(kn.find(f => f.endsWith('Bold.ttf')), 'ಕನ್ನಡ ಫಾಂಟ್‌ಗಳು', 80, 270, 120, '#fff')}
<text x="80" y="390" font-family="sans-serif" font-weight="700" font-size="48" fill="#fff">The Complete Kannada Font Index</text>
<text x="80" y="460" font-family="sans-serif" font-size="38" fill="#c8d0ff">Directory &amp; Type Foundry</text>
<text x="80" y="560" font-family="sans-serif" font-size="32" fill="#9db0ff">fonts.sanchaya.net · Sanchaya</text></svg>`
  write('assets/social/default.png', new Resvg(svg, LATIN).render().asPng())
}

const VOWELS = 'ಅ ಆ ಇ ಈ ಉ ಊ ಋ ಎ ಏ ಐ ಒ ಓ ಔ ಅಂ ಅಃ', CONS = 'ಕ ಖ ಗ ಘ ಙ ಚ ಛ ಜ ಝ ಞ ಟ ಠ ಡ ಢ ಣ ತ ಥ ದ ಧ ನ ಪ ಫ ಬ ಭ ಮ ಯ ರ ಲ ವ ಶ ಷ ಸ ಹ ಳ'
const usable = families.filter(f => f.file)
// Same numbers the /stats page shows: all families in fonts.json, every style file, open count, foundries, designers.
const STATS = { families: families.length, styles: Object.values(fontsJson).reduce((n, x) => n + x.fonts.length, 0), open: families.filter(f => f.open).length,
  foundries: new Set(families.map(f => (f.m.foundry || '').trim()).filter(Boolean)).size, designers: new Set(families.map(f => (f.m.author || '').trim()).filter(Boolean)).size }
const skipped = families.filter(f => !f.file).map(f => f.key)
const bySlug = new Map()
for (const f of usable) { if (bySlug.has(f.slug)) throw new Error('duplicate slug ' + f.slug); bySlug.set(f.slug, f) }

for (const f of usable) {
  specimen(f)
  if (!f.open) glyphSheet(f) // non-open fonts: images only on the SEO pages
}

const catInfo = {
  'variable-fonts': ['Kannada Variable Fonts', 'ಕನ್ನಡ ವೇರಿಯಬಲ್ ಫಾಂಟ್‌ಗಳು', 'Variable fonts pack many weights into one file; slide along the weight axis for exact control and smaller downloads on the web.'],
  'serif': ['Kannada Serif Fonts', 'ಕನ್ನಡ ಸೆರಿಫ್ ಫಾಂಟ್‌ಗಳು', 'Serif Kannada typefaces suit long-form reading, books and editorial design.'],
  'sans-serif': ['Kannada Sans-Serif Fonts', 'ಕನ್ನಡ ಸ್ಯಾನ್ಸ್-ಸೆರಿಫ್ ಫಾಂಟ್‌ಗಳು', 'Clean sans-serif Kannada fonts for interfaces, signage and body text on screens.'],
  'handwriting-calligraphy': ['Kannada Handwriting & Calligraphy Fonts', 'ಕನ್ನಡ ಕೈಬರಹ ಮತ್ತು ಕ್ಯಾಲಿಗ್ರಫಿ ಫಾಂಟ್‌ಗಳು', 'Fonts modelled on pen, brush and handwriting for invitations, posters and expressive headlines.'],
  'historical-revival': ['Historical & Revival Kannada Typefaces', 'ಐತಿಹಾಸಿಕ ಮತ್ತು ಪುನರುಜ್ಜೀವನ ಕನ್ನಡ ಅಕ್ಷರಶೈಲಿಗಳು', "Digital revivals of Kannada print history and inscriptions, including Sanchaya's archival revivals Karnata F Kittel (Basel Mission Press, Mangalore) and Karnata GTN."],
}
const pagesOut = [['/', 1], ['/guides/nudi-vs-unicode-kannada-fonts/', 0.7]]

for (const [cat, [en, kn, blurb]] of Object.entries(catInfo)) {
  const list = usable.filter(f => f.cats.includes(cat))
  if (!list.length) { console.warn('! empty category', cat); continue }
  const url = `/category/${cat}/`
  pagesOut.push([url, 0.8])
  page({ url, title: `${en} | Sanchaya`,
    description: `${en} (${kn}): ${list.length} Kannada font families with live previews, licenses and credits. ${blurb}`.slice(0, 300),
    crumbs: [['Home', '/'], [en, url]], image: `/assets/specimens/${list[0].slug}.png`,
    ld: [{ '@type': 'CollectionPage', name: en, url: SITE + url, inLanguage: ['kn', 'en'], mainEntity: { '@type': 'ItemList', itemListElement: list.map((f, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + famUrl(f) })) } }],
    body: `<h1>${en} <small lang="kn">${kn}</small></h1><p>${blurb}</p><p>${list.length} families:</p>${grid(list)}` })
}

// Nudi download guide: points to the publisher; no file of ours is offered here
const NUDI_URL = '/guides/nudi-kannada-font-download/'
pagesOut.push([NUDI_URL, 0.7])
page({ url: NUDI_URL, crumbs: [['Home', '/'], ['Nudi Kannada font download', NUDI_URL]],
  title: 'Nudi Kannada Font Download — Official Source | Sanchaya',
  description: 'Where to download Nudi Kannada fonts (ನುಡಿ ಫಾಂಟ್): the official publisher, what Nudi is, how to convert Nudi text to Unicode, and free Unicode Kannada fonts.',
  ld: [{ '@type': 'Article', headline: 'Nudi Kannada font download', inLanguage: ['en', 'kn'], author: { '@type': 'Organization', name: 'Sanchaya' }, dateModified: LASTMOD, mainEntityOfPage: SITE + NUDI_URL }],
  body: `<h1>Nudi Kannada font download <small lang="kn">ನುಡಿ ಕನ್ನಡ ಫಾಂಟ್ ಡೌನ್‌ಲೋಡ್</small></h1>
<p>Nudi is Kannada typing software and fonts published by Kannada Ganaka Parishat (ಕನ್ನಡ ಗಣಕ ಪರಿಷತ್ತು) with support from the Government of Karnataka. Download it from the publisher:</p>
<p><a class="btn" href="https://kagapa.in/" rel="noopener">Kannada Ganaka Parishat — kagapa.in</a></p>
<h2>Before you install</h2>
<p>Classic Nudi fonts are not Unicode: they show Kannada only where that font is installed, and copied text turns into Latin characters. For web pages, phones and documents you share, use a Unicode font.</p>
<ul><li><a href="https://converter.sanchaya.net">Convert Nudi or Baraha text to Unicode</a></li>
<li><a href="/directory/open-source/">Free and open-source Kannada fonts</a></li>
<li><a href="/guides/nudi-vs-unicode-kannada-fonts/">Nudi vs Unicode explained</a></li></ul>` })

// guide
page({ url: '/guides/nudi-vs-unicode-kannada-fonts/', crumbs: [['Home', '/'], ['Guides', '/guides/nudi-vs-unicode-kannada-fonts/'], ['Nudi vs Unicode', '/guides/nudi-vs-unicode-kannada-fonts/']],
  title: 'Nudi vs Unicode Kannada Fonts Explained | Sanchaya',
  description: 'Nudi/Baraha ASCII legacy Kannada fonts vs Unicode Kannada fonts (ನುಡಿ vs ಯೂನಿಕೋಡ್): searchability, portability, and which to choose. With links to Unicode Kannada fonts.',
  ld: [{ '@type': 'Article', headline: 'Nudi vs Unicode Kannada fonts', inLanguage: ['en', 'kn'], author: { '@type': 'Organization', name: 'Sanchaya' }, dateModified: LASTMOD, mainEntityOfPage: SITE + '/guides/nudi-vs-unicode-kannada-fonts/' }],
  body: `<h1>Nudi vs Unicode Kannada fonts <small lang="kn">ನುಡಿ ಮತ್ತು ಯೂನಿಕೋಡ್ ಫಾಂಟ್‌ಗಳು</small></h1>
<p>Legacy tools such as Nudi, Baraha and Shree-Lipi store Kannada by mapping Kannada letter shapes onto <em>ASCII</em> Latin code points. The text only looks Kannada while that exact font is applied; underneath it is gibberish such as “PÀ£ÀßqÀ”.</p>
<p><strong>Unicode</strong> stores each Kannada letter at its standard code point (U+0C80–U+0CFF), so text is the same everywhere, and shaping engines build conjuncts automatically.</p>
<table><tr><th></th><th>Legacy ASCII (Nudi, Baraha…)</th><th>Unicode</th></tr>
<tr><td>Search / copy-paste</td><td>Breaks outside the original font</td><td>Works everywhere</td></tr>
<tr><td>Web, mobile, email</td><td>Needs the font installed</td><td>Native support</td></tr>
<tr><td>Sorting, spell-check, AI/NLP</td><td>Not possible</td><td>Supported</td></tr>
<tr><td>Typing</td><td>Software-specific keyboards</td><td>Standard Kannada keyboards (Nudi/Baraha input can still emit Unicode)</td></tr></table>
<h2>Recommendation</h2><p>Use Unicode for anything published or stored. Convert old ASCII documents with the <a href="https://converter.sanchaya.net">Sanchaya Nudi/ASCII to Unicode converter</a> (scanned print goes through <a href="https://ocr.sanchaya.net">Kannada OCR</a> instead), then set them in a Unicode font. Good starting points:</p>
${grid(usable.filter(f => f.unicode && f.open).slice(0, 6))}
<p><a href="/">Browse all Kannada fonts →</a></p>` })

// families
const related = f => usable.filter(o => o !== f).map(o => ({ o, s: (o.m.foundry === f.m.foundry && f.m.foundry ? 2 : 0) + o.cats.filter(c => f.cats.includes(c)).length * 2 + o.cols.filter(c => f.cols.includes(c)).length * 2 + (o.m.author === f.m.author ? 1 : 0) }))
  .map(x => ({ ...x, s: x.s + (x.o.kind === f.kind ? 0.5 : 0) })).sort((a, b) => b.s - a.s || a.o.name.localeCompare(b.o.name)).slice(0, 6).map(x => x.o) // always 6 links, best matches first
const licUrl = lic => (LICENSE_URL.find(([r]) => r.test(lic)) || [])[1]
const isHttp = u => /^https?:\/\//.test(u || '')

for (const f of usable) {
  const url = famUrl(f), m = f.m
  const lic = m.license || 'Unknown'
  const direct = f.open // direct download only when the recorded license permits redistribution
  const axesTxt = f.axes.map(a => `${a.tag} ${a.min}–${a.max}`).join(', ')
  const facts = [f.weights.length ? `weights: ${f.weights.join(', ')}` : '', axesTxt ? `variable axes: ${axesTxt}` : '', `${f.styles} style${f.styles === 1 ? '' : 's'}`].filter(Boolean).join('; ')
  const uni = f.unicode === true ? 'Unicode' : f.unicode === false ? 'legacy-encoded (non-Unicode)' : ''
  const title = direct
    ? `${f.name} Kannada Font — Free Download | Sanchaya`
    : `${f.name} Kannada Font — Specimen & Info | Sanchaya`
  const description = `${f.name} (${f.name} ಕನ್ನಡ ಫಾಂಟ್) ${uni} Kannada font by ${m.author || m.foundry || 'unknown designer'}${m.foundry ? ' / ' + m.foundry : ''}. License: ${lic}. ${facts}.`.replace(/\s+/g, ' ')
  // Google-Fonts-style prose, built only from recorded/measured data
  const prose = `${f.name} is a ${uni ? uni + ' ' : ''}Kannada typeface${m.author ? ` designed by ${m.author}` : ''}${m.foundry ? ` and published by ${m.foundry}` : ''}. It is distributed under the ${lic} license${direct ? ', which permits free use and redistribution' : ''}. `
    + `The family has ${f.styles} style${f.styles === 1 ? '' : 's'}${f.weights.length ? ` (${f.weights.join(', ')})` : ''}${f.axes.length ? ` and variable axes ${axesTxt}` : ''}. `
    + (f.glyphCount ? `The primary font file contains ${f.glyphCount} glyphs` + (f.blocks.length ? ', covering ' + f.blocks.map(([n, c, t]) => `${n} (${c}/${t} code points)`).join(', ') : '') + '. ' : '')
    + (f.features.length ? `OpenType layout features include ${f.features.join(', ')}.` : '')
  const lds = {
    '@type': 'SoftwareApplication', name: f.name, applicationCategory: 'DesignApplication', operatingSystem: 'Any', url: SITE + url,
    description: m.description || description, inLanguage: ['kn', 'en'], image: `${SITE}/assets/specimens/${f.slug}.png`,
    author: { '@type': 'Person', name: m.author || m.foundry || 'Unknown' },
    ...(m.foundry ? { creator: { '@type': 'Organization', name: m.foundry }, publisher: { '@type': 'Organization', name: m.foundry } } : {}),
    license: licUrl(lic) || lic,
    ...(direct ? { isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' } }
      : isHttp(m.source) ? { offers: { '@type': 'Offer', url: m.source } } : {}), // external: no price asserted
  }
  const rel = related(f), v = f.axes.find(a => a.tag === 'wght')
  const css = `@font-face{font-family:"PF";src:url("${f.fileUrl}");font-display:swap${v ? `;font-weight:${v.min} ${v.max}` : ''}}`
  const src = isHttp(m.source) ? m.source : null
  const cta = direct
    ? `<a class="btn" href="${f.fileUrl}" download>Download ${esc(path.basename(f.file))}</a>${src ? ` <a href="${esc(src)}" rel="noopener">Repository / source</a>` : ''}`
    : src ? `<a class="btn" href="${esc(src)}" rel="noopener" target="_blank">Get Font from Official Foundry / Source</a>`
      : `<p>No official source link is recorded for this font yet.</p>`
  page({ url, dir: `_family/${f.slug}/`, nocrumbs: true, title, description: description.slice(0, 320), image: `/assets/specimens/${f.slug}.png`, ld: [lds],
    crumbs: [['Home', '/'], [f.kind === 'sanchaya' ? 'Foundry' : 'Directory', f.kind === 'sanchaya' ? '/foundry/' : direct ? '/directory/open-source/' : '/directory/commercial/'], [f.name, url]], head: direct ? `<style>${css}</style>` : '',
    body: `<h2 class="seo-h">Technical details / ತಾಂತ್ರಿಕ ವಿವರ</h2>
<p>${esc(prose)}</p>
<h2>${direct ? 'Download' : 'Where to download'} / ${direct ? 'ಡೌನ್‌ಲೋಡ್' : 'ಎಲ್ಲಿ ಡೌನ್‌ಲೋಡ್ ಮಾಡಬೇಕು'}</h2>
${direct ? '' : `<p>${esc(f.name)} is ${/free/i.test(lic) ? 'free to use under its own terms' : 'a proprietary or third-party font'}, so it is not hosted here. Download it from the official source:</p>`}
<p><span class="badge b-${f.kind}">${badge(f)}</span> ${cta}</p>
<p><a href="${f.appLink}">Open glyph inspector, OpenType features and rendering QA →</a></p>
${direct ? `<h2>Export specimen / ಮಾದರಿ ರಫ್ತು</h2>
<div class="preview"><div class="controls"><label>Size <input id="sz" type="range" min="12" max="120" value="40"></label>
${v ? `<label>Weight <input id="wt" type="range" min="${v.min}" max="${v.max}" value="${Math.min(Math.max(400, v.min), v.max)}"></label>` : ''}
<label>Colour <input id="co" type="color" value="#000000"></label><button id="ex" type="button">Export transparent PNG</button></div>
<textarea id="pv" style="font-family:'PF';font-size:40px">ಕನ್ನಡ ನಾಡು ನುಡಿ — The quick brown fox</textarea></div>
` : `<h2>Specimen / ಮಾದರಿ</h2>
${f.unicode ? `<img src="/assets/specimens/${f.slug}-glyphs.png" alt="${esc(f.name)} Kannada glyph sheet: vowels and consonants" loading="lazy" style="max-width:100%;height:auto">` : ''}
<p>This font is not redistributed here, so it is shown as images only. Get it from its official source above.</p>`}
<h2 class="seo-h">Related Kannada Fonts by Style &amp; Foundry</h2>${grid(rel)}
<p>More: ${f.cats.map(c => `<a href="/category/${c}/">${catInfo[c][0]}</a>`).join(' · ')}</p>`,
    script: !direct ? '' : `<script>(function(){var p=document.getElementById('pv'),s=document.getElementById('sz'),w=document.getElementById('wt'),c=document.getElementById('co');
function u(){p.style.fontSize=s.value+'px';p.style.color=c.value;if(w)p.style.fontVariationSettings="'wght' "+w.value}
s.oninput=u;c.oninput=u;if(w)w.oninput=u;
// client-side only: the text is rendered to a canvas in the browser; nothing is uploaded and no font file is offered
document.getElementById('ex').onclick=function(){document.fonts.load(s.value+'px PF').then(function(){
var k=3,z=+s.value,L=p.value.split('\\n'),m=document.createElement('canvas').getContext('2d');m.font=z+'px PF';
var W=Math.ceil(Math.max.apply(null,L.map(function(l){return m.measureText(l).width}))+z),H=Math.ceil(L.length*z*1.5+z*.5);
var cv=document.createElement('canvas');cv.width=W*k;cv.height=H*k;var x=cv.getContext('2d');x.scale(k,k);
x.font=(w?w.value+' ':'')+z+'px PF';x.fillStyle=c.value;x.textBaseline='top';L.forEach(function(l,i){x.fillText(l,z/2,z/4+i*z*1.5)});
var a=document.createElement('a');a.download='${f.slug}-specimen.png';a.href=cv.toDataURL('image/png');a.click()})}})()</script>` })
  pagesOut.push([url, 0.9])
}

// directory + foundry landing pages
const byKind = (...k) => usable.filter(f => k.includes(f.kind))
const sanchaya = byKind('sanchaya')
page({ url: '/foundry/', crumbs: [['Home', '/'], ['Sanchaya Type Foundry', '/foundry/']],
  title: 'Sanchaya Type Foundry — Original & Revival Kannada Fonts',
  description: `ಸಂಚಯ ಟೈಪ್ ಫೌಂಡ್ರಿ — Sanchaya Type Foundry publishes original and historical revival Kannada typefaces (Karnata F Kittel, Karnata GTN and more) as open-source downloads. ${sanchaya.length} families.`,
  ld: [{ '@type': 'Organization', name: 'Sanchaya Type Foundry', url: SITE + '/foundry/', parentOrganization: { '@type': 'Organization', name: 'Sanchaya', url: 'https://sanchaya.org' } }],
  body: `<h1>Sanchaya Type Foundry <small lang="kn">ಸಂಚಯ ಟೈಪ್ ಫೌಂಡ್ರಿ</small></h1>
<p>Beyond indexing Kannada fonts, Sanchaya publishes its own typefaces: original designs and revivals of historical Kannada printing and handwriting. Each release below is open source with direct downloads.</p>
<h2>Revival methodology</h2><p>Revivals start from archival printed pages and manuscripts: specimens are scanned, letterforms are traced and normalised, then rebuilt as Unicode fonts with the conjuncts and OpenType shaping modern Kannada text needs. Releases are also used for OCR training and research on Kannada print history; see <a href="https://kittel.sanchaya.net">kittel.sanchaya.net</a>.</p>
<h2>Releases</h2>${grid(sanchaya)}<p><a href="/category/historical-revival/">All historical &amp; revival fonts →</a></p>` })
pagesOut.push(['/foundry/', 0.9])

const dirPage = (url, title, h1, intro, list, faq = []) => {
  page({ url, title, description: `${h1}: ${list.length} Kannada font families with specimens, license details and official links. ${intro}`.slice(0, 300), crumbs: [['Home', '/'], [h1, url]],
    ld: [{ '@type': 'CollectionPage', name: h1, url: SITE + url, inLanguage: ['kn', 'en'] }, ...(faq.length ? [{ '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, '') } })) }] : [])],
    body: `<h1>${h1}</h1><p>${intro}</p><input class="q" type="search" placeholder="Filter / ಹುಡುಕಿ" style="padding:8px;width:100%;max-width:360px">${grid(list)}${faq.length ? '<h2>FAQ</h2>' + faq.map(([q, a]) => `<details open><summary>${esc(q)}</summary><p>${a}</p></details>`).join('') : ''}`,
    script: FILTER })
  pagesOut.push([url, 0.8])
}
const FILTER = `<script>document.querySelector('.q').oninput=function(e){var q=e.target.value.toLowerCase();document.querySelectorAll('.seo .grid li').forEach(function(l){l.style.display=l.textContent.toLowerCase().indexOf(q)<0?'none':''})}</script>`
dirPage('/directory/open-source/', 'Free Open-Source Kannada Fonts — Direct Downloads | Sanchaya',
  'Free & Open-Source Kannada Fonts ಉಚಿತ ಮುಕ್ತ ಮೂಲ ಕನ್ನಡ ಫಾಂಟ್‌ಗಳು', 'Fonts under SIL OFL, GPL, Apache or similar licenses that permit free use and redistribution, with direct downloads on each page.', usable.filter(f => f.open), [
  ['Are these Kannada fonts free for commercial use?', 'Fonts under the SIL Open Font License, GPL or Apache licenses can be used commercially and redistributed, within each license\'s terms (for example, OFL fonts cannot be sold on their own). Each font page shows its exact license; read it before use.'],
  ['How do I download a free Kannada font?', 'Open a font from the list and press the Download button on its page. For the source and license text, use its repository link. Fonts that are not open source are in the <a href="/directory/commercial/">commercial directory</a> and link to their official source instead.'],
  ['Are these fonts Unicode?', 'Most are. Each page states the encoding. Legacy Nudi/Baraha fonts are not Unicode; see the <a href="/guides/nudi-vs-unicode-kannada-fonts/">Nudi vs Unicode guide</a>.'],
])
dirPage('/directory/commercial/', 'Commercial & Third-Party Kannada Fonts | Sanchaya',
  'Commercial & Foundry Kannada Fonts Directory', 'Proprietary, freeware and system Kannada typefaces. We index them with specimens and metadata but do not redistribute them: each page links to the official foundry or source for licensing and download.', usable.filter(f => !f.open))

// home
const withCat = c => usable.filter(f => f.cats.includes(c)).length
const CONV = '<a href="https://converter.sanchaya.net">converter.sanchaya.net</a>'
const faqs = [
  ['How do I use the Sanchaya Kannada Font Directory to test and compare fonts?', 'Open any font page, type your own Kannada text into the live preview, adjust size (and weight for variable fonts), and export the result as a transparent PNG. Compare fonts through the <a href="#families">font grid</a> and the category pages such as <a href="/category/serif/">serif</a> and <a href="/category/handwriting-calligraphy/">handwriting</a>.'],
  ['Which Kannada fonts on Sanchaya are free/open-source vs. commercial foundry releases?', 'Fonts under SIL OFL, GPL, Apache or similar licenses are in the <a href="/directory/open-source/">open-source directory</a> with direct downloads. Proprietary and third-party fonts are in the <a href="/directory/commercial/">commercial directory</a> and link to their official source; we never offer those as downloads. Always check each license.'],
  ['What is the difference between Kannada Unicode fonts and legacy Nudi or Baraha fonts?', `Unicode fonts store real Kannada letters, so text is searchable and works on the web, phones and design apps. Legacy Nudi/Baraha fonts map Kannada shapes onto Latin code points and only look right in that one font. Convert old text with ${CONV}, or read the <a href="/guides/nudi-vs-unicode-kannada-fonts/">full guide</a>.`],
  ['How does Sanchaya revive historical Kannada print typefaces?', 'Revivals start from archival printed pages: letterforms are traced from scans, then rebuilt as Unicode fonts with proper Kannada shaping, and are also used to train OCR. See <a href="/foundry/">Sanchaya Type Foundry</a> and the <a href="https://ocr.sanchaya.net">Kannada OCR pipeline</a>.'],
  ['How do I install Kannada Unicode fonts on Windows, macOS, Linux, and design tools like Figma or Photoshop?', 'Windows: right-click the .ttf/.otf and choose Install. macOS: double-click the file and press Install Font in Font Book. Linux: copy it to ~/.local/share/fonts and run fc-cache -f. Figma and Photoshop use installed system fonts, so restart the app after installing (Figma on the web needs the Figma font helper or desktop app).'],
]

// ---- homepage sections, built with the app's own classes/variables (static/css/home.css: .hi-*, .az-*) ----
const azGroups = () => {
  const g = {}
  for (const f of [...usable].sort((a, b) => a.name.localeCompare(b.name))) { const L = /[A-Za-z]/.test(f.name[0]) ? f.name[0].toUpperCase() : '#'; (g[L] ||= []).push(f) }
  return g
}
const homeAz = () => `<div class="container"><nav class="az-strip" aria-label="Browse Kannada fonts A to Z"><span class="az-label">A–Z</span>${Object.keys(azGroups()).sort().map(L => `<a href="#az-${L === '#' ? 'num' : L}">${L}</a>`).join('')}</nav></div>`
const TOOLS = [
  ['https://converter.sanchaya.net', 'converter.sanchaya.net', 'Nudi / ASCII → Unicode Converter', 'Turn legacy Nudi, Baraha and ASCII Kannada text into real Unicode, then test it in any font.', 'fa-exchange-alt'],
  ['https://ocr.sanchaya.net', 'ocr.sanchaya.net', 'Kannada OCR & Print Digitization', 'The pipeline behind Sanchaya\'s print revivals: from scanned pages to searchable text.', 'fa-file-image'],
  ['/tools/typetest', 'fonts.sanchaya.net/tools/typetest', 'Kannada TypeSetting & Specimen Lab', 'Set paragraphs and compare typefaces in a dedicated type-testing lab.', 'fa-font'],
  ['https://kittel.sanchaya.net', 'kittel.sanchaya.net', 'Kittel Kannada Dictionary', 'Classical Kannada lexicography corpus, home of the Karnata F Kittel revival.', 'fa-book'],
  ['https://vachana.sanchaya.net', 'vachana.sanchaya.net', 'Vachana Literature Corpus', 'Classical Kannada literature, searchable online.', 'fa-feather-alt'],
  ['https://sanchaya.org', 'sanchaya.org', 'Sanchaya', 'The community project behind this index.', null, '/img/sanchaya-logo.png'],
  ['https://sanchifoundation.org', 'sanchifoundation.org', 'Sanchi Foundation', 'The foundation supporting Sanchaya\'s open Kannada resources.', null, '/img/sanchi-foundation-logo.png'],
]
const homeInfoBody = () => `<div class="container home-info">
<section class="hi-intro">
  <img src="/img/sanchaya-logo.png" alt="Sanchaya" class="hi-logo">
  <div><h2>About this index</h2>
  <p lang="kn">ಸಂಚಯದ ಕನ್ನಡ ಫಾಂಟ್ ಸೂಚಿ: ${STATS.families} ಕನ್ನಡ ಫಾಂಟ್ ಕುಟುಂಬಗಳನ್ನು ನೋಡಿ, ಪರೀಕ್ಷಿಸಿ, ಪರವಾನಗಿ ಮತ್ತು ಮೂಲ ತಿಳಿಯಿರಿ.</p>
  <p>Two things in one place: a searchable <strong>index of Kannada fonts</strong> (open-source, commercial, institutional and historical, each with its license, specimen and official source) and the <a href="/foundry/"><strong>Sanchaya Type Foundry</strong></a>, which publishes original and archival revival typefaces as open source.</p>
  <div class="hi-chips">${Object.entries(catInfo).map(([c, [en]]) => `<a href="/category/${c}/">${en}</a>`).join('')}<a href="/directory/open-source/">Free &amp; open-source fonts</a><a href="/directory/commercial/">Commercial &amp; foundry fonts</a><a href="/guides/nudi-vs-unicode-kannada-fonts/">Nudi vs Unicode guide</a><a href="/guides/nudi-kannada-font-download/">Nudi font download</a></div></div>
</section>

<section class="hi-section" id="az-index">
  <div class="hi-head"><i class="fas fa-sort-alpha-down"></i><h2>Kannada Fonts A–Z</h2><span>${usable.length} families · tap a name for specimen, license and download or official source</span></div>
  <div class="az-groups">${Object.entries(azGroups()).sort(([a], [b]) => a.localeCompare(b)).map(([L, list]) => `<div class="az-group" id="az-${L === '#' ? 'num' : L}"><h3>${L}</h3><ul>${list.map(f => `<li><a href="${famUrl(f)}"><span class="az-name">${esc(f.name)}</span><span class="az-badge b-${f.kind}">${badge(f)}</span></a></li>`).join('')}</ul></div>`).join('')}</div>
</section>

<section class="hi-section">
  <div class="hi-head"><i class="fas fa-lightbulb"></i><h2>Learn &amp; explore</h2></div>
  <div class="hi-tabs" role="tablist">
    <button type="button" class="hi-tab active" role="tab" data-panel="faq">FAQ</button>
    <button type="button" class="hi-tab" role="tab" data-panel="unicode">Unicode vs Nudi</button>
    <button type="button" class="hi-tab" role="tab" data-panel="install">Install fonts</button>
    <button type="button" class="hi-tab" role="tab" data-panel="tools">Sanchaya tools</button>
  </div>
  <div class="hi-panel" id="hi-faq">${faqs.map(([q, a]) => `<details class="hi-faq"><summary>${esc(q)}</summary><p>${a}</p></details>`).join('')}</div>
  <div class="hi-panel" id="hi-unicode">
    <h3>Unicode vs. Legacy Nudi/ASCII Kannada fonts</h3>
    <p>Legacy Nudi and Baraha fonts store Kannada as ASCII look-alikes, so copied text turns into garbage like “PÀ£ÀßqÀ” outside that font. Unicode fonts store real Kannada letters.</p>
    <div class="hi-compare"><div class="hi-card hi-bad"><h4>Legacy Nudi / Baraha (ASCII)</h4><ul><li>Needs the font installed; garbled otherwise</li><li>Rarely works on mobile</li><li>Breaks on copy and export in Figma, Canva, Photoshop</li><li>No search or sorting</li></ul></div>
    <div class="hi-card hi-good"><h4>Unicode</h4><ul><li>Works natively on the web and email</li><li>Built into Android and iOS</li><li>Correct conjuncts and shaping in design apps</li><li>Searchable, sortable, future-proof</li></ul></div></div>
    <p><a class="hi-btn" href="https://converter.sanchaya.net">Convert Nudi/Baraha text to Unicode →</a> <a href="/guides/nudi-vs-unicode-kannada-fonts/">Read the full guide</a></p>
  </div>
  <div class="hi-panel" id="hi-install"><div class="hi-grid">
    <div class="hi-card"><h4><i class="fab fa-windows"></i> Windows</h4><p>Right-click the .ttf or .otf file and choose Install.</p></div>
    <div class="hi-card"><h4><i class="fab fa-apple"></i> macOS</h4><p>Double-click the file, then press Install Font in Font Book.</p></div>
    <div class="hi-card"><h4><i class="fab fa-linux"></i> Linux</h4><p>Copy it to ~/.local/share/fonts and run fc-cache -f.</p></div>
    <div class="hi-card"><h4><i class="fas fa-pen-nib"></i> Figma &amp; Photoshop</h4><p>They use installed system fonts: install first, then restart the app.</p></div>
  </div></div>
  <div class="hi-panel" id="hi-tools"><div class="hi-grid">${TOOLS.map(([u, host, name, d, icon, logo]) => `<a class="hi-card hi-tool" href="${u}" rel="noopener">${logo ? `<img src="${logo}" alt="${esc(host)} logo" class="hi-tool-logo">` : `<i class="${icon.includes('fa-brands') ? icon : 'fas ' + icon}"></i>`}<h4>${esc(name)}</h4><span class="hi-host">${host}</span><p>${esc(d)}</p></a>`).join('')}</div></div>
</section></div>`
// tabs: every panel is in the HTML for crawlers; script only hides the inactive ones
const HOME_TABS = `<script>(function(){var t=document.querySelectorAll('.hi-tab'),p=document.querySelectorAll('.hi-panel');function show(id){p.forEach(function(x){x.hidden=x.id!=='hi-'+id});t.forEach(function(b){b.classList.toggle('active',b.dataset.panel===id)})}t.forEach(function(b){b.onclick=function(){show(b.dataset.panel)}});show('faq');
document.querySelectorAll('.az-strip a').forEach(function(a){a.onclick=function(e){var el=document.querySelector(a.getAttribute('href'));if(el){e.preventDefault();el.scrollIntoView({behavior:'smooth',block:'start'})}}})})()</script>`

homeFragments({ url: '/', title: 'Kannada Fonts — Complete Index with Free Downloads | Sanchaya',
  description: `ಕನ್ನಡ ಫಾಂಟ್‌ಗಳು — the complete Kannada font index: ${STATS.families} font families and ${STATS.styles.toLocaleString('en')} font styles from ${STATS.foundries} foundries and ${STATS.designers} designers, with licenses and live previews. ${STATS.open} families are free and open-source with direct download; the rest link to their official sources. Home of Sanchaya Type Foundry.`,
  crumbs: [['Home', '/']], image: '/assets/social/default.png',
  ld: [{ '@type': 'WebSite', name: 'ಫಾಂಟ್ಸ್ ಸಂಚಯ — Fonts Sanchaya', url: SITE + '/', inLanguage: ['kn', 'en'], publisher: { '@type': 'Organization', name: 'Sanchaya', url: 'https://sanchaya.org' } },
    { '@type': 'ItemList', itemListElement: usable.map((f, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + famUrl(f), name: f.name })) },
    { '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, '') } })) }],
  body: homeInfoBody(), az: homeAz(), script: HOME_TABS })

// crawl files
const urls = [...new Set([...pagesOut.map(p => p[0]), '/tulu', ...require('../tulu/catalog.json').map(r=>'/tulu/font/'+r.id)])]
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${SITE}${u}</loc><lastmod>${LASTMOD}</lastmod></url>`).join('\n')}\n</urlset>\n`)
write('family-map.json', JSON.stringify(Object.fromEntries(usable.map(f => [f.slug, f.key]))))
write('robots.txt', `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /login\nDisallow: /logout\nDisallow: /api/\nDisallow: /getFonts\nDisallow: /export\nDisallow: /qa-report/\nDisallow: /submit-\n\nSitemap: ${SITE}/sitemap.xml\n`)

console.log(`built ${usable.length} family pages, ${urls.length} URLs. skipped (no font file): ${skipped.join(', ') || 'none'}`)
console.log('categories:', Object.keys(catInfo).map(c => `${c}=${withCat(c)}`).join(' '), '| non-unicode:', usable.filter(f => f.unicode !== true).map(f => f.key).join(', '))
