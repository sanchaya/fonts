const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { catalogue, getRecord, report, fixtures, vowels, consonants, signs } = require('./profile')
const exec = promisify(execFile)
const root = path.join(__dirname,'..')
const asset = record => path.join(root,'static','tulu-fonts',record.id+'.ttf')
const available = record => record.hosted && fs.existsSync(asset(record))
const info = record => ({...record, preview: available(record) ? '/tulu-fonts/'+record.id+'.ttf' : null})
module.exports = function registerTulu(router, pages, rateLimit) {
  const page = {...pages,tuluPage:true}
  router.get('/tulu', (req,res)=> {
    res.locals.social = {title:'Tulu–Tigalari fonts | Fonts Sanchaya',description:'Discover Tulu Unicode and legacy fonts, compare and inspect character coverage and shaping.',url:'https://fonts.sanchaya.net/tulu'}
    res.render('tulu/catalog',{page,records:catalogue.map(info), fixtures})
  })
  router.get('/tulu/font/:id',(req,res)=>{
    const record = getRecord(req.params.id)
    if (!record) return res.status(404).send('Tulu font version not found.')
    res.locals.social={title:record.catalog_family+' '+record.release_label+' — Tulu fonts | Fonts Sanchaya',description:'Font metadata, license, Unicode coverage and OpenType details.',url:'https://fonts.sanchaya.net/tulu/font/'+record.id}
    res.render('tulu/detail',{page,record:info(record),qa:report(record),fixtures,vowels,consonants,signs})
  })
  router.get('/api/tulu/qa/:id',(req,res)=>{
    const record=getRecord(req.params.id)
    if (!record) return res.status(404).json({ok:false,error:'Unknown font version'})
    res.json({ok:true,record:info(record),qa:report(record)})
  })
  // Same local HarfBuzz+FreeType renderer used by the Kannada Engine Inspector.
  // Only trusted, locally mirrored asset IDs may be rendered here.
  router.post('/api/tulu/render/:id',rateLimit(20),async(req,res)=>{
    const record=getRecord(req.params.id)
    if (!record || !available(record)) return res.status(404).json({ok:false,error:'No verified local font file for this version'})
    const text = req.body && req.body.text
    if (typeof text !== 'string' || !text.trim() || Array.from(text).length>160 || /[\x00-\x1f\x7f]/.test(text)) return res.status(400).json({ok:false,error:'Enter 1–160 characters on one line.'})
    // Fixed font, script and language; no externally supplied path or flags.
    const output=path.join(os.tmpdir(),'sanchaya-tulu-'+crypto.randomUUID()+'.png')
    try {
      const size = Math.min(96,Math.max(16,Number(req.body.size)||48))
      const result=await exec('python3',[path.join(root,'engine-inspector','bin','render-harfbuzz.py'),asset(record),text,output,String(Math.round(size)),'Tutg','tcy','{}'],{timeout:15000,maxBuffer:2*1024*1024})
      const shaped=JSON.parse(result.stdout)
      const missing=shaped.glyphs.filter(g=>g.glyph_id===0).length
      res.json({ok:true,missingGlyphs:missing,glyphs:shaped.glyphs,image:'data:image/png;base64,'+fs.readFileSync(output).toString('base64'),note:'Missing glyphs are an automated diagnostic; visual correctness requires review.'})
    } catch(e) {
      console.error('Tulu rendering unavailable:',e.message)
      res.status(503).json({ok:false,error:'HarfBuzz rendering is unavailable. Browser preview and metadata remain available.'})
    } finally { fs.rmSync(output,{force:true}) }
  })
}
