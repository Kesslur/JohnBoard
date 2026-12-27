using System;
using System.IO;
using System.Windows.Forms;
using System.Diagnostics;
using System.Threading;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

partial class JohnBoard:Form {
 const string RunKey=@"Software\Microsoft\Windows\CurrentVersion\Run";
 const int StartupDelay=30000,UpdateInterval=6*60*60*1000;
 readonly string root;
 readonly NotifyIcon tray=new NotifyIcon();
 readonly ToolStripMenuItem startup=new ToolStripMenuItem("Start with Windows");
 readonly StartupEntry startupEntry;
 readonly string startupFile,updateCheckFile;
 bool checkAtStartup=true;
 static readonly string Store=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"JohnBoard","updates");
 readonly ToolStripMenuItem check=new ToolStripMenuItem("Check for updates");
 readonly System.Windows.Forms.Timer schedule=new System.Windows.Forms.Timer();
 bool checking;
 string updateState="idle",readyVersion="";
 void SendDesktopMessage(string message){
  if(quitting||web==null||web.IsDisposed||background)return;
  try{
   if(web.CoreWebView2!=null)web.CoreWebView2.PostWebMessageAsString(message);
  }catch(InvalidOperationException){}
 }
 void SendUpdateState(){
  SendDesktopMessage("update|"+updateState+"|"+Updates.VersionText+"|"+readyVersion);
 }
 void SetUpdateState(string state){
  updateState=state;
  check.Enabled=!checking;
  check.Text=state=="ready"?"Restart to update":checking?"Checking for updates...":"Check for updates";
  SendUpdateState();
 }
 void ReportProgress(string phase){
  if(quitting||!IsHandleCreated)return;
  try{BeginInvoke(new Action(delegate{if(checking&&!quitting)SetUpdateState(phase);}));}
  catch(InvalidOperationException){}
 }
 async void CheckUpdates(bool manual){
  if(checking||quitting)return;
  checking=true;SetUpdateState("checking");
  string state="error",note=null;
  try{
   string readyPath=await System.Threading.Tasks.Task.Run(()=>Updates.Latest(Store,false)??Updates.Check(AppDomain.CurrentDomain.BaseDirectory,Store,false,Updates.Current,ReportProgress));
   if(quitting)return;
   if(readyPath==null){
    state="current";
    if(manual)note="You're up to date.";
   }else{
    readyVersion=new Version(Path.GetFileName(readyPath)).ToString(3);
    state="ready";
    note="Version "+readyVersion+" is verified and ready for the next launch.";
    if(manual&&MessageBox.Show(this,"Version "+readyVersion+" is ready. Restart JohnBoard now?\n\nChoose No to use it on your next launch.","JohnBoard update",MessageBoxButtons.YesNo,MessageBoxIcon.Information)==DialogResult.Yes){
     var start=new ProcessStartInfo(Path.Combine(readyPath,"JohnBoard.exe"),"--after-update "+Process.GetCurrentProcess().Id);
     start.UseShellExecute=false;
     Process.Start(start);Quit();return;
    }
   }
  }catch(Updates.RateLimited){state="limited";if(manual)note="GitHub is limiting requests. Try again later.";}
  catch(Updates.Unavailable){if(manual)note="The GitHub release is unavailable. Try again later.";}
  catch(InvalidDataException){state="invalid";if(manual)note="Update verification failed. Your installed version is unchanged.";}
  catch(Exception){if(manual)note="Update failed. Check your connection and try again.";}
  finally{
   checking=false;
   if(!quitting){
    SetUpdateState(state);
    if(note!=null&&(background||!ContainsFocus))tray.ShowBalloonTip(4500,"JohnBoard "+Updates.VersionText,note,ToolTipIcon.Info);
   }
  }
 }
 Process server;
 WebView2 web;
 bool quitting,loading,ready,background;
 FormWindowState previous=FormWindowState.Normal;
 [STAThread] static void Main(string[] args){
  Directory.SetCurrentDirectory(AppDomain.CurrentDomain.BaseDirectory);
  if(args.Length==2&&args[0]=="--after-update"){
   try{Process.GetProcessById(int.Parse(args[1])).WaitForExit(15000);}catch(ArgumentException){}
  }
  try{
   string next=Updates.Latest(Store,false);
   if(next!=null){
    Process.Start(new ProcessStartInfo(Path.Combine(next,"JohnBoard.exe"),Array.IndexOf(args,"--background")>=0?"--background":""){UseShellExecute=false});
    return;
   }
  }catch{}
  bool fresh,quiet=Array.IndexOf(args,"--background")>=0;
  using(var signal=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\JohnBoard.Open",out fresh)){
   if(!fresh){if(!quiet)signal.Set();return;}
   Application.EnableVisualStyles();
   using(var app=new JohnBoard()){
    var handle=app.Handle;
    var wait=ThreadPool.RegisterWaitForSingleObject(signal,delegate{
     try{app.BeginInvoke(new Action(app.RestoreWindow));}catch(InvalidOperationException){}
    },null,-1,false);
    app.BeginInvoke(new Action(delegate{app.Begin(quiet);}));
    Application.Run();
    wait.Unregister(null);
   }
  }
 }
 [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
 static extern int DwmSetWindowAttribute(IntPtr window,int attribute,ref int value,int size);
 protected override void OnHandleCreated(EventArgs e){
  base.OnHandleCreated(e);
  EnableNativeResize();
  if(SystemInformation.HighContrast)return;
  // Unsupported DWM attributes leave the native Windows theme in place.
  const int DarkMode=20,CornerPreference=33,CaptionColor=35,TextColor=36;
  int dark=1,square=1,caption=System.Drawing.ColorTranslator.ToWin32(BackColor),text=0x00FEF6F5;
  DwmSetWindowAttribute(Handle,DarkMode,ref dark,sizeof(int));
  DwmSetWindowAttribute(Handle,CornerPreference,ref square,sizeof(int));
  if(DwmSetWindowAttribute(Handle,CaptionColor,ref caption,sizeof(int))==0)
   DwmSetWindowAttribute(Handle,TextColor,ref text,sizeof(int));
 }
 JohnBoard(string dataDirectory=null,StartupEntry entry=null){
  root=dataDirectory??Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"JohnBoard");
  startupFile=Path.Combine(root,"startup.pref");
  updateCheckFile=Path.Combine(root,"check-at-startup.pref");
  startupEntry=entry??new StartupEntry();
  Icon=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);Text="JohnBoard";
  BackColor=System.Drawing.Color.FromArgb(16,17,23);
  Directory.CreateDirectory(root);
  ConfigureFrame();
  var menu=new ContextMenuStrip();
  menu.Opening+=delegate{RefreshStartup();};
  menu.Items.Add("Open JohnBoard",null,delegate{RestoreWindow();});
  startup.Click+=delegate{SetStartup(!startup.Checked);};
  menu.Items.Add(startup);
  menu.Items.Add("JohnBoard "+Updates.VersionText).Enabled=false;
  check.Click+=delegate{CheckUpdates(true);};
  menu.Items.Add(check);
  schedule.Interval=StartupDelay;
  schedule.Tick+=delegate{if(UpdateCheckDue())CheckUpdates(false);};
  menu.Items.Add("Quit JohnBoard",null,delegate{Quit();});
  tray.Text="JohnBoard";tray.Icon=Icon;
  tray.ContextMenuStrip=menu;
  tray.MouseClick+=TrayClick;
  tray.MouseDoubleClick+=TrayClick;
  tray.Visible=true;
  Resize+=delegate{
   if(WindowState==FormWindowState.Minimized)HideToTray();
   else {previous=WindowState;FrameChanged();}
  };
  FormClosing+=(o,e)=>{
   if(!quitting&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;HideToTray();}
   else Quit();
  };
 }
 // The tray and Settings use the same per-user Windows startup entry.
 class StartupEntry {
  public virtual bool Enabled {
   get{
    using(var key=Registry.CurrentUser.OpenSubKey(RunKey))
     return key!=null&&key.GetValue("JohnBoard")!=null;
   }
   set{
    using(var key=Registry.CurrentUser.CreateSubKey(RunKey)){
     if(key==null)throw new IOException();
     if(!value){key.DeleteValue("JohnBoard",false);return;}
     string command="\""+Application.ExecutablePath+"\" --background";
     if(!String.Equals(key.GetValue("JohnBoard") as string,command,StringComparison.OrdinalIgnoreCase))
      key.SetValue("JohnBoard",command,RegistryValueKind.String);
    }
   }
  }
 }
 void RefreshStartup(){
  try{startup.Checked=startupEntry.Enabled;startup.Enabled=true;}
  catch(Exception){startup.Enabled=false;}
 }
 static string OnOff(bool on){return on?"on":"off";}
 // Don't truncate an existing choice when a write fails.
 static void SaveChoice(string file,bool enabled){
  string temp=file+".tmp";
  try{
   File.WriteAllText(temp,OnOff(enabled));
   if(File.Exists(file))File.Replace(temp,file,null);
   else File.Move(temp,file);
  }finally{if(File.Exists(temp))File.Delete(temp);}
 }
 void SendPreferences(string error=""){
  RefreshStartup();
  string start=startup.Enabled?OnOff(startup.Checked):"unknown";
  SendDesktopMessage("preferences|"+start+"|"+OnOff(checkAtStartup)+"|"+error);
 }
 void SetStartup(bool enabled){
  try{
   bool previous=startupEntry.Enabled;
   startupEntry.Enabled=enabled;
   try{SaveChoice(startupFile,enabled);}
   catch{
    if(previous!=enabled)startupEntry.Enabled=previous;
    throw;
   }
   SendPreferences();
  }catch(Exception){
   SendPreferences("startup");
   if(background||web==null||!ContainsFocus)
    tray.ShowBalloonTip(4000,"JohnBoard","Could not save Start with Windows.",ToolTipIcon.Warning);
  }
 }
 void SetUpdateCheck(bool enabled){
  try{
   SaveChoice(updateCheckFile,enabled);
   checkAtStartup=enabled;
   SendPreferences();
  }catch(Exception){SendPreferences("updates");}
 }
 bool HandlePreferenceCommand(string msg){
  switch(msg){
   case "preferences:status":SendPreferences();return true;
   case "preferences:startup:on":SetStartup(true);return true;
   case "preferences:startup:off":SetStartup(false);return true;
   case "preferences:updates:on":SetUpdateCheck(true);return true;
   case "preferences:updates:off":SetUpdateCheck(false);return true;
   default:return false;
  }
 }
 bool UpdateCheckDue(){
  // Read the current choice at the first tick so changes during launch count.
  if(schedule.Interval!=StartupDelay)return true;
  schedule.Interval=UpdateInterval;
  return checkAtStartup;
 }
 void LoadPreferences(bool quiet){
  try{
   if(File.Exists(updateCheckFile))checkAtStartup=File.ReadAllText(updateCheckFile).Trim()!="off";
  }catch(IOException){checkAtStartup=false;}
  catch(UnauthorizedAccessException){checkAtStartup=false;}
  RefreshStartup();
  // Preserve a disabled entry across upgrades. Refresh the path only when
  // Windows still has the entry and the user launches a new copy.
  if(!File.Exists(startupFile)||(startup.Enabled&&startup.Checked&&!quiet)){
   SetStartup(true);
  }
 }
 void Begin(bool quiet){
  background=quiet;
  LoadPreferences(quiet);
  schedule.Start();
  if(!quiet)RestoreWindow();
  else if(File.Exists(Path.Combine(root,"sync.active")))LoadApp();
 }
 void Quit(){
  if(quitting)return;
  SaveWindowSize();
  quitting=true;schedule.Dispose();tray.Visible=false;tray.Dispose();
  if(web!=null)web.Dispose();
  if(server!=null&&!server.HasExited)server.Kill();
  Application.ExitThread();
 }
 void TrayClick(object sender,MouseEventArgs e){
  if(e.Button==MouseButtons.Left)RestoreWindow();
 }
 void HideToTray(){
  if(quitting)return;
  SaveWindowSize();
  background=true;
  // Let the page finish playback or an import before its idle message
  // requests suspension. WebView2 lowers memory use when it suspends.
  if(web!=null)web.Visible=false;
  Hide();
 }
 [System.Runtime.InteropServices.DllImport("user32.dll")]
 static extern bool ShowWindow(IntPtr window,int command);
 [System.Runtime.InteropServices.DllImport("user32.dll")]
 static extern bool IsIconic(IntPtr window);
 void RestoreWindow(){
  if(quitting)return;
  var target=previous;
  background=false;
  // Windows can still minimize the HWND directly (e.g. Show Desktop).
  // Setting WindowState while hidden only updates WinForms' saved state.
  // SW_SHOW leaves an iconic HWND minimized. Restore it before Show().
  const int SW_RESTORE=9;
  if(IsIconic(Handle))ShowWindow(Handle,SW_RESTORE);
  if(WindowState!=target)WindowState=target;
  if(!Visible)Show();
  EnsureOnScreen();
  BringToFront();
  Activate();
  if(web!=null){
   web.Visible=true;
   if(web.CoreWebView2!=null){
    web.CoreWebView2.Resume();SendUpdateState();SendPreferences();SendWindowState();
   }
  }
  LoadApp();
 }
 async void LoadApp(){
  if(loading||quitting||web!=null)return;
  loading=true;
  try{
   if(!ready){
    var start=new ProcessStartInfo(Path.GetFullPath("node.exe"),"server.js");
    start.EnvironmentVariables["DB"]=Path.Combine(root,"library.db");
    start.EnvironmentVariables["JB_DESKTOP"]="1";
    start.UseShellExecute=false;start.CreateNoWindow=true;start.RedirectStandardOutput=true;
    server=Process.Start(start);
    string first=await server.StandardOutput.ReadLineAsync();
    if(quitting)return;
    if(first!="http://localhost:3847")throw new Exception("Close any older Soundstack server using port 3847 and try again.");
    ready=true;
   }
   if(background)return;
   var legacy=Path.Combine(Path.GetDirectoryName(root),"Soundstack","WebView2");
   await AttachBrowser("http://localhost:3847/",Directory.Exists(legacy)?legacy:Path.Combine(root,"WebView2"));
  }catch(Exception e){
   if(!quitting){MessageBox.Show(e.Message,"JohnBoard");Quit();}
  }finally{loading=false;}
 }
 async System.Threading.Tasks.Task AttachBrowser(string url,string profile){
   web=new WebView2();
   web.AllowExternalDrop=true;
   web.DefaultBackgroundColor=BackColor;web.Dock=DockStyle.Fill;Controls.Add(web);
   var env=await CoreWebView2Environment.CreateAsync(null,profile,new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required"));
   if(quitting)return;
   await web.EnsureCoreWebView2Async(env);
   if(quitting)return;
   var core=web.CoreWebView2;
   EnableCaption(core);
   core.Settings.AreDefaultContextMenusEnabled=false;
   core.NewWindowRequested+=(o,e)=>{e.Handled=true;if(e.Uri.StartsWith("https://discord.com/oauth2/authorize?"))Process.Start(e.Uri);};
   core.NavigationStarting+=(o,e)=>{if(!e.Uri.StartsWith(url))e.Cancel=true;};
   core.WebMessageReceived+=async(o,e)=>{
    if(!e.Source.StartsWith(url))return;
    string msg;
    try{msg=e.TryGetWebMessageAsString();}catch(ArgumentException){return;}
    if(quitting||string.IsNullOrEmpty(msg)||HandleWindowCommand(msg)||HandlePreferenceCommand(msg))return;
    if(msg=="updates:status"){SendUpdateState();return;}
    if(msg=="updates:check"){CheckUpdates(true);return;}
    if(msg.StartsWith("https://discord.com/oauth2/authorize?"))Process.Start(msg);
    if(msg=="linked")RestoreWindow();
    if(msg=="idle"&&background&&!quitting){
     try{await core.TrySuspendAsync();if(!background&&!quitting)core.Resume();}catch(Exception){}
    }
   };
   core.Navigate(url);
   if(background)HideToTray();
 }
}

