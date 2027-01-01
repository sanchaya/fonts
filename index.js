const express = require('express')
const fileUpload = require('express-fileupload');
const contributedFolder = require('./contributedFolder');
const { execFile } = require('child_process');
const crypto = require('crypto');
const { promisify } = require('util');
const os = require('os');



const {
    port, 
    pages, 
    kannada_syllabary_json_location,
    prefix_name,
    all_conjuncts,
    conjuncts_in_json,
    conjuncts_in_page,
    numerals
    } = require('./configuration')

const unicodeBlocks = require('./unicodeBlocksData')

const router = express.Router()

const app = express()
app.set('trust proxy', 1) // behind a proxy: req.ip is the real visitor, needed for rate limits and bug votes

const path = require('path')

const session = require('express-session')

const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD
if (!ADMIN_PASSWORD) {
    console.error('WARNING: ADMIN_PASSWORD environment variable not set. Admin login will fail until you set it.')
    console.error('  Set it with: export ADMIN_PASSWORD="your-secure-password"')
}

// Without SESSION_SECRET a random one is used: sessions reset on restart, but cookies cannot be forged.
if (!process.env.SESSION_SECRET) console.error('WARNING: SESSION_SECRET not set; using a random one for this process.')
app.use(session({
    secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000, httpOnly: true, sameSite: 'lax' }
}))

// Tiny in-memory limiter for public POST routes. shortcut: per process, resets on restart; use a shared store if we run many processes.
const hits = new Map()
const rateLimit = (max, windowMs = 60000) => (req, res, next) => {
    const now = Date.now(), k = req.path + '|' + req.ip
    const h = (hits.get(k) || []).filter(t => now - t < windowMs)
    if (h.length >= max) return res.status(429).json({ ok: false, error: 'Too many requests. Try again later.' })
    h.push(now); hits.set(k, h)
    if (hits.size > 5000) for (const [key, v] of hits) if (!v.some(t => now - t < windowMs)) hits.delete(key)
    next()
}
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y) }

const {get_all_data, get_all_conjuncts,getFonts,getFontFromParam, getFontsForFamilyPage} = require('./Main/fontSelectedPage/fontSelectedPage')

const fs = require('fs')
const opentype = require('opentype.js')

const METADATA_FILE = path.join(__dirname, 'fontMetadata.json')
const BUG_REPORTS_FILE = path.join(__dirname, 'bugReports.json')
const QUALITY_FILE = path.join(__dirname, 'fontQuality.json')

let qualityCache = null
let qualityCacheTime = 0
const QUALITY_CACHE_TTL = 60000

const loadQualityData = () => {
    const now = Date.now()
    if (qualityCache && (now - qualityCacheTime) < QUALITY_CACHE_TTL) {
        return qualityCache
    }
    try {
        const bytes = fs.readFileSync(QUALITY_FILE)
        qualityCache = JSON.parse(bytes)
        qualityCacheTime = now
        return qualityCache
    } catch {
        return {}
    }
}

const loadMetadata = () => {
    try {
        return JSON.parse(fs.readFileSync(METADATA_FILE, 'utf8'))
    } catch {
        return {}
    }
}

const saveMetadata = (data) => {
    fs.writeFileSync(METADATA_FILE, JSON.stringify(data, null, 2))
}

const loadBugReports = () => {
    try {
        return JSON.parse(fs.readFileSync(BUG_REPORTS_FILE, 'utf8'))
    } catch {
        return []
    }
}

const saveBugReport = (report) => {
    const reports = loadBugReports()
    report.id = Date.now()
    report.createdAt = new Date().toISOString()
    reports.push(report)
    fs.writeFileSync(BUG_REPORTS_FILE, JSON.stringify(reports, null, 2))
    return report.id
}

const getFontDir = (family) => {
    if (/[\/\\]|\.\./.test(family)) return '__invalid__' // never leave static/Fonts
    const underscoreDir = family.replace(/-/g, '_')
    const underscorePath = path.join(__dirname, 'static', 'Fonts', underscoreDir)
    if (fs.existsSync(underscorePath)) return underscoreDir
    return family
}

const findDownloadFont = (familyKey) => {
    const fontDir = getFontDir(familyKey)
    const dirPath = path.join(__dirname, 'static', 'Fonts', fontDir)
    if (!fs.existsSync(dirPath)) return null
    const files = fs.readdirSync(dirPath)
    const ttf = files.find(f => f.endsWith('.ttf'))
    const otf = files.find(f => f.endsWith('.otf'))
    if (ttf) return '/Fonts/' + fontDir + '/' + ttf
    if (otf) return '/Fonts/' + fontDir + '/' + otf
    return null
}

const loadFontGlyphs = async (fontFamily) => {
    try {
        const fontDir = getFontDir(fontFamily)
        const fontsDir = path.join(__dirname, 'static', 'Fonts', fontDir)
        
        if (!fs.existsSync(fontsDir)) {
            return null
        }
        
        const findFontFiles = (dir) => {
            const files = []
            const items = fs.readdirSync(dir, { withFileTypes: true })
            for (const item of items) {
                const fullPath = path.join(dir, item.name)
                if (item.isDirectory()) {
                    files.push(...findFontFiles(fullPath))
                } else if (item.name.endsWith('.ttf') || item.name.endsWith('.otf')) {
                    files.push(fullPath)
                }
            }
            return files
        }
        
        const fontFiles = findFontFiles(fontsDir)
        
        if (fontFiles.length === 0) {
            return null
        }
        
        const fontPath = fontFiles[0]
        const font = await opentype.load(fontPath)
        
        const glyphs = []
        const seen = new Set()
        
        for (let i = 0; i < font.numGlyphs; i++) {
            const glyph = font.glyphs.get(i)
            if (glyph.unicode !== undefined && glyph.unicode > 0 && !seen.has(glyph.unicode)) {
                seen.add(glyph.unicode)
                glyphs.push({
                    name: glyph.name,
                    unicode: glyph.unicode,
                    char: String.fromCodePoint(glyph.unicode),
                    hex: 'U+' + glyph.unicode.toString(16).toUpperCase().padStart(4, '0')
                })
            }
        }
        
        const tables = font.tables
        const features = []
        
        if (tables.gsub) {
            const gsub = tables.gsub
            if (gsub.features) {
                for (const feature of gsub.features) {
                    if (!features.includes(feature.tag)) {
                        features.push(feature.tag)
                    }
                }
            }
        }
        
        if (tables.gpos) {
            const gpos = tables.gpos
            if (gpos.features) {
                for (const feature of gpos.features) {
                    if (!features.includes(feature.tag)) {
                        features.push(feature.tag)
                    }
                }
            }
        }
        
        return {
            glyphs: glyphs.sort((a, b) => a.unicode - b.unicode),
            features: features.sort(),
            unitsPerEm: font.unitsPerEm,
            ascender: font.ascender,
            descender: font.descender,
            glyphCount: font.numGlyphs,
            familyName: font.names.fontFamily.en,
            fullName: font.names.fullName.en,
            version: font.names.version.en,
            designer: font.names.designer ? font.names.designer.en : '',
            manufacturer: font.names.manufacturer ? font.names.manufacturer.en : '',
            copyright: font.names.copyright ? font.names.copyright.en : '',
            license: font.names.license ? font.names.license.en : ''
        }
    } catch (err) {
        console.error('Error loading font glyphs:', err.message)
        return null
    }
}

