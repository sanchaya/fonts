// Unicode 17.0, Tulu-Tigalari (Tutg). Keep modern orthography proposals separate.
// https://www.unicode.org/versions/Unicode17.0.0/core-spec/chapter-15/
const characters = require('./unicode17.json')
const catalogue = require('./catalog.json')
const cp = (...values) => String.fromCodePoint(...values)
const vowels = characters.filter(c => c.cp < 0x11392)
const consonants = characters.filter(c => c.cp >= 0x11392 && c.cp <= 0x113b5)
const signs = characters.filter(c => c.name.includes('VOWEL SIGN'))
const fixtures = [
  { id: 'vowels', label: 'Independent vowels', text: vowels.map(c => cp(c.cp)).join(' ') },
  { id: 'syllables', label: 'KA with dependent vowels', text: signs.map(c => cp(0x11392, c.cp)).join(' ') },
  { id: 'conjuncts', label: 'Conjoiner clusters', text: [cp(0x11392,0x113d0,0x11392),cp(0x11392,0x113d0,0x11393),cp(0x11392,0x113d0,0x113ac),cp(0x113a1,0x113d0,0x113a1)].join(' ') },
  { id: 'virama', label: 'Virama vs conjoiner vs looped virama', text: [0x113ce,0x113d0,0x113cf].map(c=>cp(0x11392,c,0x11392)).join(' ') },
  { id: 'repha', label: 'Repha and consonant', text: cp(0x113d1,0x11392)+' '+cp(0x113d1,0x113a1) },
  { id: 'split', label: 'Split vowels and canonical equivalents', text: [cp(0x11392,0x113c7),cp(0x11392,0x113c2,0x113b8),cp(0x11392,0x113c8),cp(0x11392,0x113c2,0x113c9)].join(' ') },
  { id: 'marks', label: 'Anusvara, visarga and Vedic marks', text: [0x113cc,0x113cd,0x113e1,0x113e2].map(c=>cp(0x11392,c)).join(' ') },
  { id: 'punctuation', label: 'Danda and double danda', text: cp(0x11392,0x113d4)+' '+cp(0x11392,0x113d5) },
]
const getRecord = id => catalogue.find(r => r.id === id)
function report(record) {
  const native = record.encoding === 'native_tulu_tigalari'
  const missing = new Set((record.missing_unicode17_assigned || []).map(c=>parseInt(c.codepoint.slice(2),16)))
  return {
    native, mapped: native ? record.unicode17_assigned_coverage : null,
    total: characters.length, missing: native ? characters.filter(c=>missing.has(c.cp)) : [],
    unassigned: record.unassigned_in_unicode17 || [],
    coverage: native ? characters.map(c=>({...c, covered: !missing.has(c.cp)})) : [],
    shaping: 'not_certified', source: 'Binary inspection, 2027-01-01', unicodeVersion: '17.0',
  }
}
module.exports = { characters, catalogue, vowels, consonants, signs, fixtures, getRecord, report }
