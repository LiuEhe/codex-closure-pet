const { writeFileSync } = require('node:fs')

module.exports = async () => {
  const { publicKeys } = await import('../scripts/update-signing.mjs')
  writeFileSync('build/update-keys.json', JSON.stringify(publicKeys(process.env)))
}
