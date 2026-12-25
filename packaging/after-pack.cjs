const { execFileSync } = require('node:child_process')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const { mkdtempSync, readFileSync, rmSync, copyFileSync } = require('node:fs')
const { tmpdir } = require('node:os')

function bundleSparkle(appOutDir) {
  const contents = join(appOutDir,'Codex Closure Pet.app','Contents')
  const resources = join(contents,'Resources')
  const frameworks = join(contents,'Frameworks')
  const temp = mkdtempSync(join(tmpdir(),'pet-sparkle-'))
  const archive = join(temp,'Sparkle.tar.xz')
  try {
    execFileSync('/usr/bin/curl', ['--proto','=https','--proto-redir','=https','-fsSL','--retry','3',
      'https://github.com/sparkle-project/Sparkle/releases/download/2.11.1/Sparkle-2.11.1.tar.xz','-o',archive])
    const digest = createHash('sha256').update(readFileSync(archive)).digest('hex')
    if (digest !== 'd1ab0b72bb04127d1bc3c530a65521a69399149c772d18937e4b5a18a73ade98') throw new Error('Sparkle checksum mismatch')
    execFileSync('/usr/bin/tar',['-xJf',archive,'-C',temp])
    execFileSync('/usr/bin/ditto',[join(temp,'Sparkle.framework'),join(frameworks,'Sparkle.framework')])
    copyFileSync(join(temp,'LICENSE'),join(resources,'Sparkle-LICENSE.txt'))
    const {sparkle} = JSON.parse(readFileSync('build/update-keys.json','utf8'))
    if (sparkle) execFileSync('/usr/libexec/PlistBuddy',['-c','Add :SUPublicEDKey string '+sparkle,join(contents,'Info.plist')])
    execFileSync('/usr/bin/xcrun',['clang','-arch','arm64','-mmacosx-version-min=13.0','-fobjc-arc',
      '-framework','Cocoa','-F',frameworks,'-framework','Sparkle','-Wl,-rpath,@executable_path/../Frameworks',
      join(__dirname,'PetUpdate.m'),'-o',join(resources,'PetUpdate')],{stdio:'inherit'})
  } finally { rmSync(temp,{recursive:true,force:true}) }
}

module.exports = async ({electronPlatformName, appOutDir}) => {
  if (electronPlatformName === 'darwin') bundleSparkle(appOutDir)
  if (electronPlatformName === 'win32') {
    const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
    const output = join(appOutDir, 'resources', 'Update.exe')
    execFileSync(compiler, ['/nologo', '/platform:x64', '/target:exe', '/out:' + output,
      join(__dirname, 'Update.cs')], {stdio:'inherit', windowsHide:true})
  }
}
