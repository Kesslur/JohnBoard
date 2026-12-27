"""Exercise JohnBoard's real Windows frame without the installed desktop or Discord profile."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import wave

origin = 'http://127.0.0.1:3924'
compiler = Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
with tempfile.TemporaryDirectory(prefix='JohnBoardFrame-') as tmp:
    root = Path(tmp)
    with wave.open(str(root/'Native drop.wav'), 'wb') as fixture:
        fixture.setparams((1, 2, 24000, 0, 'NONE', 'NONE'))
        fixture.writeframes(b'\x00\x00\x10\x00'*3000)
    libs = ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll']
    for lib in libs+['WebView2Loader.dll']:
        shutil.copy(lib, root/lib)
    test = root/'FrameTest.exe'
    subprocess.run([str(compiler), '/nologo', '/platform:x64', '/main:WindowTest', '/out:'+str(test),
                    '/win32manifest:Desktop.manifest', '/win32icon:public/JohnBoard.ico',
                    '/resource:release-public.xml,JohnBoard.ReleaseKey',
                    *['/reference:'+lib for lib in libs+['System.IO.Compression.dll','System.IO.Compression.FileSystem.dll']],
                    'Updates.cs', 'DesktopUpdates.cs', 'Desktop.cs', 'WindowFrame.cs', 'WindowTests.cs'], check=True)
    server = subprocess.Popen([str(Path('node.exe').resolve()), 'server.js'], stdout=subprocess.PIPE,
                              env=dict(os.environ, BASE_URL=origin, DB=':memory:', PORT='3924'))
    try:
        assert server.stdout.readline().decode().strip() == origin
        subprocess.run([str(test), tmp, origin+'/', os.environ.get('JB_FRAME_SNAPSHOT','')], check=True, timeout=35)
        subprocess.run([str(test), tmp, '--restart'], check=True, timeout=10)
    finally:
        server.terminate()
        server.wait()
        # WebView2 child processes release the temporary profile asynchronously.
        view = root/'TestView'
        assert view.resolve().parent == root.resolve() and view.name == 'TestView'
        for _ in range(40):
            if not view.exists():
                break
            try:
                shutil.rmtree(view)
                break
            except OSError:
                time.sleep(.15)