const requireAdmin = (req, res, next) => {
    if (req.session && req.session.isAdmin) {
        return next()
    }
    res.redirect('/login')
}

const requireLogin = (req, res, next) => {
    if (req.session && req.session.isAdmin) {
        return res.redirect('/admin')
    }
    next()
}

let contributionStats = { contributed: 0, remind: 0, closed: 0 };

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..') // mount a volume here in Docker
const STATS_FILE = path.join(DATA_DIR, 'contributionStats.json');

try {
    const data = fs.readFileSync(STATS_FILE, 'utf8');
    contributionStats = JSON.parse(data);
} catch {}

router.post('/api/contribution-stats', rateLimit(30), (req, res) => {
    const { response } = req.body;
    if (response && contributionStats[response] !== undefined) {
        contributionStats[response]++;
        try {
            fs.writeFileSync(STATS_FILE, JSON.stringify(contributionStats, null, 2));
        } catch (e) { console.error('Could not save stats:', e.message) }
    }
    res.json({ success: true, stats: contributionStats });
});

router.get('/api/contribution-stats', (req, res) => {
    res.json(contributionStats);
});

// User contacts for follow-up
const CONTACTS_FILE = path.join(DATA_DIR, 'userContacts.json');

let userContacts = [];
try {
    const data = fs.readFileSync(CONTACTS_FILE, 'utf8');
    userContacts = JSON.parse(data);
} catch {}

router.post('/api/user-contacts', rateLimit(5), (req, res) => {
    const cut = v => String(v || '').slice(0, 200)
    const { name, email, phone } = req.body;
    if ((name || email || phone) && userContacts.length < 5000) {
        const contact = {
            name: cut(name),
            email: cut(email),
            phone: cut(phone),
            timestamp: new Date().toISOString()
        };
        userContacts.push(contact);
        try {
            fs.writeFileSync(CONTACTS_FILE, JSON.stringify(userContacts, null, 2));
        } catch (e) { console.error('Could not save contacts:', e.message) }
    }
    res.json({ success: true });
});

router.get('/api/user-contacts', requireAdmin, (req, res) => {
    res.json(userContacts);
});

// Suggested fonts go to a folder that is NOT served publicly, with a safe name and a size cap (see fileUpload limits below).
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads')
const saveSuggestedFont = (file) => {
    if (!file || !/\.(ttf|otf|woff2?)$/i.test(file.name)) return
    fs.mkdirSync(UPLOAD_DIR, { recursive: true })
    return file.mv(path.join(UPLOAD_DIR, Date.now() + '-' + path.basename(file.name).replace(/[^\w.-]/g, '_')))
}

const execFileAsync = promisify(execFile);
const RENDER_SCRIPT = path.join(__dirname, 'engine-inspector', 'bin', 'render-harfbuzz.py');

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(fileUpload({ limits: { fileSize: 10 * 1024 * 1024 }, abortOnLimit: true }));

/*----------app usage and set-------------- */

// SEO layer: pre-rendered pages from `npm run build` (dist/). Additive: skipped entirely if dist/ is absent.
const SEO_DIST = path.join(__dirname, 'dist')
const seoFragment = name => { try { return fs.readFileSync(path.join(SEO_DIST, '_home', name), 'utf8') } catch { return '' } }
const seoSlug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const readFrag = (dir, name) => { try { return fs.readFileSync(path.join(SEO_DIST, dir, name), 'utf8') } catch { return '' } }
if (fs.existsSync(SEO_DIST)) {
    app.use('/assets', express.static(path.join(SEO_DIST, 'assets')))
    ;['sitemap.xml', 'robots.txt'].forEach(f => app.get('/' + f, (req, res) => res.sendFile(path.join(SEO_DIST, f))))
    const familyMap = JSON.parse(readFrag('.', 'family-map.json') || '{}')
    // one URL per font: lowercase slugs redirect to the app's own /family/<Key> page
    app.get('/family/:slug', (req, res, next) => {
        const key = familyMap[req.params.slug]
        if (key && key !== req.params.slug) return res.redirect(301, '/family/' + encodeURIComponent(key))
        next()
    })
    // category / directory / foundry / guide pages render inside the app layout
    app.get(/^\/(foundry|directory\/(?:open-source|commercial)|category\/[a-z-]+|guides\/[a-z-]+)\/?$/, (req, res, next) => {
        const dir = path.join('_pages', '/' + req.params[0])
        const seoBody = readFrag(dir, 'body.html')
        if (!seoBody) return next()
        res.render('seo-page', { page: { ...pages }, seoHead: readFrag(dir, 'head.html'), seoBody })
    })
}

