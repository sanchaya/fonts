// Only explicitly licensed, hash-pinned upstream files may be mirrored.
// No runtime requests to user-supplied URLs; failed verification prevents publishing.
const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { catalogue } = require('../tulu/profile')
const dir = path.join(__dirname, '..', 'static', 'tulu-fonts')
async function prepare() {
  await fs.mkdir(dir, { recursive: true })
  for (const record of catalogue.filter(r=>r.hosted)) {
    const target = path.join(dir, record.id+'.ttf')
    const valid = b => b.length === record.bytes && crypto.createHash('sha256').update(b).digest('hex') === record.sha256
    const existing = await fs.readFile(target).catch(()=>null)
    if (existing && valid(existing)) continue
    const response = await fetch(record.asset_url, {redirect:'error', signal: AbortSignal.timeout(60000)})
    if (!response.ok) throw new Error('Upstream font unavailable: '+record.id)
    const bytes = Buffer.from(await response.arrayBuffer())
    if (!valid(bytes)) throw new Error('Font checksum mismatch: '+record.id)
    await fs.writeFile(target+'.tmp', bytes)
    await fs.rename(target+'.tmp', target)
    console.log('Verified '+record.id)
  }
}
if (require.main === module) prepare().catch(e=>{ console.error(e); process.exitCode=1 })
module.exports = { prepare }
