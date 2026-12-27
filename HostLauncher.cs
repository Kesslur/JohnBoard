using System;
using System.Diagnostics;
using System.IO;
using System.ServiceProcess;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Windows.Forms;
using System.Threading;
using System.Drawing;

class JohnBoardHost : ServiceBase {
 const string NameId="JohnBoardHost";
 static readonly string Source=AppDomain.CurrentDomain.BaseDirectory;
 static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),NameId);
 static readonly string Data=Path.Combine(Root,"state");
 static readonly string Token=Path.Combine(Root,"bot.dpapi");
 static readonly string StatusFile=Path.Combine(Data,"status.txt");
 static readonly string Legacy=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),NameId);
 static readonly string Store=Path.Combine(Data,"updates");
 static readonly string Restart=Path.Combine(Data,"update.ready");
 static readonly string UpdateStatus=Path.Combine(Data,"updates.txt");
 static readonly string RunningFolder=Path.GetDirectoryName(typeof(JohnBoardHost).Assembly.Location);
 string WorkerFolder(){return Updates.Latest(Store,true)??RunningFolder;}
 // The service alone downloads and stages updates. The elevated setup window
 // can request a check, but never runs executables out of the writable store.
 const int CheckCommand=172;
 static readonly string ManualReady=Path.Combine(Data,"manual-check.enabled");
 readonly AutoResetEvent checkNow=new AutoResetEvent(false);
 volatile bool checking;
 protected override void OnCustomCommand(int command){
  if(command==CheckCommand&&!checking&&!stopping.WaitOne(0))checkNow.Set();
 }
 static void UpdateNote(string message){
  try{File.WriteAllText(UpdateStatus,DateTime.Now.ToString("g")+"  "+message);}
  catch(IOException){}catch(UnauthorizedAccessException){}
 }
 void UpdateOnce(){
  checking=true;
  try{
   if(File.Exists(Restart)){UpdateNote("Update ready. Waiting for JohnBoard to leave voice.");return;}
   UpdateNote("Checking GitHub for updates...");
   var folder=WorkerFolder();
   var version=System.Reflection.AssemblyName.GetAssemblyName(Path.Combine(folder,"JohnBoardHost.exe")).Version;
   string next=Updates.Check(folder,Store,true,version,phase=>UpdateNote(
    phase=="downloading"?"Downloading host update...":"Verifying host update..."));
   if(stopping.WaitOne(0))return;
   if(next==null){UpdateNote("Up to date. Host v"+version.ToString(3));return;}
   UpdateNote("Update ready. Waiting for JohnBoard to leave voice.");
   File.WriteAllText(Restart,Path.GetFileName(next));
  }catch(Updates.RateLimited){UpdateNote("GitHub request limit reached. Try later.");}
   catch(Updates.Unavailable){UpdateNote("Release unavailable. Will retry automatically.");}
   catch(InvalidDataException){UpdateNote("Verification failed. Installed version unchanged.");}
   catch{UpdateNote("Update check failed. Will retry automatically.");}
   finally{checking=false;}
 }
 void WatchUpdates(){
  WaitHandle[] events={stopping,checkNow};
  int delay=30000;
  while(WaitHandle.WaitAny(events,delay)!=0){
   UpdateOnce();
   delay=21600000;
  }
 }
 readonly object gate=new object();
 readonly ManualResetEvent stopping=new ManualResetEvent(false);
 Process worker;
 JohnBoardHost(){ServiceName=NameId;CanShutdown=true;}
 static void Status(string message){
  try{File.WriteAllText(StatusFile,DateTime.Now.ToString("g")+"  "+message);}catch(IOException){}
 }
 static string ReadToken(){
  return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(Token),null,DataProtectionScope.LocalMachine));
 }
 // Keep the existing program-specific LAN rule when the runtime is unchanged.
 static string Runtime(string folder){
  var bundled=Path.Combine(folder,"node.exe");
  var installed=Path.Combine(Root,"node.exe");
  if(!string.Equals(bundled,installed,StringComparison.OrdinalIgnoreCase)&&File.Exists(installed)
     &&Updates.Digest(bundled)==Updates.Digest(installed))return installed;
  return bundled;
 }
 static Process StartWorker(string root,string token,string script){
  var psi=new ProcessStartInfo(script=="host.js"?Runtime(root):Path.Combine(root,"node.exe"),script);
  psi.WorkingDirectory=root;
  psi.UseShellExecute=false;psi.CreateNoWindow=true;
  psi.RedirectStandardInput=true;psi.RedirectStandardOutput=true;psi.RedirectStandardError=true;
  psi.EnvironmentVariables.Remove("NODE_OPTIONS");psi.EnvironmentVariables.Remove("NODE_PATH");
  psi.EnvironmentVariables["JB_HOST_DATA"]=script=="host.js"?Data:Path.Combine(root,"state");
  psi.EnvironmentVariables["JB_OPERATOR_KEY"]=Path.Combine(Root,"operator.key");
  var p=Process.Start(psi);
  try{
   p.BeginErrorReadLine();
   p.StandardInput.WriteLine(token);p.StandardInput.Close();
   return p;
  }catch{if(!p.HasExited)p.Kill();p.Dispose();throw;}
 }
 void Loop(){
  int delay=10,failures=0;
  while(!stopping.WaitOne(0)){
   string folder=WorkerFolder();
   bool online=false;
   try{
    Status("Connecting to Discord");
    lock(gate){
     if(stopping.WaitOne(0))return;
     worker=StartWorker(folder,ReadToken(),"host.js");
    }
    string line;
    while((line=worker.StandardOutput.ReadLine())!=null){
     if(line.StartsWith("JohnBoard bot online")){
      var version=System.Reflection.AssemblyName.GetAssemblyName(Path.Combine(folder,"JohnBoardHost.exe")).Version.ToString(3);
      try{
       if(!File.Exists(Restart)&&File.Exists(UpdateStatus)&&File.ReadAllText(UpdateStatus).Contains("Update ready."))UpdateNote("Update applied. Host v"+version);
      }catch(IOException){}
      Status("Online  v"+version);delay=10;online=true;failures=0;
     }
    }
    worker.WaitForExit();
   }catch(Exception){ }
   finally{
    lock(gate){
     if(worker!=null){if(!worker.HasExited)worker.Kill();worker.Dispose();worker=null;}
    }
   }
   if(stopping.WaitOne(0))break;
   if(File.Exists(Restart)){
    File.Delete(Restart);
    if(WorkerFolder()!=folder)continue;
   }
   if(!online&&folder!=RunningFolder&&++failures>=3){
    File.WriteAllText(Path.Combine(folder,"failed"),"Could not start");failures=0;continue;
   }
   Status("Offline. Check the connection and app token. Retrying in "+delay+" seconds.");
   if(stopping.WaitOne(delay*1000))break;
   delay=Math.Min(delay*2,300);
  }
 }
 protected override void OnStart(string[] args){
  // A reboot can load an already staged build before its old worker saw
  // the marker. In that case the new worker must not exit a second time.
  try{
   if(File.Exists(Restart)&&Path.GetFileName(RunningFolder)==Updates.Current.ToString()
      &&File.ReadAllText(Restart).Trim()==Updates.Current.ToString())File.Delete(Restart);
  }catch(IOException){}catch(UnauthorizedAccessException){}
  if(!File.Exists(Restart))UpdateNote("Automatic update checks are on.");
  File.WriteAllText(ManualReady,Updates.VersionText);
  new Thread(Loop){IsBackground=true}.Start();
  new Thread(WatchUpdates){IsBackground=true}.Start();
 }
 protected override void OnStop(){
  stopping.Set();
  lock(gate){
   if(worker!=null&&!worker.HasExited){
    try{worker.Kill();}catch(InvalidOperationException){}
    // Reinstall can replace node.exe immediately after this method returns.
    worker.WaitForExit(5000);
   }
  }
  try{File.Delete(ManualReady);}catch(IOException){}catch(UnauthorizedAccessException){}
  Status("Stopped");
 }
 protected override void OnShutdown(){OnStop();}
 static void Sc(string command){
  var psi=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"sc.exe"),command);
  psi.UseShellExecute=false;psi.CreateNoWindow=true;psi.RedirectStandardOutput=true;
  using(var p=Process.Start(psi)){
   string result=p.StandardOutput.ReadToEnd();p.WaitForExit();
   if(p.ExitCode!=0)throw new Exception(result);
  }
 }
 static bool Exists(){
  foreach(var s in ServiceController.GetServices())using(s){if(s.ServiceName==NameId)return true;}
  return false;
 }
 static void StopHost(){
  using(var c=new ServiceController(NameId)){
   if(c.Status!=ServiceControllerStatus.Stopped){
    if(c.Status!=ServiceControllerStatus.StopPending)c.Stop();
    c.WaitForStatus(ServiceControllerStatus.Stopped,TimeSpan.FromSeconds(30));
   }
  }
 }
 static void Secure(string folder,bool writable){
  Directory.CreateDirectory(folder);
  var acl=new DirectorySecurity();
  acl.SetAccessRuleProtection(true,false);
  foreach(string name in new[]{"S-1-5-18","S-1-5-32-544",@"NT SERVICE\JohnBoardHost"}){
   bool service=name.StartsWith("NT");
   var sid=service?(SecurityIdentifier)new NTAccount(name).Translate(typeof(SecurityIdentifier)):new SecurityIdentifier(name);
   var rights=service?(writable?FileSystemRights.Modify:FileSystemRights.ReadAndExecute):FileSystemRights.FullControl;
   acl.AddAccessRule(new FileSystemAccessRule(sid,rights,InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow));
  }
  Directory.SetAccessControl(folder,acl);
 }
 static void CopyTree(string src,string dst){
  Directory.CreateDirectory(dst);
  foreach(string f in Directory.GetFiles(src))File.Copy(f,Path.Combine(dst,Path.GetFileName(f)),true);
  foreach(string d in Directory.GetDirectories(src)){
   if((File.GetAttributes(d)&FileAttributes.ReparsePoint)!=0)throw new Exception("Extract a clean ZIP first.");
   CopyTree(d,Path.Combine(dst,Path.GetFileName(d)));
  }
 }
 static void Install(string entered){
  string key=Path.Combine(Source,"operator.key");
  if(!File.Exists(key))key=Path.Combine(Root,"operator.key");
  if(!File.Exists(key)||new FileInfo(key).Length!=32)throw new Exception("Copy operator.key from your original private host ZIP beside JohnBoardHost.exe first.");
  if(entered.Length==0&&!File.Exists(Token)){
   var old=Path.Combine(Legacy,"bot.dpapi");
   if(File.Exists(old))entered=Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(old),null,DataProtectionScope.CurrentUser));
   else throw new Exception("Enter the Discord bot token for the initial installation.");
  }
  if(entered.Length>0&&entered.Length<20)throw new Exception("Check the bot token.");
  bool exists=Exists();
  string exe=Path.Combine(Root,"JohnBoardHost.exe");
  if(exists)StopHost();
  else Sc("create "+NameId+" binPath= \"\\\""+exe+"\\\" --service\" start= demand obj= \"NT SERVICE\\"+NameId+"\" DisplayName= \"JohnBoard Voice Host\"");
  Secure(Root,false);Secure(Data,true);
  if(!String.Equals(Source.TrimEnd('\\'),Root,StringComparison.OrdinalIgnoreCase)){
   foreach(string item in new[]{"node.exe","JohnBoardHost.exe","host.js","identity.js","update.js","wire.js","storage.js","discord.json","package.json","NODE-LICENSE"})
    File.Copy(Path.Combine(Source,item),Path.Combine(Root,item),true);
   CopyTree(Path.Combine(Source,"node_modules"),Path.Combine(Root,"node_modules"));
   if(!key.StartsWith(Root+"\\",StringComparison.OrdinalIgnoreCase))File.Copy(key,Path.Combine(Root,"operator.key"),true);
  }
  if(entered.Length>0)File.WriteAllBytes(Token,ProtectedData.Protect(Encoding.UTF8.GetBytes(entered),null,DataProtectionScope.LocalMachine));
  ReadToken();
  Sc("config "+NameId+" start= auto");
  Sc("failure "+NameId+" reset= 86400 actions= restart/15000/restart/60000/restart/120000");
  Status("Starting");
  using(var c=new ServiceController(NameId)){
   c.Start();c.WaitForStatus(ServiceControllerStatus.Running,TimeSpan.FromSeconds(20));
  }
 }
 static void AllowLan(){
  var target=Runtime(Updates.Latest(Store,true)??Root);
  if(!File.Exists(target)||!Exists())throw new Exception("Install JohnBoard Host first.");
  if(MessageBox.Show("Allow the installed JohnBoard worker to receive UDP from the local subnet? Only enable this on a trusted home network.","JohnBoard Host",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
  var psi=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"netsh.exe"));
  psi.UseShellExecute=false;psi.CreateNoWindow=true;psi.RedirectStandardOutput=true;
  string rule=" name=\"JohnBoard Host LAN\" program=\""+target+"\"";
  psi.Arguments="advfirewall firewall delete rule"+rule+" dir=in protocol=UDP remoteip=LocalSubnet";
  using(var p=Process.Start(psi)){p.StandardOutput.ReadToEnd();p.WaitForExit();}
  psi.Arguments="advfirewall firewall add rule"+rule+" dir=in action=allow protocol=UDP remoteip=LocalSubnet enable=yes";
  using(var p=Process.Start(psi)){
   string result=p.StandardOutput.ReadToEnd();p.WaitForExit();
   if(p.ExitCode!=0)throw new Exception(result);
  }
  MessageBox.Show("Local network access enabled. Refresh Discord voice on your other PC.","JohnBoard Host");
 }
 static Form SetupWindow(){
  var form=new Form{Icon=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath),Text="JohnBoard Host",ClientSize=new Size(530,335),StartPosition=FormStartPosition.CenterScreen,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,Font=new Font("Segoe UI",10),AutoScaleMode=AutoScaleMode.Dpi};
  var title=new Label{Left=22,Top=18,Width=255,Height=28,Text="JohnBoard Host",Font=new Font("Segoe UI",14,FontStyle.Bold)};
  var status=new Label{Left=23,Top=51,Width=485,Height=24,AutoEllipsis=true};
  var update=new Label{Left=23,Top=79,Width=485,Height=44};
  var check=new Button{Left=325,Top=16,Width=182,Height=36,Text="Check for updates"};
  var line=new Label{Left=23,Top=128,Width=484,Height=2,BorderStyle=BorderStyle.Fixed3D};
  var label=new Label{Left=22,Top=147,Width=485,Text="Bot token   ·   Leave blank to reuse your saved token"};
  var token=new TextBox{Left=23,Top=174,Width=484,UseSystemPasswordChar=true};
  var install=new Button{Left=23,Top=218,Width=196,Height=38,Text="Install and start"};
  var lan=new Button{Left=229,Top=218,Width=110,Height=38,Text="Allow LAN"};
  var remove=new Button{Left=349,Top=218,Width=158,Height=38,Text="Remove service"};
  var message=new Label{Left=23,Top=271,Width=484,Height=52,Text="The service runs at Windows startup. Verified updates apply after JohnBoard leaves all voice channels."};
  lan.Click+=delegate{try{AllowLan();}catch(Exception ex){MessageBox.Show(ex.Message,"JohnBoard Host");}};
  form.Controls.AddRange(new Control[]{title,status,check,update,line,label,token,install,lan,remove,message});
  var timer=new System.Windows.Forms.Timer{Interval=1500};
  DateTime requested=DateTime.MinValue;
  bool canStart=false;
  Action refresh=delegate{
   try{
    bool installed=Exists();
    remove.Enabled=lan.Enabled=installed;
    canStart=check.Enabled=false;
    check.Text="Check for updates";
    install.Text=installed?"Reinstall and start":"Install and start";
    if(!installed){
     status.Text="Service not installed";
     update.Text="Install the host once to enable GitHub updates.";
     return;
    }
    using(var service=new ServiceController(NameId)){
     var state=service.Status;
     if(state!=ServiceControllerStatus.Running){
      status.Text=state==ServiceControllerStatus.Stopped?"Service stopped":"Service status · "+state;
      canStart=check.Enabled=state==ServiceControllerStatus.Stopped;
      check.Text=check.Enabled?"Start service":"Please wait";
      update.Text=check.Enabled?"Start the installed host to reconnect to Discord and check for updates.":"Waiting for Windows…";
      return;
     }
     status.Text="Running   "+(File.Exists(StatusFile)?File.ReadAllText(StatusFile):"");
    }
    if(!File.Exists(ManualReady)){
     install.Text="Install v"+Updates.VersionText+" and start";
     update.Text="Install this version once to enable manual checks. The service also checks automatically.";
     return;
    }
    string note=File.Exists(UpdateStatus)?File.ReadAllText(UpdateStatus):"Automatic checks are on.";
    bool waiting=File.Exists(Restart);
    bool busy=note.Contains("Checking GitHub")||note.Contains("Downloading host")||note.Contains("Verifying host");
    if(busy&&File.GetLastWriteTimeUtc(UpdateStatus)<DateTime.UtcNow.AddMinutes(-6))busy=false;
    if((DateTime.UtcNow-requested).TotalSeconds<3&&File.GetLastWriteTimeUtc(UpdateStatus)<requested){
     busy=true;note="Requesting an update check...";
    }
    check.Enabled=!busy&&!waiting;
    check.Text=waiting?"Update ready":busy?"Checking...":"Check for updates";
    update.Text=note;
   }catch{status.Text="Checking service status...";}
  };
  check.Click+=delegate{
   try{
    using(var service=new ServiceController(NameId)){
     if(canStart){
      if(service.Status==ServiceControllerStatus.Stopped)service.Start();
      refresh();
      return;
     }
     requested=DateTime.UtcNow;
     service.ExecuteCommand(CheckCommand);
    }
    check.Enabled=false;check.Text="Checking...";
    update.Text="Checking GitHub for updates...";
   }catch{MessageBox.Show(form,canStart?"Windows could not start the service. Leave the token blank and choose Reinstall and start to repair the installation.":"Could not contact the JohnBoard service. Check that it is running.","JohnBoard Host");}
  };
  timer.Tick+=delegate{refresh();};timer.Start();refresh();
  form.FormClosed+=delegate{timer.Dispose();};
  install.Click+=async delegate{
   string entered=token.Text.Trim();token.Clear();check.Enabled=install.Enabled=remove.Enabled=lan.Enabled=false;timer.Stop();status.Text="Installing background service...";update.Text="";
   try{await System.Threading.Tasks.Task.Run(()=>Install(entered));}
   catch(Exception e){MessageBox.Show(e.Message,"JohnBoard Host");}
   finally{if(!form.IsDisposed){install.Enabled=true;refresh();timer.Start();}}
  };
  remove.Click+=delegate{
   if(MessageBox.Show("Stop and remove the service? Local files and credentials will remain in Program Files for reinstall.","JohnBoard Host",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
   try{StopHost();Sc("delete "+NameId);refresh();}catch(Exception e){MessageBox.Show(e.Message);}
  };
  return form;
 }
 [STAThread] static void Main(string[] args){
  if(args.Length>0&&args[0]=="--service"){
   var newer=Updates.Latest(Store,true);
   if(newer!=null){
    var assembly=System.Reflection.Assembly.LoadFile(Path.Combine(newer,"JohnBoardHost.exe"));
    assembly.EntryPoint.Invoke(null,new object[]{new string[]{"--service-updated"}});
   }else ServiceBase.Run(new JohnBoardHost());
   return;
  }
  if(args.Length>0&&args[0]=="--service-updated"){ServiceBase.Run(new JohnBoardHost());return;}
  #if TEST
  if(args.Length>0&&args[0]=="--test-worker"){
   using(var p=StartWorker(Source,"fixture","worker-test.js")){
    try{
     if(p.StandardOutput.ReadLine()!="ok"||p.StandardOutput.ReadLine()!="")Environment.ExitCode=1;
     p.StandardOutput.Close();
     if(!p.WaitForExit(7000)||p.ExitCode!=0)Environment.ExitCode=1;
    }finally{if(!p.HasExited)p.Kill();}
   }
   return;
  }
#endif
  Application.EnableVisualStyles();
  if(!new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator)){
   try{Process.Start(new ProcessStartInfo(Application.ExecutablePath){Verb="runas",UseShellExecute=true});}catch{MessageBox.Show("Windows administrator approval is needed to install the service.");}
   return;
  }
  Application.Run(SetupWindow());
 }
}
