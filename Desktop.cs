using System;
using System.IO;
using System.Windows.Forms;
using System.Diagnostics;
using System.Threading;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

class JohnBoard:Form {
 const string RunKey=@"Software\Microsoft\Windows\CurrentVersion\Run";
 readonly string root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"JohnBoard");
 readonly NotifyIcon tray=new NotifyIcon();
 readonly ToolStripMenuItem startup=new ToolStripMenuItem("Start with Windows");
 static readonly string Store=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"JohnBoard","updates");
 readonly ToolStripMenuItem check=new ToolStripMenuItem("Check for updates");
 readonly System.Windows.Forms.Timer schedule=new System.Windows.Forms.Timer();
 bool checking;
 async void CheckUpdates(bool manual){
  if(checking||quitting)return;
  checking=true;check.Enabled=false;check.Text="Checking for updates...";
  string note=null;
  try{
   string readyPath=await System.Threading.Tasks.Task.Run(()=>Updates.Latest(Store,false)??Updates.Check(AppDomain.CurrentDomain.BaseDirectory,Store,false,Updates.Current));
   if(quitting)return;
   if(readyPath!=null){
    check.Text="Restart to update";
    note="A verified update will launch next time you open JohnBoard.";
    if(manual&&MessageBox.Show("Restart JohnBoard now to apply the verified update?","JohnBoard",MessageBoxButtons.YesNo)==DialogResult.Yes){
     var start=new ProcessStartInfo(Path.Combine(readyPath,"JohnBoard.exe"),"--after-update "+Process.GetCurrentProcess().Id);
     start.UseShellExecute=false;
     Process.Start(start);Quit();return;
    }
   }else if(manual)note="You have the latest version.";
  }catch(FileNotFoundException){if(manual)note="No public release is available yet.";}
  catch(Exception){if(manual)note="Could not verify an update. The installed version is unchanged.";}
  finally{
   checking=false;
   if(!quitting){
    if(check.Text!="Restart to update")check.Text="Check for updates";
    check.Enabled=true;
    if(note!=null)tray.ShowBalloonTip(4500,"JohnBoard "+Updates.VersionText,note,ToolTipIcon.Info);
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
 JohnBoard(){
  Icon=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);Text="JohnBoard";Width=1350;Height=875;MinimumSize=new System.Drawing.Size(780,540);
  StartPosition=FormStartPosition.CenterScreen;
  BackColor=System.Drawing.Color.FromArgb(16,16,21);
  Directory.CreateDirectory(root);
  var menu=new ContextMenuStrip();
  menu.Items.Add("Open JohnBoard",null,delegate{RestoreWindow();});
  startup.Click+=delegate{SetStartup(!startup.Checked);};
  menu.Items.Add(startup);
  menu.Items.Add("JohnBoard "+Updates.VersionText).Enabled=false;
  check.Click+=delegate{CheckUpdates(true);};
  menu.Items.Add(check);
  schedule.Interval=30000;
  schedule.Tick+=delegate{schedule.Interval=21600000;CheckUpdates(false);};
  schedule.Start();
  menu.Items.Add("Quit JohnBoard",null,delegate{Quit();});
  tray.Text="JohnBoard";tray.Icon=Icon;
  tray.ContextMenuStrip=menu;
  tray.MouseClick+=(o,e)=>{if(e.Button==MouseButtons.Left)RestoreWindow();};
  tray.Visible=true;
  Resize+=delegate{
   if(WindowState==FormWindowState.Minimized)Minimize();
   else previous=WindowState;
  };
  FormClosing+=(o,e)=>{
   if(!quitting&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;Minimize();}
   else Quit();
  };
 }
 void SetStartup(bool enabled){
  try{
   using(var key=Registry.CurrentUser.CreateSubKey(RunKey)){
    if(enabled)key.SetValue("JohnBoard","\""+Application.ExecutablePath+"\" --background");
    else key.DeleteValue("JohnBoard",false);
   }
   startup.Checked=enabled;
   File.WriteAllText(Path.Combine(root,"startup.pref"),enabled?"on":"off");
  }catch(Exception ex){tray.ShowBalloonTip(4000,"JohnBoard startup",ex.Message,ToolTipIcon.Warning);}
 }
 void Begin(bool quiet){
  background=quiet;
  var pref=Path.Combine(root,"startup.pref");
  if(!File.Exists(pref))SetStartup(true);
  else if(File.ReadAllText(pref)=="on"){
   using(var key=Registry.CurrentUser.OpenSubKey(RunKey)){
    startup.Checked=key!=null&&key.GetValue("JohnBoard")!=null;
   }
   if(startup.Checked&&!quiet)SetStartup(true);
  }
  if(!quiet)RestoreWindow();
  else if(File.Exists(Path.Combine(root,"sync.active")))LoadApp();
 }
 void Quit(){
  if(quitting)return;
  quitting=true;schedule.Dispose();tray.Visible=false;tray.Dispose();
  if(web!=null)web.Dispose();
  if(server!=null&&!server.HasExited)server.Kill();
  Application.ExitThread();
 }
 void Minimize(){
  background=true;Hide();
  if(web==null||web.CoreWebView2==null)return;
  web.Visible=false;
  try{web.CoreWebView2.MemoryUsageTargetLevel=CoreWebView2MemoryUsageTargetLevel.Low;}catch(NotImplementedException){}
 }
 [System.Runtime.InteropServices.DllImport("user32.dll")]
 static extern bool ShowWindow(IntPtr window,int command);
 void RestoreWindow(){
  if(quitting)return;
  background=false;WindowState=previous;Show();ShowWindow(Handle,previous==FormWindowState.Maximized?3:5);Activate();
  if(web!=null){
   web.Visible=true;
   if(web.CoreWebView2!=null){
    web.CoreWebView2.Resume();
    try{web.CoreWebView2.MemoryUsageTargetLevel=CoreWebView2MemoryUsageTargetLevel.Normal;}catch(NotImplementedException){}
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
   web=new WebView2();
   web.DefaultBackgroundColor=BackColor;web.Dock=DockStyle.Fill;Controls.Add(web);
   var legacy=Path.Combine(Path.GetDirectoryName(root),"Soundstack","WebView2");
   var env=await CoreWebView2Environment.CreateAsync(null,Directory.Exists(legacy)?legacy:Path.Combine(root,"WebView2"),new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required"));
   if(quitting)return;
   await web.EnsureCoreWebView2Async(env);
   if(quitting)return;
   var core=web.CoreWebView2;
   const string url="http://localhost:3847/";
   core.Settings.AreDefaultContextMenusEnabled=false;
   core.NewWindowRequested+=(o,e)=>{e.Handled=true;if(e.Uri.StartsWith("https://discord.com/oauth2/authorize?"))Process.Start(e.Uri);};
   core.NavigationStarting+=(o,e)=>{if(!e.Uri.StartsWith(url))e.Cancel=true;};
   core.WebMessageReceived+=async(o,e)=>{
    if(!e.Source.StartsWith(url))return;
    var msg=e.TryGetWebMessageAsString();
    if(msg.StartsWith("https://discord.com/oauth2/authorize?"))Process.Start(msg);
    if(msg=="linked")RestoreWindow();
    if(msg=="idle"&&background&&!quitting){
     try{await core.TrySuspendAsync();if(!background&&!quitting)core.Resume();}catch(Exception){}
    }
   };
   core.Navigate(url);
   if(background)Minimize();
  }catch(Exception e){
   if(!quitting){MessageBox.Show(e.Message,"JohnBoard");Quit();}
  }finally{loading=false;}
 }
}