const SITE_URL = 'https://fonts.sanchaya.net'
const SOCIAL_PAGES = {
    '/about': ['About Fonts Sanchaya — Kannada Font Index Project', 'About the Sanchaya Kannada font index and type foundry: a community-built directory of Kannada fonts with licenses, specimens and rendering checks.'],
    '/help': ['Help & Guide — Fonts Sanchaya', 'How to browse, preview and compare Kannada fonts, read glyph and OpenType details, and understand the font quality rating on Fonts Sanchaya.'],
    '/stats': ['Kannada Font Statistics — Fonts Sanchaya', 'Statistics on Kannada fonts: families, styles, open-source vs proprietary licenses, and rendering quality grades.'],
    '/unicode-blocks': ['Unicode Blocks Reference — Fonts Sanchaya', 'Reference of all Unicode blocks with character grids; paste a character to find its block. Useful for checking Kannada font coverage.'],
    '/visualizations': ['Kannada Font Visualizations — Fonts Sanchaya', 'Word cloud, font comparison, glyph gallery and font bingo for exploring Kannada typefaces.'],
    '/tools/engine-inspector': ['Kannada Rendering Engine Inspector — Fonts Sanchaya', 'Compare how the browser and HarfBuzz shape Kannada text for any font, to find rendering and shaping bugs.'],
    '/compare': ['Compare Kannada Fonts — Fonts Sanchaya', 'Type your own Kannada text and compare up to four fonts side by side, at any size.'],
    '/tools/typetest': ['Kannada Type Tester — Fonts Sanchaya', 'Upload or pick a Kannada font and test conjuncts, matras, numbers and paragraphs with your own size, spacing and OpenType settings.'],
    '/getSuggestionForm': ['Suggest a Kannada Font — Fonts Sanchaya', 'Know a Kannada font we have not indexed? Suggest it to help build the most complete Kannada font directory.'],
    '/bug-reports': ['Font Rendering Bug Reports — Fonts Sanchaya', 'Community-reported Kannada font rendering issues and their status.', true],
}
app.use((req, res, next) => {
    const p = SOCIAL_PAGES[req.path.replace(/\/$/, '')]
    if (p) res.locals.social = { title: p[0], description: p[1], url: SITE_URL + req.path.replace(/\/$/, ''), noindex: !!p[2] }
    next()
})

app.use(router)

// font files rarely change: let browsers keep them a week instead of re-checking on every visit
app.use('/Fonts', express.static(path.join(__dirname, 'static', 'Fonts'), { maxAge: '7d' }))
app.use(express.static(path.join(__dirname,'static')))

app.use('/engine-inspector', express.static(path.join(__dirname, 'engine-inspector', 'public')))

app.set('views', path.join(__dirname, 'views'))
app.set('view engine', 'ejs')

app.use(function(req,res,next){
    res.status(404).send('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Page not found | Fonts Sanchaya</title><meta name="robots" content="noindex"></head><body><h1>Page not found</h1><p><a href="/">Back to the Kannada font index</a></p></body></html>')
})


/*--------------error page thrower */

var throwErrorPage = (res,msg) =>{
    let page = {...pages}
    page.errorPage = true
    let parsingData = {
        page:page,
        msg:msg
    }
    res.status(404).render('index',parsingData)
}


/*------------------app routing-------------- */
require('./tulu/routes')(router, pages, rateLimit)
router.get('/font/:family/:font', async (req,res) => {
    let page = {...pages}
    let param = req.params
    let fontData = getFontFromParam(param)
    
    if(fontData){
        font = fontData.font
    }
    else{
        throwErrorPage(res,"There is no Font matching your search")
        return 
    }
    page.fontPage = true

    const syllabary = get_all_data(kannada_syllabary_json_location)

    const all_json_conjuncts = get_all_conjuncts(prefix_name, all_conjuncts)
    
    const metadata = loadMetadata()
    const fontMetadata = metadata[param.family] || { author: 'Not Available', license: 'Unknown', source: '', foundry: '', description: '' }

    const fontGlyphs = await loadFontGlyphs(param.family)

    const fontDirectory = getFontDir(param.family)
    const downloadUrl = findDownloadFont(param.family)

    const qualityData = loadQualityData()
    const fontQuality = qualityData[param.family] || null

    let qaReportHtml = ''
    try {
        const fontDir = getFontDir(param.family)
        const dirPath = path.join(__dirname, 'static', 'Fonts', fontDir)
        if (fs.existsSync(dirPath)) {
            const files = fs.readdirSync(dirPath)
            const fontFile = files.find(f => f.endsWith('.ttf')) || files.find(f => f.endsWith('.otf')) || files.find(f => f.endsWith('.woff'))
            if (fontFile) {
                const fontPath = path.join(dirPath, fontFile)
                const fontUrl = '/Fonts/' + fontDir + '/' + fontFile
                const report = analyzeFont(fontPath)

                // Patch report score with fontQuality.json if available for consistency
                // with family listing badges (which use precomputed fontQuality data)
                if (fontQuality && fontQuality.totalScore != null && fontQuality.totalScore > 0) {
                    const liveTotal = report.score.total
                    const storedTotal = fontQuality.totalScore
                    if (liveTotal > 0 && storedTotal !== liveTotal) {
                        report.score.total = storedTotal
                        report.score.grade = fontQuality.grade
                    }
                }

                qaReportHtml = renderHtmlInline(report, fontUrl)
            }
        }
    } catch (err) {
        console.error('Error generating inline QA report for', param.family, ':', err.message)
    }

    // display name: family from fonts.json, plus the style/file name only when it adds information
    const famName = (getFontsForFamilyPage(param.family) || {}).family || param.family
    const fontTitle = font.startsWith(famName) && !/^[a-z]/.test(font.slice(famName.length)) ? font : `${famName} (${font})`
    const staticFamily = fs.existsSync(path.join(SEO_DIST, '_family', seoSlug(param.family), 'head.html'))
    let parsingData = {
        page:page,
        pageTitle: `${fontTitle} — Kannada Font Glyphs & OpenType | Sanchaya`,
        social: {
            title: `${fontTitle} — Kannada Font | ಫಾಂಟ್ಸ್ ಸಂಚಯ`,
            description: `${famName} Kannada font: glyph inspector, OpenType features and rendering QA.${fontMetadata.author ? ' Designer: ' + fontMetadata.author + '.' : ''}${fontMetadata.license ? ' License: ' + fontMetadata.license + '.' : ''}`,
            url: SITE_URL + '/family/' + encodeURIComponent(param.family),
            image: staticFamily ? SITE_URL + '/assets/specimens/' + seoSlug(param.family) + '.png?v=2' : undefined,
            imageAlt: `${famName} Kannada font specimen preview`
        },
        font:font,
        fontFamily: param.family,
        fontDirectory: fontDirectory,
        downloadUrl: downloadUrl,
        fontMetadata: fontMetadata,
        fontGlyphs: fontGlyphs,
        fontQuality: fontQuality,
        qaReportHtml: qaReportHtml,
        syllabary:syllabary,
        conjuncts:{
            all_conjuncts:all_conjuncts,
            all_json_conjuncts:all_json_conjuncts,
            conjuncts_in_json:conjuncts_in_json,
            conjuncts_in_page:conjuncts_in_page
        },
        overview:{
            vowels:syllabary.vowels,
            consonants:syllabary.consonants,
            numerals:numerals
        }
    }
    res.render('index', parsingData)
})


