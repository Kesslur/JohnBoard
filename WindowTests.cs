// Compiled only by test-window.py. The form owns an isolated WebView2 profile
// and an in-memory library. It never calls the desktop startup path.
using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;

partial class JohnBoard {
 protected override bool ShowWithoutActivation { get {return true;} }
 static void Check(bool valid,string test){if(!valid)throw new Exception(test);}
 async Task WaitJS(string script){
  for(int i=0;i<120;i++){
   if(await web.CoreWebView2.ExecuteScriptAsync("!!("+script+")")=="true")return;
   await Task.Delay(50);
  }
  throw new Exception("Timed out: "+script);
 }
 void CheckEdges(){
  int w=ClientSize.Width,h=ClientSize.Height;
  Check(ClientSize==Size,"Duplicate native frame");
  Check((GetWindowLong(Handle,-16)&0xF0000)==0xF0000,"Native resize, minimize, maximize and menu styles");
  Check(Padding.Left==Pixels(ResizeMargin)&&web.Left==Padding.Left,"Resize margin");
  int[] codes={13,12,14,10,1,11,16,15,17};
  int n=0;
  foreach(int y in new[]{1,h/2,h-2})foreach(int x in new[]{1,w/2,w-2}){
   Point screen=PointToScreen(new Point(x,y));
   var msg=Message.Create(Handle,WM_NCHITTEST,IntPtr.Zero,(IntPtr)((screen.X&65535)|(screen.Y<<16)));
   WndProc(ref msg);
   Check(msg.Result.ToInt32()==codes[n++],"Hit testing");
  }
 }
 async Task TestFrame(string origin,string snapshot){
  await AttachBrowser(origin,Path.Combine(root,"TestView"));
  var core=web.CoreWebView2;
  await WaitJS("document.querySelector('dialog[open]') && document.documentElement.classList.contains('desktop')");
  Check(core.Settings.IsNonClientRegionSupportEnabled,"WebView2 caption regions");
  await WaitJS("getComputedStyle(document.querySelector('.topbar')).getPropertyValue('app-region')==='drag'");
  await WaitJS("getComputedStyle(document.querySelector('#maximize')).getPropertyValue('app-region')==='no-drag'");
  await WaitJS("!document.getElementById('windowButtons').hidden && document.documentElement.classList.contains('prompt')");
  await WaitJS("Math.abs(devicePixelRatio*96-"+dpi+")<1");
  CheckEdges();
  var initial=Bounds;
  await core.ExecuteScriptAsync("document.getElementById('maximize').click()");
  await WaitJS("document.getElementById('maximize').title==='Restore down'");
  Check(WindowState==FormWindowState.Maximized&&Padding.Left==0,"Maximize");
  var visible=RectangleToScreen(ClientRectangle);
  Check(visible==Screen.FromHandle(Handle).WorkingArea,"Taskbar exclusion "+visible+" "+Screen.FromHandle(Handle).WorkingArea);
  await core.ExecuteScriptAsync("document.getElementById('maximize').click()");
  await WaitJS("document.getElementById('maximize').title==='Maximize'");
  Check(WindowState==FormWindowState.Normal&&Bounds==initial,"Restore bounds "+Bounds+" "+initial);
  CheckEdges();
  // The same native non-client message used by a WebView2 caption double-click.
  var twice=Message.Create(Handle,0x00A3,(IntPtr)2,IntPtr.Zero);
  WndProc(ref twice);
  await WaitJS("document.getElementById('maximize').title==='Restore down'");
  Check(WindowState==FormWindowState.Maximized,"Native caption double-click");
  HandleWindowCommand("window:minimize");
  Check(background&&!Visible,"Hide maximized window");
  RestoreWindow();
  await WaitJS("!document.hidden");
  Check(WindowState==FormWindowState.Maximized&&Visible,"Restore maximized window");
  WndProc(ref twice);
  await WaitJS("document.getElementById('maximize').title==='Maximize'");
  Check(WindowState==FormWindowState.Normal&&Bounds==initial,"Restore after tray");
  await core.ExecuteScriptAsync("document.getElementById('cancel').click()");
  await WaitJS("!document.querySelector('main').inert");
  Size=new Size(Pixels(720),Pixels(600));
  await WaitJS("innerWidth<720 && innerWidth>=708 && document.documentElement.scrollWidth<=innerWidth");
  await Task.Delay(180);
  if(snapshot.Length>0)using(var f=File.Create(snapshot))await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
  Check(!HandleWindowCommand("window:unknown"),"Unexpected frame command");
  foreach(var id in new[]{"minimize","closeWindow"}){
   await core.ExecuteScriptAsync("document.getElementById('"+id+"').click()");
   for(int i=0;Visible&&i<40;i++)await Task.Delay(50);
   Check(!Visible&&background&&!quitting&&!web.IsDisposed,"Tray "+id);
   RestoreWindow();
   await WaitJS("!document.hidden");
   Check(Visible&&!background&&WindowState==FormWindowState.Normal,"Resume from tray");
   CheckEdges();
  }
  Check(File.ReadAllText(sizeFile).Trim()=="720 600 normal","Remember normal window size");
  Console.WriteLine("Native window passed at "+dpi+" DPI. Single frame, drag regions, edges, taskbar, restore, saved size and tray commands.");
 }
 internal static void RunTest(string[] args){
  Application.EnableVisualStyles();
  using(var form=new JohnBoard(args[0])){
   form.schedule.Stop();
   form.tray.Visible=false;
   form.ShowInTaskbar=false;
   form.Opacity=0;
   form.Shown+=async delegate{
    try{await form.TestFrame(args[1],args[2]);}
    catch(Exception error){Console.Error.WriteLine(error);Environment.ExitCode=1;}
    finally{form.Quit();}
   };
   form.Show();Application.Run();
  }
 }
}
class WindowTest {
 [STAThread] static void Main(string[] args){JohnBoard.RunTest(args);}
}
