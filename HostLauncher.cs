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
 void WatchUpdates(){
  while(!stopping.WaitOne(30000)){
   string message;
   try{
    var folder=WorkerFolder();
    var version=System.Reflection.AssemblyName.GetAssemblyName(Path.Combine(folder,"JohnBoardHost.exe")).Version;
    string next=Updates.Check(folder,Store,true,version);
    if(next!=null&&!stopping.WaitOne(0)){
     File.WriteAllText(Restart,Path.GetFileName(next));
     message="Update ready. Waiting for idle voice channels.";
    }else message="Checked for updates";
   }catch(FileNotFoundException){message="Waiting for public releases";}
   catch{message="Update check failed. Will retry automatically.";}
   try{File.WriteAllText(UpdateStatus,DateTime.Now.ToString("g")+"  "+message);}catch{}
   if(stopping.WaitOne(21570000))return;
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
 static Process StartWorker(string root,string token,string script){
  var psi=new ProcessStartInfo(Path.Combine(root,"node.exe"),script);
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
     if(line.StartsWith("JohnBoard bot online")){try{if(!File.Exists(Restart)&&File.Exists(UpdateStatus)&&File.ReadAllText(UpdateStatus).Contains("Waiting for idle"))File.WriteAllText(UpdateStatus,"Update applied");}catch(IOException){}Status("Online  v"+System.Reflection.AssemblyName.GetAssemblyName(Path.Combine(folder,"JohnBoardHost.exe")).Version.ToString(3));delay=10;online=true;failures=0;}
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
 protected override void OnStart(string[] args){new Thread(Loop){IsBackground=true}.Start();new Thread(WatchUpdates){IsBackground=true}.Start();}
 protected override void OnStop(){
  stopping.Set();
  lock(gate){if(worker!=null&&!worker.HasExited)worker.Kill();}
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
   foreach(string item in new[]{"node.exe","JohnBoardHost.exe","host.js","identity.js","update.js","wire.js","storage.js","discord.json","NODE-LICENSE"})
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
  var target=Path.Combine(Updates.Latest(Store,true)??Root,"node.exe");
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
 static void Setup(){
  var form=new Form{Icon=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath),Text="JohnBoard Host",ClientSize=new Size(510,278),StartPosition=FormStartPosition.CenterScreen,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,Font=new Font("Segoe UI",10)};
  var message=new Label{Left=22,Top=18,Width=470,Height=55,Text="Run the Discord bot in the background at Windows startup, even when nobody is signed in."};
  var label=new Label{Left=22,Top=76,Width=465,Text="Bot token   ·   Leave blank to reuse your saved token"};
  var token=new TextBox{Left=22,Top=102,Width=465,UseSystemPasswordChar=true};
  var install=new Button{Left=22,Top=146,Width=206,Height=38,Text="Install or update and start"};
  var remove=new Button{Left=240,Top=146,Width=145,Height=38,Text="Remove service"};
  var lan=new Button{Left=394,Top=146,Width=93,Height=38,Text="Allow LAN"};
  lan.Click+=delegate{try{AllowLan();}catch(Exception ex){MessageBox.Show(ex.Message,"JohnBoard Host");}};
  form.Controls.Add(lan);
  var status=new Label{Left=22,Top=202,Width=465,Height=66};
  form.Controls.AddRange(new Control[]{message,label,token,install,remove,status});
  var timer=new System.Windows.Forms.Timer{Interval=2000};
  Action refresh=delegate{
   try{
    remove.Enabled=Exists();
    status.Text=remove.Enabled?(new ServiceController(NameId).Status+"   "+(File.Exists(StatusFile)?File.ReadAllText(StatusFile):"")+(File.Exists(UpdateStatus)?"\n"+File.ReadAllText(UpdateStatus):"")):"Service not installed";
   }catch{status.Text="Checking service status...";}
  };
  timer.Tick+=delegate{refresh();};timer.Start();refresh();
  install.Click+=async delegate{
   string entered=token.Text.Trim();token.Clear();install.Enabled=remove.Enabled=false;timer.Stop();status.Text="Installing background service...";
   try{await System.Threading.Tasks.Task.Run(()=>Install(entered));}
   catch(Exception e){MessageBox.Show(e.Message,"JohnBoard Host");}
   finally{install.Enabled=true;refresh();timer.Start();}
  };
  remove.Click+=delegate{
   if(MessageBox.Show("Stop and remove the service? Local files and credentials will remain in Program Files for reinstall.","JohnBoard Host",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
   try{StopHost();Sc("delete "+NameId);refresh();}catch(Exception e){MessageBox.Show(e.Message);}
  };
  Application.Run(form);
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
    if(p.StandardOutput.ReadLine()!="ok")Environment.ExitCode=1;
    p.WaitForExit();
   }
   return;
  }
#endif
  Application.EnableVisualStyles();
  if(!new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator)){
   try{Process.Start(new ProcessStartInfo(Application.ExecutablePath){Verb="runas",UseShellExecute=true});}catch{MessageBox.Show("Windows administrator approval is needed to install the service.");}
   return;
  }
  Setup();
 }
}
