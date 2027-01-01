const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ejs = require('ejs')
const {catalogue, characters, fixtures, report, getRecord, vowels, consonants, signs} = require('../tulu/profile')
const root = path.join(__dirname,'..')
test('catalogue has 14 distinct audited versions and nine families',()=>{
  assert.equal(catalogue.length,14)
  assert.equal(new Set(catalogue.map(r=>r.catalog_family)).size,9)
  assert.equal(new Set(catalogue.map(r=>r.sha256)).size,14)
  assert.equal(catalogue.filter(r=>r.hosted).length,2)
  for(const r of catalogue.filter(r=>r.hosted)) {
    assert.match(r.license_status,/OFL-1.1/)
    assert.match(r.asset_url,/be241ec0735e019d500b7d812664218a4ec0879b/)
    assert.match(r.sha256,/^[a-f0-9]{64}$/)
    const file=path.join(root,'static','tulu-fonts',r.id+'.ttf')
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),r.sha256)
  }
})
test('Unicode coverage excludes unassigned proposal codepoints and legacy grades',()=>{
  assert.equal(characters.length,80)
  for(const r of catalogue){
    const qa=report(r)
    if(qa.native){assert.equal(qa.coverage.filter(c=>c.covered).length,qa.mapped);assert.equal(qa.mapped+qa.missing.length,80);assert.equal(qa.coverage.length,80)}
    else {assert.equal(qa.mapped,null);assert.deepEqual(qa.coverage,[])}
  }
  const qa=report(getRecord('mallige-unicode-v2'))
  assert.equal(qa.mapped,78);assert.equal(qa.unassigned.length,8)
  assert.equal(report(getRecord('baravu-unicode')).mapped,80)
})
test('fixtures use assigned Tulu code points; conjoiner is not virama',()=>{
  const cps=new Set(characters.map(c=>c.cp))
  for(const f of fixtures)for(const char of f.text)assert.ok(char===' '||cps.has(char.codePointAt(0)))
  assert.ok(fixtures.find(f=>f.id==='conjuncts').text.includes(String.fromCodePoint(0x113d0)))
  assert.ok(!fixtures.find(f=>f.id==='conjuncts').text.includes(String.fromCodePoint(0x113ce)))
})
test('catalogue renders licensed previews and detail pages do not pretend to render legacy files',async()=>{
  const page={tuluPage:true}
  const records=catalogue.map(r=>({...r,preview:r.hosted?'/tulu-fonts/'+r.id+'.ttf':null}))
  const html=await ejs.renderFile(path.join(root,'views/tulu/catalog.ejs'),{page,records,fixtures})
  assert.match(html,/9 families · 14 versions/);assert.match(html,/Native Unicode/);assert.match(html,/mallige-unicode-v2.ttf/)
  for(const id of ['mallige-unicode-v2','tulu-lipi','baravu-unicode']){
    const record=records.find(r=>r.id===id)
    const detail=await ejs.renderFile(path.join(root,'views/tulu/detail.ejs'),{page,record,qa:report(record),fixtures,vowels,consonants,signs})
    if(record.hosted){assert.match(detail,/78 \/ 80/);assert.match(detail,/Run shaping check/);assert.match(detail,/Syllabary/)}
    else {assert.match(detail,/Live rendering is unavailable/);assert.doesNotMatch(detail,/id="tulu-run"/)}
  }
})
