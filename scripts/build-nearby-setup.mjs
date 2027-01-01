import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {zipSync} from 'fflate';
import {releaseExecutable,verifyRelease,probeRecoveryHost,hash} from './mdbx2-host-build.mjs';

// Package an existing executable; never trigger a native rebuild from UI builds.
const output=resolve(process.env.MONICA_BUILD_OUT_DIR || 'dist','nearby-helper');await mkdir(output,{recursive:true});
const executable=releaseExecutable();
let available=process.platform==='win32' && process.arch==='x64';
try{await access(executable);}catch(error){if(process.env.MONICA_WIFI_HOST_EXECUTABLE)throw error;available=false;}
if(available){
  const {binary,record}=await verifyRelease(executable);
  const probe=resolve(process.env.MONICA_HOST_PROBE_ROOT || '.artifacts/nearby-helper-probe');await mkdir(probe,{recursive:true});
  const hello=await probeRecoveryHost(executable,probe);
  const sha256=createHash('sha256').update(binary).digest('hex');
  const metadata=JSON.stringify({platform:'windows-x64',nearbyTransportVersion:2,nearbyWebRtcVersion:1,localRecoveryVersion:1,sha256,bytes:binary.length,
    hostVersion:hello.hostVersion,mdbxFormatVersion:hello.mdbxFormatVersion,coreRevision:hello.mdbxCoreRevision,
    sourceInventorySha256:hash(JSON.stringify(record.sources))},null,2);
  const files={
    'monica-mdbx2-host.exe':binary,
    'install-wifi.ps1':await readFile('native/mdbx2-host/install-wifi.ps1'),
    'WIFI-HELPER.json':Buffer.from(metadata),
    'LICENSE':await readFile('LICENSE'),
    'README.txt':Buffer.from('Monica Wi-Fi communication component (Windows x64).\r\nExtract this ZIP, open PowerShell in the extracted folder, and run the command shown by Monica Wi-Fi settings.\r\nThe installer checks the executable checksum and registers only the selected browser and exact extension IDs for the current user. It does not enroll Windows Hello or access vault records.\r\nSource: https://github.com/Monica-Pass/Monica-for-Extension/tree/main/native/mdbx2-host\r\n')
  };
  const date=new Date(1980,0,1);await writeFile(resolve(output,'monica-wifi-windows-x64.zip'),zipSync(Object.fromEntries(Object.entries(files).map(([name,data])=>[name,[data,{mtime:date}]])),{level:6}));
  console.log('Bundled Windows Wi-Fi setup; capability handshake passed; SHA256 '+sha256);
}
await writeFile(resolve(output,'availability.json'),JSON.stringify({windowsX64:available}));