router.get('/family/:family',(req,res) => {
    let page = {...pages}

    page.fontFamilyPage = true

    const family = req.params.family
    let fontData = getFontsForFamilyPage(family)
    if(!fontData){
        throwErrorPage(res,"There is no Font matching your search")
        return 
    }    
    
    const metadata = loadMetadata()
    const familyMetadata = metadata[family] || { author: 'Not Available', license: 'Unknown', source: '', foundry: '', description: '' }

    const qualityData = loadQualityData()
    const fontQuality = qualityData[family] || null

    let parsingData = {
        page:page,
        seoHead: readFrag(path.join('_family', seoSlug(family)), 'head.html'),
        seoBody: readFrag(path.join('_family', seoSlug(family)), 'body.html'),
        social: {
            title: `${(fontData && fontData.family) || family} Kannada Font | ಫಾಂಟ್ಸ್ ಸಂಚಯ`,
            description: `${(fontData && fontData.family) || family} Kannada font family: styles, glyphs, license and quality rating.`,
            url: SITE_URL + '/family/' + encodeURIComponent(family)
        },
        data:fontData,
        familyMetadata: familyMetadata,
        fontQuality: fontQuality
    }
    res.render('index', parsingData)
})

router.get('/about', (req, res) => {
    let pag = {...pages}
    pag.aboutPage = true
    let parsingData = {
        page: pag
    }
    res.render('home', parsingData)
})

router.get('/help', (req, res) => {
    let pag = {...pages}
    pag.helpPage = true
    res.render('help/help', { page: pag })
})

router.get('/unicode-blocks', (req, res) => {
    let pag = {...pages}
    pag.unicodeBlocksPage = true

    const categories = {}
    unicodeBlocks.forEach(block => {
        const firstChar = block.name.charAt(0)
        const cat = /[A-Z]/.test(firstChar) ? firstChar : '#'
        if (!categories[cat]) categories[cat] = []
        categories[cat].push(block)
    })

    const sortedCats = Object.keys(categories).sort()

    const kannadaBlock = unicodeBlocks.find(b => b.name === 'Kannada')

    res.render('unicodeBlocks/unicodeBlocks', {
        page: pag,
        blocks: unicodeBlocks,
        categories: categories,
        sortedCategories: sortedCats,
        kannadaBlock: kannadaBlock
    })
})

// one entry per family; fonts.css declares each style, not the family, so link is a style's name
const comparableFonts = () => {
    const fonts = require('./fonts.json')
    return Object.keys(fonts).map(key => ({
        key,
        name: fonts[key].family,
        link: `'${(fonts[key].fonts.find(f => /regular/i.test(f.font)) || fonts[key].fonts[0]).font}'`,
        styles: fonts[key].fonts.length
    }))
}

router.get('/compare', (req, res) => {
    res.render('compare', { page: { ...pages }, fonts: comparableFonts() })
})

