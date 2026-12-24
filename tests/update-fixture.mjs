import { createHash, generateKeyPairSync, sign } from 'node:crypto'

export function releaseFixture(version = '1.2.3', bytes = Buffer.alloc(1024,42)) {
  const {privateKey, publicKey} = generateKeyPairSync('ed25519')
  const key = publicKey.export({type:'spki',format:'der'}).toString('base64')
  const file = {name:'Codex-Closure-Pet-' + version + '-x64-Setup.exe', size:bytes.length,
    sha256:createHash('sha256').update(bytes).digest('hex')}
  const json = JSON.stringify({schema:1, version, files:{'win32-x64':file,
    'darwin-arm64':{...file,name:'Codex-Closure-Pet-' + version + '-mac-arm64.dmg',edSignature:sign(null,bytes,privateKey).toString('base64')}}})
  const signed = {json, signature:sign(null,Buffer.from(json),privateKey).toString('base64')}
  const {files} = JSON.parse(json)
  const release = {draft:false,prerelease:false,tag_name:'v'+version,assets:Object.values(files).map(f=>({...f,state:'uploaded'}))}
  const fetcher = async url => {
    if (url.endsWith('/latest')) return Response.json(release)
    if (url.endsWith('/update.json')) return new Response(json)
    if (url.endsWith('/update.json.sig')) return new Response(signed.signature)
    if (url.endsWith('.exe') || url.endsWith('.dmg')) return new Response(bytes)
    throw new Error('unexpected URL')
  }
  return {version, key, signed, file, release, fetcher, bytes}
}
