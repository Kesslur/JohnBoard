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
 Process server;
 WebView2 web;
 bool quitting,loading,ready,background;
 FormWindowState previous=FormWindowState.Normal;
 [STAThread] static void Main(string[] args){
  Directory.SetCurrentDirectory(AppDomain.CurrentDomain.BaseDirectory);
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
  Text="JohnBoard";Width=1350;Height=875;MinimumSize=new System.Drawing.Size(780,540);
  StartPosition=FormStartPosition.CenterScreen;
  BackColor=System.Drawing.Color.FromArgb(16,16,21);
  Directory.CreateDirectory(root);
  var menu=new ContextMenuStrip();
  menu.Items.Add("Open JohnBoard",null,delegate{RestoreWindow();});
  startup.Click+=delegate{SetStartup(!startup.Checked);};
  menu.Items.Add(startup);
  menu.Items.Add("Quit JohnBoard",null,delegate{Quit();});
  tray.Text="JohnBoard";tray.Icon=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);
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
  quitting=true;tray.Visible=false;tray.Dispose();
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