router.get('/visualizations', (req, res) => {
    const metadata = require('./fontMetadata.json')
    const fontList = comparableFonts().map(f => ({ ...f, meta: metadata[f.key] || {} }))
    
    const kannadaWords = [
        'ಕನ್ನಡ', 'ಬೆಂಗಳೂರು', 'ಮೈಸೂರು', 'ಮಂಗಳೂರು', 'ದಕ್ಷಿಣ',
        'ಕರ್ನಾಟಕ', '�ಾರತ', 'ವಿಶ್ವ', 'ಸಂಸ್ಕೃತಿ', 'ಪರಂಪರೆ',
        'ಸಾಹಿತ್ಯ', 'ಕಲೆ', 'ಸಂಗೀತ', 'ನೃತ್ಯ', 'ಚಿತ್ರ',
        'ನಾವು', 'ನಮ್ಮ', 'ಭಾರತ', 'ದೇಶ', 'ಜನ',
        'ಶಾಂತಿ', 'ಸಮಾಧಾನ', 'ಸಂತೋಷ', 'ಆನಂದ', 'ಪ್ರೇಮ',
        'ಪ್ರಕೃತಿ', 'ಮಳೆ', 'ಬಿಸಿಲು', 'ಗಾಳಿ', 'ನದಿ',
        'ಬೆಟ್ಟ', 'ಕಾಡು', 'ಹೂ', 'ಹಣ್ಣು', 'ಮರ',
        'ಕಾಯಿ', 'ದವಸ', 'ಅಕ್ಕಿ', 'ಬತ್ತ', 'ರಾಗ',
        'ಕುಣಿತ', 'ಹಾಡು', 'ಕಥೆ', 'ಪಾತೆರ', 'ಹೇಳು'
    ]
    
    const proverbs = [
        'ಕರ್ಮವೇ ಶ್ರೇಷ್ಠ',
        'ಉತ್ತಮರು ಬಾಳುವ ದಾರಿ',
        'ಸಾಧನೆಯ ಫಲ',
        'ಏಕತಾನಲ್ಲಿ ಬಲ',
        'ವಿದ್ಯಾ ಮಂಗಳ',
        'ಶಿಕ್ಷಣ ಮೇಲೆ',
        'ಕನಸು ನುಡಿಸು',
        'ಮಣೆ ಹಾಕಿ ನಿಲ್ಲು',
        'ಹೊಸ ಹೊಸ ದಿನ',
        'ಬದುಕು ಹರಿಸು'
    ]
    
    const kannadaGlyphs = [
        'ಅ', 'ಆ', 'ಇ', 'ಈ', 'ಉ', 'ಊ', 'ಋ', 'ಎ', 'ಏ', 'ಐ', 'ಒ', 'ಓ', 'ಔ',
        'ಕ', 'ಖ', 'ಗ', 'ಘ', 'ಙ', 'ಚ', 'ಛ', 'ಜ', 'ಝ', 'ಞ', 'ಟ', 'ಠ', 'ಡ', 'ಢ', 'ಣ',
        'ತ', 'ಥ', 'ದ', 'ಧ', 'ನ', 'ಪ', 'ಫ', 'ಬ', 'ಭ', 'ಮ', 'ಯ', 'ರ', 'ಲ', 'ವ', 'ಶ', 'ಷ', 'ಸ', 'ಹ',
        'ಕ್ಕ', 'ಕ್ತ', 'ಕ್ಷ', 'ತ್ತ', 'ದ್ಧ', 'ಸ್ತ'
    ]
    
    let pag = {...pages}
    pag.visualizationsPage = true
    
    res.render('visualizations/visualizations', {
        page: pag,
        data: {
            fonts: fontList,
            kannadaWords,
            proverbs,
            kannadaGlyphs
        }
    })
})

router.get('/stats', (req, res) => {
    const fonts = require('./fonts.json')
    const metadata = require('./fontMetadata.json')
    const qualityData = loadQualityData()
    
    const fontFamilies = Object.keys(fonts)
    const totalFonts = fontFamilies.reduce((sum, key) => sum + fonts[key].fonts.length, 0)
    
    let openSource = 0
    let proprietary = 0
    let foundries = {}
    let designers = {}
    
    fontFamilies.forEach(key => {
        const meta = metadata[key] || {}
        const lic = (meta.license || '').toLowerCase()
        const isOFL = lic.includes('ofl') || lic.includes('sil') || lic.includes('mit') || lic.includes('apache')
        
        if (isOFL) {
            openSource++
        } else {
            proprietary++
        }
        
        if (meta.foundry && meta.foundry.trim()) {
            foundries[meta.foundry] = (foundries[meta.foundry] || 0) + 1
        }
        
        if (meta.author && meta.author.trim()) {
            designers[meta.author] = (designers[meta.author] || 0) + 1
        }
    })
    
    const allFoundries = Object.entries(foundries).sort((a, b) => b[1] - a[1])
    const allDesigners = Object.entries(designers).sort((a, b) => b[1] - a[1])

    const qualityKeys = Object.keys(qualityData)
    const trackedFamilies = fontFamilies.filter(f => qualityData[f])
    const scores = trackedFamilies.map(f => qualityData[f].totalScore).filter(s => s !== undefined && s !== null)
    const avgScore = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0
    const gradeCounts = { A: 0, B: 0, C: 0, D: 0, F: 0 }
    trackedFamilies.forEach(f => {
        const q = qualityData[f]
        const s = q.totalScore
        let g = 'F'
        if (s >= 90) g = 'A'
        else if (s >= 75) g = 'B'
        else if (s >= 60) g = 'C'
        else if (s >= 40) g = 'D'
        gradeCounts[g] = (gradeCounts[g] || 0) + 1
    })
    const topScorers = trackedFamilies
        .filter(f => qualityData[f].totalScore !== undefined)
        .sort((a, b) => qualityData[b].totalScore - qualityData[a].totalScore)
        .slice(0, 10)
        .map(f => ({ family: f, score: qualityData[f].totalScore, grade: qualityData[f].grade }))
    const bottomScorers = trackedFamilies
        .filter(f => qualityData[f].totalScore !== undefined)
        .sort((a, b) => qualityData[a].totalScore - qualityData[b].totalScore)
        .slice(0, 10)
        .map(f => ({ family: f, score: qualityData[f].totalScore, grade: qualityData[f].grade }))
    
    let pag = {...pages}
    pag.statsPage = true
    
    res.render('stats/stats', {
        page: pag,
        stats: {
            fontFamilies: fontFamilies.length,
            totalFonts,
            openSource,
            proprietary,
            allFoundries,
            allDesigners,
            qaTracked: trackedFamilies.length,
            qaAvgScore: avgScore,
            qaGradeCounts: gradeCounts,
            qaTopScorers: topScorers,
            qaBottomScorers: bottomScorers
        }
    })
})

router.get('/', (req,res) => {
    let pag = {...pages}
    pag.fontShowPage = true
    let parsingData = {
        page:pag,
        seoHead: seoFragment('head.html'),
        seoBody: seoFragment('body.html'),
        seoAz: seoFragment('az.html'),
        seoHero: seoFragment('hero.html')
    }
    res.render('home',parsingData)
})


router.get('/getFonts',(req,res) =>{
    const val = req.query.val
    const page = req.query.page
    const filters = {
        categories: req.query.categories ? [].concat(req.query.categories).filter(c => c) : [],
        collections: req.query.collections ? [].concat(req.query.collections).filter(c => c) : [],
        variableFontsOnly: req.query.variableFontsOnly === 'true',
        sortBy: req.query.sortBy || 'name',
        random: parseInt(req.query.random) || 0,
        licenseType: req.query.licenseType || 'all'
    }
    let fonts = getFonts(val, page, filters)
    res.send(fonts)
})

