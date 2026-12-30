import zipfile,os,json,subprocess,tempfile,re,sys
from pathlib import Path
out=Path("JohnBoard-Host-PRIVATE.zip")
cfg=json.loads(Path('discord.json').read_text('utf-8-sig'))
def write_runtime(z):
 if set(cfg)!={'clientId','voiceKey'} or not re.fullmatch('[0-9]{15,20}',cfg['clientId']) or not re.fullmatch('[0-9a-f]{64}',cfg['voiceKey']):
  raise RuntimeError('Expected only the public Discord ID and voice public key')
 z.writestr('JohnBoardHost/discord.json',json.dumps(cfg))
 for item in ['host.js','identity.js','update.js','wire.js','storage.js','node.exe','NODE-LICENSE','node_modules','JohnBoardHost.exe','HOST.md','package-lock.json','package.json']:
  path=Path(item)
  for f in ([path] if path.is_file() else path.rglob('*')):
   if not f.is_file():continue
   if f.name.lower().endswith(('.db','.sqlite','.pem','.key','.pfx','.p12','.dpapi','.db-wal','.db-shm')) or f.name.startswith('.env'):
    raise RuntimeError('Unexpected private file in release')
   z.write(f,'JohnBoardHost/'+f.as_posix())

if sys.argv[1:]==['--public-only']:
 # Recurring releases require no access to the operator's backup.
 target=Path('JohnBoard-Host-Windows.zip')
 tmp=target.with_suffix('.tmp')
 with zipfile.ZipFile(tmp,'w',zipfile.ZIP_DEFLATED,compresslevel=4) as z:write_runtime(z)
 with zipfile.ZipFile(tmp) as z,tempfile.TemporaryDirectory() as td:
  assert z.testzip() is None and 'JohnBoardHost/operator.key' not in z.namelist()
  z.extractall(td)
  root=Path(td)/'JohnBoardHost'
  subprocess.run([str(root/'node.exe'),'-e',"require('./host')"],cwd=root,check=True)
 tmp.replace(target)
 print('Keyless host release verified')
 sys.exit()
if sys.argv[1:]:raise SystemExit('Use --public-only for a release')
if out.exists():
 with zipfile.ZipFile(out) as old:seed=old.read('JohnBoardHost/operator.key')
else:
 if 'voiceKey' in cfg:raise RuntimeError('Restore matching private host ZIP first, or use the keyless update build')
 seed=os.urandom(32)
key=subprocess.check_output(['.\\node.exe','-e',"process.stdout.write(require('hyperdht').keyPair(require('fs').readFileSync(0)).publicKey.toString('hex'))"],input=seed).decode()
assert cfg.get('voiceKey',key)==key
cfg['voiceKey']=key
tmp=out.with_suffix('.tmp')
with zipfile.ZipFile(tmp,'w',zipfile.ZIP_DEFLATED,compresslevel=4) as z:
 z.writestr('JohnBoardHost/operator.key',seed)
 write_runtime(z)
with zipfile.ZipFile(tmp) as z:
 assert z.testzip() is None
 with tempfile.TemporaryDirectory() as td:
  z.extractall(td)
  root=Path(td)/'JohnBoardHost'
  subprocess.run([str(root/'node.exe'),'-e',"require('./host');require('node:assert').equal(require('hyperdht').keyPair(require('fs').readFileSync('operator.key')).publicKey.toString('hex'),require('./discord.json').voiceKey)"],cwd=root,check=True)
tmp.replace(out)
Path('discord.json').write_text(json.dumps(cfg))
print('Private host package verified')

with zipfile.ZipFile(out) as source,zipfile.ZipFile('JohnBoard-Host-Windows.zip','w',zipfile.ZIP_DEFLATED,compresslevel=4) as update:
 for name in source.namelist():
  if name!='JohnBoardHost/operator.key':
   item=source.read(name)
   assert seed not in item
   update.writestr(name,item)
with zipfile.ZipFile('JohnBoard-Host-Windows.zip') as update:
 assert update.testzip() is None
 assert 'JohnBoardHost/operator.key' not in update.namelist()
 print('Keyless host release verified')
