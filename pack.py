from pathlib import Path
import zipfile,tempfile,subprocess,os,urllib.request,json
files='JohnBoard.exe Microsoft.Web.WebView2.Core.dll Microsoft.Web.WebView2.WinForms.dll WebView2Loader.dll WebView2-LICENSE.txt node.exe NODE-LICENSE server.js identity.js update.js wire.js voice.js peers.js storage.js discord.json public node_modules package.json package-lock.json Desktop-README.md'.split()
out='JohnBoard-Windows.zip'
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=4) as z:
 for item in map(Path,files):
  for f in ([item] if item.is_file() else item.rglob('*')):
   if f.is_file():
    if f.name.lower().endswith(('.db','.sqlite','.pem','.key','.pfx','.p12','.dpapi','.db-wal','.db-shm')) or f.name.startswith('.env'):
     raise RuntimeError('Unexpected private file in release')
    z.write(f,'JohnBoard/'+('README.md' if f.name=='Desktop-README.md' else f.as_posix()))
with tempfile.TemporaryDirectory() as t,zipfile.ZipFile(out) as z:
 assert z.testzip() is None
 assert not any(n in z.namelist() for n in ['JohnBoard/operator.key','JohnBoard/host.js','JohnBoard/JohnBoardHost.exe'])
 with zipfile.ZipFile('JohnBoard-Host-Windows.zip') as host:
  assert 'JohnBoardHost/operator.key' not in host.namelist()
  cfg=json.loads(z.read('JohnBoard/discord.json'))
  assert set(cfg)=={'clientId','voiceKey'} and cfg==json.loads(host.read('JohnBoardHost/discord.json'))
 z.extractall(t)
 root=Path(t)/'JohnBoard'
 url='http://127.0.0.1:3918'
 p=subprocess.Popen([str(root/'node.exe'),'server.js'],cwd=root,stdout=subprocess.PIPE,env=dict(os.environ,PORT='3918',BASE_URL=url,DB=':memory:'))
 try:
  assert p.stdout.readline().decode().strip()==url
  assert len(json.load(urllib.request.urlopen(url+'/api/list'))['items'])==0
  assert b'JohnBoard' in urllib.request.urlopen(url).read()
  print('ZIP startup verified',Path(out).stat().st_size)
 finally:p.terminate();p.wait()