router.get('/getSuggestionForm', (req, res) => {
    let pag={...pages}
    pag.fontSuggestionPage=true
    res.render('fontSuggestionPage', { page: pag });
});

router.post('/submit-suggestion', rateLimit(5), async (req, res) => {
    const fontData = req.body;
    try { await saveSuggestedFont(req.files && req.files.fontfile) } catch (e) { console.error('Upload failed:', e.message) }

    contributedFolder.insertContributedFont(fontData, (err, lastInsertedId) => {
        if (err) {
            return res.status(500).json({ error: 'Failed to submit font suggestion.' });
        }
        res.redirect('/');
    });
    
});

router.post('/submit-bug-report', rateLimit(5), (req, res) => {
    const { fontFamily, fontName, email, description, browser, os } = req.body;
    
    if (!fontFamily || !description) {
        return res.status(400).json({ error: 'Font and description are required.' });
    }
    
    const report = {
        fontFamily,
        fontName: fontName || '',
        email: email || '',
        description,
        browser: browser || '',
        os: os || '',
        status: 'open'
    };
    
    saveBugReport(report);
    res.json({ success: true, message: 'Bug report submitted successfully.' });
});

/*------------------admin routes-------------- */
router.get('/login', requireLogin, (req, res) => {
    res.render('login')
})

router.post('/login', rateLimit(10), (req, res) => {
    const { username, password } = req.body
    if (ADMIN_PASSWORD && same(username, ADMIN_USERNAME) && same(password, ADMIN_PASSWORD)) {
        req.session.isAdmin = true
        res.redirect('/admin')
    } else {
        res.render('login', { error: 'Invalid credentials' })
    }
})

router.get('/logout', (req, res) => {
    req.session.destroy()
    res.redirect('/')
})

router.get('/admin', requireAdmin, (req, res) => {
    const fonts = require('./fonts.json')
    const metadata = loadMetadata()
    const bugReports = loadBugReports()
    res.render('admin', { fonts, metadata, bugReports })
})

router.get('/admin/bug-reports', requireAdmin, (req, res) => {
    const bugReports = loadBugReports()
    res.json(bugReports)
})

router.get('/bug-reports', (req, res) => {
    const bugReports = loadBugReports()
    const fonts = require('./fonts.json')
    const metadata = loadMetadata()
    let pag = {...pages}
    pag.bugReportsPage = true
    res.render('bugReports', { page: pag, bugReports, fonts, metadata })
})

router.get('/api/bug-reports', (req, res) => {
    // public: no emails, no voter IPs
    const bugReports = loadBugReports().map(({ email, acknowledgedBy, ...rest }) => rest)
    res.json(bugReports)
})

router.post('/api/acknowledge-bug/:id', rateLimit(20), (req, res) => {
    const reports = loadBugReports()
    const index = reports.findIndex(r => r.id == req.params.id)
    
    if (index === -1) {
        return res.json({ success: false })
    }
    
    if (!reports[index].acknowledgments) {
        reports[index].acknowledgments = 0
    }
    
    const clientIp = req.ip || req.connection.remoteAddress
    if (!reports[index].acknowledgedBy) {
        reports[index].acknowledgedBy = []
    }
    
    const alreadyAcked = reports[index].acknowledgedBy.includes(clientIp)
    
    if (alreadyAcked) {
        reports[index].acknowledgments = Math.max(0, reports[index].acknowledgments - 1)
        reports[index].acknowledgedBy = reports[index].acknowledgedBy.filter(ip => ip !== clientIp)
    } else {
        reports[index].acknowledgments = (reports[index].acknowledgments || 0) + 1
        reports[index].acknowledgedBy.push(clientIp)
    }
    
    fs.writeFileSync(BUG_REPORTS_FILE, JSON.stringify(reports, null, 2))
    
    res.json({ 
        success: true, 
        acknowledged: !alreadyAcked,
        count: reports[index].acknowledgments
    })
})

router.post('/admin/bug-reports/:id', requireAdmin, (req, res) => {
    const { status } = req.body
    const reports = loadBugReports()
    const index = reports.findIndex(r => r.id == req.params.id)
    if (index !== -1) {
        reports[index].status = status
        fs.writeFileSync(BUG_REPORTS_FILE, JSON.stringify(reports, null, 2))
    }
    res.json({ success: true })
})

router.get('/admin/font/:family', requireAdmin, (req, res) => {
    const fonts = require('./fonts.json')
    const metadata = loadMetadata()
    const family = req.params.family
    const fontData = fonts[family]
    const fontMeta = metadata[family] || { author: '', license: '', source: '', foundry: '', description: '' }
    res.render('adminEdit', { family, fontData, fontMeta })
})

router.post('/admin/font/:family', requireAdmin, (req, res) => {
    const { author, license, source, foundry, description } = req.body
    const metadata = loadMetadata()
    // merge: the form only edits these five; keep collections and anything else on the entry
    metadata[req.params.family] = { ...metadata[req.params.family], author, license, source, foundry, description }
    saveMetadata(metadata)
    res.redirect('/admin')
})

router.get('/export', (req, res) => {
    const fonts = require('./fonts.json')
    const metadata = loadMetadata()
    
    const exportData = {}
    for (const [family, data] of Object.entries(fonts)) {
        exportData[family] = {
            ...data,
            metadata: metadata[family] || { author: 'Not Available', license: 'Unknown', source: 'Unknown', foundry: 'Unknown', description: '' }
        }
    }
    
    res.header('Content-Type', 'application/json')
    res.attachment('fonts-export.json')
    res.send(JSON.stringify(exportData, null, 2))
})

/*--------------font-checker QA report route-------------- */

const { analyzeFont } = require('./font-checker/analyzer');
const { renderHtmlReport, renderHtmlInline } = require('./font-checker/reporter');

