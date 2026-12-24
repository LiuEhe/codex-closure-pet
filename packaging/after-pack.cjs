const { execFileSync } = require('node:child_process')
const { join } = require('node:path')

module.exports = async ({electronPlatformName, appOutDir}) => {
  if (electronPlatformName === 'win32') {
    const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
    const output = join(appOutDir, 'resources', 'Update.exe')
    execFileSync(compiler, ['/nologo', '/platform:x64', '/target:exe', '/out:' + output,
      join(__dirname, 'Update.cs')], {stdio:'inherit', windowsHide:true})
  }
}
