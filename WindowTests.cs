// Compiled only by test-window.py. The form owns an isolated WebView2 profile
// and an in-memory library. It never calls the desktop startup path.
using System;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;

partial class JohnBoard {
 // Keep the Windows Run key and installed profile completely outside this test.
 class TestStartupEntry:StartupEntry {
  readonly string path;
  public TestStartupEntry(string root){path=Path.Combine(root,"test-entry");}
  public override bool Enabled {
   get{return File.Exists(path);}
   set{if(value)File.WriteAllText(path,"enabled");else File.Delete(path);}
  }
 }
 async Task CheckPreferences(){
  var core=web.CoreWebView2;
  Check(startup.Checked&&checkAtStartup&&schedule.Interval==30000,"Default startup choices");
  Check(!HandlePreferenceCommand("preferences:startup:other"),"Unknown preference command");
  await core.ExecuteScriptAsync("el('settings').click()");
  await WaitJS("!el('settingsBackdrop').hidden && el('startWithWindows').ariaChecked==='true' && el('checkAtStartup').ariaChecked==='true'");
  await core.ExecuteScriptAsync("el('startWithWindows').click()");
  await WaitJS("el('startWithWindows').ariaChecked==='false'");
  Check(!startup.Checked&&!startupEntry.Enabled&&File.ReadAllText(startupFile)=="off","Settings to tray");
  using(File.Open(startupFile,FileMode.Open,FileAccess.Read,FileShare.None)){
   await core.ExecuteScriptAsync("el('startWithWindows').click()");
   await WaitJS("el('preferenceStatus').classList.contains('error') && el('startWithWindows').ariaChecked==='false'");
   Check(!startupEntry.Enabled&&!startup.Checked,"Failed save left startup enabled");
  }
  Check(File.ReadAllText(startupFile)=="off","Failed save changed startup file");
  startup.PerformClick();
  await WaitJS("el('startWithWindows').ariaChecked==='true'");
  Check(startup.Checked&&startupEntry.Enabled&&File.ReadAllText(startupFile)=="on","Tray to settings");
  HideToTray();
  startup.PerformClick();
  ClickTray();
  await WaitJS("!document.hidden && el('startWithWindows').ariaChecked==='false'");
  await core.ExecuteScriptAsync("el('checkAtStartup').click()");
  await WaitJS("el('checkAtStartup').ariaChecked==='false'");
  Check(!checkAtStartup&&File.ReadAllText(updateCheckFile)=="off","Save startup check");
  using(File.Open(updateCheckFile,FileMode.Open,FileAccess.Read,FileShare.None)){
   await core.ExecuteScriptAsync("el('checkAtStartup').click()");
   await WaitJS("el('preferenceStatus').classList.contains('error') && el('checkAtStartup').ariaChecked==='false'");
   Check(!checkAtStartup,"A rejected write changed the schedule");
  }
  Check(File.ReadAllText(updateCheckFile)=="off","Failed save changed update file");
  schedule.Start();CheckAtStartup();
  Check(!schedule.Enabled&&updateRequest==null,"Skip the startup check when disabled");
  await core.ExecuteScriptAsync("el('done').click()");
  await WaitJS("!document.querySelector('main').inert && el('settings')===document.activeElement");
 }
 void CheckRestart(){
  Check(!startup.Checked&&!startupEntry.Enabled&&!checkAtStartup,"Restart with both switches off");
  schedule.Start();CheckAtStartup();
  Check(!schedule.Enabled&&updateRequest==null,"Disabled check after restart");
  SetStartup(true);
  SetUpdateCheck(true);
  Check(startupEntry.Enabled&&File.ReadAllText(updateCheckFile)=="on","Re-enable both switches");
  // A Windows entry removed separately should stay removed on the next launch.
  startupEntry.Enabled=false;
  LoadPreferences(false);
  Check(!startup.Checked&&!startupEntry.Enabled,"Overrode external removal");
  Console.WriteLine("Saved startup choices, one-time check and Windows entry reconciliation passed.");
 }
 class TestUpdater:DesktopUpdater {
  internal int checks,downloads,restarts;
  internal bool holdReview,failReview,holdDownload;
  internal string page;
  public override Updates.Offer Review(CancellationToken token){
   checks++;
   if(holdReview)token.WaitHandle.WaitOne(4000);
   token.ThrowIfCancellationRequested();
   if(failReview)throw new IOException();
   return new Updates.Offer("9.1.0","Changes | highlights\nA <test> & another line.",Updates.Current);
  }
  public override string Download(Updates.Offer release,Action<string> progress,CancellationToken token){
   downloads++;
   Check(release.Number=="9.1.0","Wrong version");
   progress("downloading");
   if(holdDownload)token.WaitHandle.WaitOne(4000);
   token.ThrowIfCancellationRequested();
   progress("verifying");
   return "fixture";
  }
  public override void OpenPage(string url){page=url;}
  public override void Restart(string folder){
   Check(folder=="fixture","Unexpected update folder");
   restarts++;
   // Exercise recovery without starting a live copy or ending the test form.
   throw new IOException();
  }
 }
 async Task CheckOffer(){
  var test=new TestUpdater();
  updater=test;
  var core=web.CoreWebView2;
  await core.ExecuteScriptAsync("el('privacyPolicy').click()");
  for(int i=0;i<50&&test.page==null;i++)await Task.Delay(20);
  Check(test.page=="https://github.com/Kesslur/JohnBoard/blob/main/PRIVACY.md","Wrong privacy policy URL");
  test.page=null;
  await core.ExecuteScriptAsync("const fake=el('privacyPolicy').cloneNode(true);fake.href+='?other';fake.click()");
  await Task.Delay(150);
  Check(test.page==null,"Unexpected external link");
  Console.WriteLine("Windows privacy link and exact URL check passed.");
  Check(schedule.Interval==30000,"Startup delay");
  SetUpdateCheck(true);
  HideToTray();
  schedule.Start();CheckAtStartup();
  for(int i=0;i<80&&offer==null;i++)await Task.Delay(25);
  Check(background&&!schedule.Enabled&&test.checks==1&&offer!=null&&test.downloads==0,"Metadata only while hidden");
  ClickTray();
  await WaitJS("!el('updateDock').hidden && el('updateNotes').textContent.includes('Changes | highlights')");
  Check(!HandleUpdateCommand("updates:unrecognized"),"Unknown update command");
  HandleUpdateCommand("updates:install:9.1.1");
  Check(test.downloads==0&&offer!=null,"Stale offer click");
  await core.ExecuteScriptAsync("el('fullReleaseNotes').click()");
  for(int i=0;i<50&&test.page==null;i++)await Task.Delay(20);
  Check(test.page=="https://github.com/Kesslur/JohnBoard-Desktop/releases/tag/v9.1.0","Wrong GitHub notes URL");
  await core.ExecuteScriptAsync("el('updateLater').click()");
  await WaitJS("el('updateDock').hidden");
  HandleUpdateCommand("updates:install:9.1.0");CheckAtStartup();
  Check(test.checks==1&&test.downloads==0&&offer==null&&updateRequest==null,"Later must not download or recheck");
  test.failReview=true;
  CheckUpdates(false);
  for(int i=0;i<80&&updateRequest!=null;i++)await Task.Delay(25);
  Check(updateState=="idle","Silent failed startup check");
  test.failReview=false;
  test.holdReview=true;
  CheckUpdates(false);
  SetUpdateCheck(false);
  await WaitJS("el('updates').dataset.state==='idle' && el('checkAtStartup').ariaChecked==='false'");
  Check(offer==null&&updateRequest==null,"Disable check while running");
  test.holdReview=false;
  schedule.Start();
  await core.ExecuteScriptAsync("el('settings').click();el('checkUpdates').click()");
  await WaitJS("!el('updateDock').hidden&&!el('preferences').hidden");
  Check(!schedule.Enabled&&test.downloads==0,"Manual check replaces startup");
  test.holdDownload=true;
  await core.ExecuteScriptAsync("el('installUpdate').click()");
  await WaitJS("el('updates').dataset.state==='downloading'&&el('updateDock').hidden");
  await core.ExecuteScriptAsync("el('checkUpdates').click()");
  await WaitJS("el('updates').dataset.state==='canceled'");
  Check(test.restarts==0&&test.downloads==1,"Canceled download");
  test.holdDownload=false;
  await core.ExecuteScriptAsync("el('checkUpdates').click()");
  await WaitJS("!el('updateDock').hidden");
  await core.ExecuteScriptAsync("el('installUpdate').click()");
  await WaitJS("el('updates').dataset.state==='restartFailed'");
  Check(test.restarts==1&&test.downloads==2,"Restart handoff");
  await core.ExecuteScriptAsync("el('done').click()");
  await WaitJS("el('preferences').hidden");
  Console.WriteLine("Windows offer, tray restore, notes, Later, cancellation and restart handoff passed.");
 }
 // The very first test window stays out of the way. On restore use the same
 // Show() behavior as the released app. SW_SHOWNOACTIVATE restores minimized
 // windows implicitly, masking a window left at the minimized coordinates.
 protected override bool ShowWithoutActivation { get {return !frameReady;} }
 static void Check(bool valid,string test){if(!valid)throw new Exception(test);}
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window,out NativeRect rect);
 void CheckRestored(Rectangle expected,string step){
  NativeRect r;
  Check(GetWindowRect(Handle,out r),"Window rectangle");
  var actual=Rectangle.FromLTRB(r.Left,r.Top,r.Right,r.Bottom);
  Check(!IsIconic(Handle)&&IsWindowVisible(Handle)&&Visible&&!background,step+" still minimized or hidden");
  Check(actual==expected&&Bounds==expected,step+" expected "+expected+" native "+actual+" WinForms "+Bounds);
  Check(web.Visible&&!web.CoreWebView2.IsSuspended&&IsWindowVisible(web.Handle),step+" WebView hidden");
 }
 void ClickTray(int clicks=1,MouseButtons button=MouseButtons.Left){
  // Exercise the actual NotifyIcon event wiring without clicking Explorer
  // or the copy of JohnBoard running on the user's desktop.
  var flags=System.Reflection.BindingFlags.Instance|System.Reflection.BindingFlags.NonPublic;
  var fire=typeof(NotifyIcon).GetMethod(clicks==1?"OnMouseClick":"OnMouseDoubleClick",flags);
  fire.Invoke(tray,new object[]{new MouseEventArgs(button,clicks,0,0,0)});
 }
 async Task CheckTray(){
  var core=web.CoreWebView2;
  var normal=Bounds;
  int idle=0;
  core.WebMessageReceived+=(o,e)=>{if(e.TryGetWebMessageAsString()=="idle")idle++;};
  await core.ExecuteScriptAsync("document.getElementById('query').value='Native'");
  foreach(var id in new[]{"minimize","closeWindow"}){
   int before=idle;
   await core.ExecuteScriptAsync("document.getElementById('"+id+"').click()");
   for(int i=0;Visible&&i<40;i++)await Task.Delay(50);
   Check(!Visible&&background&&!quitting&&!web.IsDisposed,"Tray "+id);
   Check(!IsIconic(Handle)&&!IsWindowVisible(Handle)&&Bounds==normal,"Hidden without minimizing "+id);
   // Leave the window in the tray long enough for the idle handshake.
   for(int i=0;!core.IsSuspended&&i<90;i++)await Task.Delay(50);
   Check(idle>before,"WebView did not request suspension");
   Console.WriteLine("Idle "+id+" suspended "+core.IsSuspended);
   ClickTray(1,MouseButtons.Right);
   Check(!Visible,"Right-click must not open the app");
   if(id=="minimize")ClickTray();
   else tray.ContextMenuStrip.Items[0].PerformClick();
   CheckRestored(normal,id);
   await WaitJS("!document.hidden && document.getElementById('query').value==='Native'");
   Check(WindowState==FormWindowState.Normal,"Resume from tray");
   CheckEdges();
   CheckFramePainting();
  }
  // A Windows system command and direct native minimization are distinct
  // paths. Exercise both at normal size and maximized.
  foreach(bool full in new[]{false,true}){
   if(full)HandleWindowCommand("window:maximize");
   var expected=Bounds;
   var minimize=Message.Create(Handle,WM_SYSCOMMAND,(IntPtr)(SC_MINIMIZE|2),IntPtr.Zero);
   WndProc(ref minimize);
   Check(background&&!Visible&&!IsIconic(Handle),"System minimize");
   ClickTray();ClickTray(2);
   CheckRestored(expected,"Double-click");
   const int SW_MINIMIZE=6;
   ShowWindow(Handle,SW_MINIMIZE);
   Check(background&&!Visible&&IsIconic(Handle),"Native minimize");
   RestoreWindow();
   CheckRestored(expected,"Native restore");
   Check(IsZoomed(Handle)==full,"Keep maximized state");
   await WaitJS("!document.hidden && document.getElementById('query').value==='Native'");
   if(full)HandleWindowCommand("window:maximize");
   CheckRestored(normal,"Normal size after tray");
  }
  for(int i=0;i<6;i++){
   HandleWindowCommand("window:minimize");
   ClickTray();
   CheckRestored(normal,"Repeated tray restore");
  }
  Check(File.ReadAllText(sizeFile).Trim()=="720 600 normal","Remember normal window size");
  // Simulate a monitor being removed without changing any display settings.
  HideToTray();
  Location=new Point(SystemInformation.VirtualScreen.Right+300,normal.Top);
  Check(!SystemInformation.VirtualScreen.IntersectsWith(Bounds),"Off-screen fixture");
  tray.ContextMenuStrip.Items[0].PerformClick();
  Check(Screen.FromHandle(Handle).WorkingArea.Contains(Bounds),"Restore on a connected screen");
  await WaitJS("!document.hidden && document.getElementById('query').value==='Native'");
 }
 [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr handle);
 [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr handle,IntPtr dc);
 [DllImport("gdi32.dll")] static extern int GetPixel(IntPtr dc,int x,int y);
 void CheckFrameColor(string step){
  // Read only the isolated test form's painted margin, outside WebView2.
  var dc=GetDC(Handle);
  try{
   int w=ClientSize.Width,h=ClientSize.Height;
   for(int i=0;i<Padding.Left;i++){
    foreach(Point p in new[]{new Point(i,h/2),new Point(w-1-i,h/2),new Point(w/2,i),new Point(w/2,h-1-i)}){
     int pixel=GetPixel(dc,p.X,p.Y);
     var color=ColorTranslator.FromWin32(pixel);
     Check(pixel!=-1&&color.R<70&&color.G<70&&color.B<80,"Unexpected frame at "+p+" after "+step+": "+color);
    }
   }
  }finally{ReleaseDC(Handle,dc);}
 }
 void CheckFramePainting(){
  Invalidate();Update();
  CheckFrameColor("initial paint");
  foreach(int active in new[]{0,1,0,1}){
   var activation=Message.Create(Handle,WM_NCACTIVATE,(IntPtr)active,IntPtr.Zero);
   WndProc(ref activation);
   Check(activation.Result!=IntPtr.Zero,"Non-client activation");
   CheckFrameColor("activation "+active);
   var paint=Message.Create(Handle,WM_NCPAINT,(IntPtr)1,IntPtr.Zero);
   WndProc(ref paint);
   CheckFrameColor("non-client paint");
  }
 }
 async Task CheckDrop(){
  var core=web.CoreWebView2;
  Check(web.AllowExternalDrop,"External file drops enabled");
  string file=Path.Combine(root,"Native drop.wav").Replace('\\','/');
  string point=await core.ExecuteScriptAsync(@"(()=>{
    const button=document.getElementById('add');
    button.scrollIntoView({block:'center'});
    const r=button.getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2};
  })()");
  foreach(var phase in new[]{"dragEnter","dragOver","drop"}){
   string payload=point.TrimEnd('}')+",\"type\":\""+phase+"\",\"data\":{\"items\":[],\"files\":[\""+file+"\"],\"dragOperationsMask\":1}}";
   await core.CallDevToolsProtocolMethodAsync("Input.dispatchDragEvent",payload);
   if(phase=="dragOver")await WaitJS("document.getElementById('add').classList.contains('dragging')");
  }
  await WaitJS("!importJob && document.querySelector('article .clip b')?.textContent==='Native drop' && !dlg.open");
  await core.ExecuteScriptAsync("document.querySelector('article .more').click(); el('newTag').click(); el('tags').value='Arcade'; el('submit').click()");
  await WaitJS("!dlg.open && document.querySelector('article small').textContent.includes('Arcade')");
  await core.ExecuteScriptAsync("document.getElementById('add').click()");
  await WaitJS("dlg.open && el('files').multiple && el('tagEntry').hidden && el('tagChoices').textContent==='Arcade'");
  await core.ExecuteScriptAsync("el('tagChoices').firstElementChild.click()");
  await WaitJS("dlg.open && el('tagEntry').hidden && el('tagChoices').firstElementChild.getAttribute('aria-pressed')==='true'");
  await core.ExecuteScriptAsync("document.getElementById('cancel').click()");
 }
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
  CheckFramePainting();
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
  var maximized=Bounds;
  HandleWindowCommand("window:minimize");
  Check(background&&!Visible,"Hide maximized window");
  ClickTray();
  CheckRestored(maximized,"Maximized tray");
  await WaitJS("!document.hidden && dlg.open");
  Check(WindowState==FormWindowState.Maximized&&Visible,"Restore maximized window");
  WndProc(ref twice);
  await WaitJS("document.getElementById('maximize').title==='Maximize'");
  Check(WindowState==FormWindowState.Normal&&Bounds==initial,"Restore after tray");
  CheckFramePainting();
  await core.ExecuteScriptAsync("document.getElementById('cancel').click()");
  await WaitJS("!document.querySelector('main').inert");
  await CheckPreferences();
  await CheckOffer();
  await CheckDrop();
  Size=new Size(Pixels(720),Pixels(600));
  await WaitJS("innerWidth<720 && innerWidth>=708 && document.documentElement.scrollWidth<=innerWidth");
  await Task.Delay(180);
  if(snapshot.Length>0)using(var f=File.Create(snapshot))await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
  Check(!HandleWindowCommand("window:unknown"),"Unexpected frame command");
  await CheckTray();
  Console.WriteLine("Native window passed at "+dpi+" DPI. Dark frame, file drop, picker, edges, activation, tray, native minimize, maximize and monitor recovery.");
 }
 internal static void RunTest(string[] args){
  Application.EnableVisualStyles();
  using(var form=new JohnBoard(args[0],new TestStartupEntry(args[0]))){
   form.schedule.Stop();
   form.tray.Visible=false;
   form.LoadPreferences(false);
   if(args[1]=="--restart"){
    try{form.CheckRestart();}finally{form.Quit();}
    return;
   }
   Check(form.schedule.Interval==StartupDelay,"Startup interval");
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