router.get('/qa-report/:family', (req, res) => {
    const family = req.params.family;
    const fontDir = getFontDir(family);
    const dirPath = path.join(__dirname, 'static', 'Fonts', fontDir);

    if (!fs.existsSync(dirPath)) {
        return res.status(404).type('html').send('<h1>Font directory not found</h1>');
    }

    const files = fs.readdirSync(dirPath);
    const fontFile = files.find(f => f.endsWith('.ttf')) || files.find(f => f.endsWith('.otf')) || files.find(f => f.endsWith('.woff'));

    if (!fontFile) {
        return res.status(404).type('html').send('<h1>No font file found</h1>');
    }

    const fontPath = path.join(dirPath, fontFile);
    const fontUrl = '/Fonts/' + fontDir + '/' + fontFile;

    try {
        const report = analyzeFont(fontPath);

        // Patch score with fontQuality.json for consistency with family badges
        const qualityData = loadQualityData()
        const fontQuality = qualityData[family] || null
        if (fontQuality && fontQuality.totalScore != null && fontQuality.totalScore > 0) {
            const liveTotal = report.score.total
            const storedTotal = fontQuality.totalScore
            if (liveTotal > 0 && storedTotal !== liveTotal) {
                report.score.total = storedTotal
                report.score.grade = fontQuality.grade
            }
        }

        const html = renderHtmlReport(report, null, fontUrl);
        res.type('html').send(html);
    } catch (err) {
        console.error('Error generating QA report for', family, ':', err.message);
        res.status(500).type('html').send(`<h1>Error generating QA report</h1>`);
    }
});

/*--------------Engine Inspector API routes-------------- */

router.post('/api/engine-inspector/render', async (req, res) => {
    let tmpOut = null;

    try {
        const { fontFamily, text, fontSize = 64, script, language, features: featuresStr } = req.body;

        if (!fontFamily) {
            return res.status(400).json({ ok: false, error: 'fontFamily is required' });
        }
        if (!text) {
            return res.status(400).json({ ok: false, error: 'text is required' });
        }

        const fontDir = getFontDir(fontFamily);
        const dirPath = path.join(__dirname, 'static', 'Fonts', fontDir);
        if (!fs.existsSync(dirPath)) {
            return res.status(404).json({ ok: false, error: `Font directory not found for ${fontFamily}` });
        }

        const findFontFiles = (dir) => {
            const files = [];
            const items = fs.readdirSync(dir, { withFileTypes: true });
            for (const item of items) {
                if (item.isDirectory()) {
                    files.push(...findFontFiles(path.join(dir, item.name)));
                } else if (item.name.endsWith('.ttf') || item.name.endsWith('.otf')) {
                    files.push(path.join(dir, item.name));
                }
            }
            return files;
        };
        const fontFiles = findFontFiles(dirPath);
        if (fontFiles.length === 0) {
            return res.status(404).json({ ok: false, error: `No font file found for ${fontFamily}` });
        }

        let features = {};
        if (featuresStr) {
            try { features = typeof featuresStr === 'string' ? JSON.parse(featuresStr) : featuresStr; } catch (e) {}
        }

        tmpOut = path.join(os.tmpdir(), `render-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
        const featureStr = Object.keys(features).length > 0 ? JSON.stringify(features) : '{}';
        const size = String(Math.min(Math.max(parseInt(fontSize) || 64, 8), 400));
        const { stdout } = await execFileAsync('python3', [RENDER_SCRIPT, fontFiles[0], String(text), tmpOut, size, String(script || ''), String(language || ''), featureStr], { timeout: 15000, maxBuffer: 10 * 1024 * 1024 });
        const result = JSON.parse(stdout);

        if (fs.existsSync(tmpOut)) {
            const pngBuffer = fs.readFileSync(tmpOut);
            result.image = `data:image/png;base64,${pngBuffer.toString('base64')}`;
        } else {
            return res.status(500).json({ ok: false, error: 'Rendering failed. Please contact the administrator for support.' });
        }

        res.json({ ok: true, ...result });
    } catch (err) {
        console.error('Engine inspector render error:', err);
        res.status(500).json({ ok: false, error: 'Rendering failed. Please contact the administrator for support.' });
    } finally {
        if (tmpOut && fs.existsSync(tmpOut)) {
            try { fs.unlinkSync(tmpOut); } catch (e) {}
        }
    }
});

router.post('/api/engine-inspector/upload-render', async (req, res) => {
    let tmpFontPath = null;
    let tmpOut = null;

    try {
        const fontFile = req.files && req.files.fontFile;
        const { text, fontSize = 72, script, language, features: featuresStr } = req.body;
        const textParam = text || req.body.text;

        if (!fontFile) {
            return res.status(400).json({ ok: false, error: 'fontFile is required' });
        }
        if (!/\.(ttf|otf)$/i.test(fontFile.name || '')) {
            return res.status(400).json({ ok: false, error: 'Only .ttf and .otf font files are allowed' });
        }
        if (!textParam) {
            return res.status(400).json({ ok: false, error: 'text is required' });
        }

        tmpFontPath = path.join(os.tmpdir(), `ei-font-${Date.now()}-${Math.random().toString(36).slice(2)}.ttf`);
        fs.writeFileSync(tmpFontPath, fontFile.data);

        let features = {};
        if (featuresStr) {
            try { features = typeof featuresStr === 'string' ? JSON.parse(featuresStr) : featuresStr; } catch (e) {}
        }

        tmpOut = path.join(os.tmpdir(), `render-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
        const featureStr = Object.keys(features).length > 0 ? JSON.stringify(features) : '{}';
        const size = String(Math.min(Math.max(parseInt(fontSize) || 72, 8), 400));
        const { stdout } = await execFileAsync('python3', [RENDER_SCRIPT, tmpFontPath, String(textParam), tmpOut, size, String(script || ''), String(language || ''), featureStr], { timeout: 15000, maxBuffer: 10 * 1024 * 1024 });
        const result = JSON.parse(stdout);

        if (fs.existsSync(tmpOut)) {
            const pngBuffer = fs.readFileSync(tmpOut);
            result.image = `data:image/png;base64,${pngBuffer.toString('base64')}`;
        } else {
            return res.status(500).json({ ok: false, error: 'Rendering failed. Please contact the administrator for support.' });
        }

        res.json({ ok: true, fontName: fontFile.name.replace(/\.(ttf|otf)$/i, ''), ...result });
    } catch (err) {
        console.error('Engine inspector upload render error:', err);
        res.status(500).json({ ok: false, error: 'Rendering failed. Please contact the administrator for support.' });
    } finally {
        if (tmpFontPath && fs.existsSync(tmpFontPath)) {
            try { fs.unlinkSync(tmpFontPath); } catch (e) {}
        }
        if (tmpOut && fs.existsSync(tmpOut)) {
            try { fs.unlinkSync(tmpOut); } catch (e) {}
        }
    }
});

router.get('/api/engine-inspector/test-strings', (req, res) => {
    res.json({
        sets: [
            {
                id: 'conjuncts',
                label: 'Conjuncts (Ottakshara)',
                note: 'Full ligature conjuncts — check side-bearing/kerning between conjunct and following vowel.',
                strings: ['ಕ್ಷ', 'ಜ್ಞ', 'ತ್ರ', 'ಪ್ರ', 'ಕ್ರ', 'ಶ್ರ', 'ದ್ರ', 'ಕ್ತ', 'ನ್ಯ', 'ದ್ಧ', 'ತ್ತ', 'ನ್ನ'],
            },
            {
                id: 'reph-cluster',
                label: 'Reph + consonant cluster',
                note: 'Ra + virama forming reph (superscript) before a base consonant — common collision point.',
                strings: ['ಕರ್ನಾಟಕ', 'ಧರ್ಮ', 'ಸ್ವರ್ಗ', 'ಅರ್ಥ'],
            },
            {
                id: 'vattu',
                label: 'Vattu (below-base Ra)',
                note: 'Below-base joining Ra — check vertical/horizontal clearance.',
                strings: ['ಕ್ರಮ', 'ಗ್ರಹ', 'ಚ್ರಮ್ಮ', 'ಕ್ರಿಯೆ'],
            },
            {
                id: 'matra-stacking',
                label: 'Matra + consonant clusters',
                note: 'Vowel signs attached to conjuncts — check mark-to-base positioning.',
                strings: ['ಕ್ಷೀಣ', 'ಸ್ಕೃತಿ', 'ಸ್ಥಾಮನ್ನ', 'ಕ್ಷೇತ್ರ', 'ದ್ವೀಪ'],
            },
            {
                id: 'punctuation-numerals',
                label: 'Punctuation & Kannada numerals',
                note: 'Digit and punctuation spacing, mixed with Kannada script.',
                strings: ['ರೂ. ೧೪,೦೦೦/-', 'ಅ೧೦೦೧೦', '೦೧೨೩೪೫೬೭೮೯'],
            },
            {
                id: 'kannada-latin-mixed',
                label: 'Kannada + Latin mixed text',
                note: 'Bilingual runs — check inter-script spacing.',
                strings: ['Kannada ಕನ್ನಡ Unicode ಯುನಿಕೋಡ್', 'Sanchaya ಸಂಚಯ 2026'],
            },
            {
                id: 'long-passage',
                label: 'Long passage (running text)',
                note: 'Full-line paragraph text — check overall rhythm/word-spacing.',
                strings: ['ಕನ್ನಡ ನಾಡಿನ ಸಾಹಿತ್ಯ ಅತ್ಯಂತ ಸಮ್ಪನ್ನ, ವೈವಿಧ್ಯಮಯ ಮತ್ತು ಊರು'],
            },
        ],
    });
});

/*--------------Engine Inspector viewer route-------------- */

router.get('/engine-inspector/:family', async (req, res) => {
    const { family } = req.params;
    const fontDir = getFontDir(family);
    const dirPath = path.join(__dirname, 'static', 'Fonts', fontDir);
    let downloadUrl = null;
    let fontFile = null;
    let fontName = family;

    if (fs.existsSync(dirPath)) {
        const findFontFiles = (dir, baseDir) => {
            const files = [];
            const items = fs.readdirSync(dir, { withFileTypes: true });
            for (const item of items) {
                const fullPath = path.join(dir, item.name);
                if (item.isDirectory()) {
                    files.push(...findFontFiles(fullPath, baseDir));
                } else if (item.name.endsWith('.ttf') || item.name.endsWith('.otf')) {
                    const relPath = path.relative(baseDir, fullPath);
                    files.push({ name: item.name, rel: relPath, path: fullPath });
                }
            }
            return files;
        };
        const fontFiles = findFontFiles(dirPath, dirPath);
        if (fontFiles.length > 0) {
            const found = fontFiles[0];
            fontFile = found.name;
            downloadUrl = '/Fonts/' + fontDir + '/' + found.rel;
            fontName = found.name.replace(/\.(ttf|otf)$/i, '');
        }
    }

    res.render('engineInspectorStandalone', {
        fontFamily: family,
        fontName: fontName,
        downloadUrl: downloadUrl,
        fontFile: fontFile
    });
});

/*--------------Engine Inspector tool page-------------- */

router.get('/tools/typetest', (req, res) => {
    res.render('typetest', { page: { ...pages } })
})

router.get('/tools/engine-inspector', (req, res) => {
    let pag = {...pages}
    pag.engineInspectorPage = true
    res.render('engineInspectorTool', { page: pag })
});

/*--------------Timeline page (standalone, embeddable)-------------- */

router.get('/timeline', (req, res) => {
    res.render('timeline/timeline')
})

/*--------------Kingdom Showcase page (standalone, embeddable)-------------- */

router.get('/kingdom-showcase', (req, res) => {
    res.render('kingdom-showcase/kingdomShowcase')
})

/*--------------global error handler-------------- */

app.use((err, req, res, next) => {
    console.error('Unhandled error:', err.message);
    if (req.xhr || req.headers.accept?.includes('json')) {
        return res.status(500).json({ ok: false, error: err.message });
    }
    next();
});

process.on('uncaughtException', (err) => {
    console.error('Uncaught exception:', err.message);
});

process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection:', reason);
});

/*--------------app running--------------- */


app.listen(port, () => {
  console.log('server running at port ',port)
})
