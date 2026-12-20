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
  psi.EnvironmentVariables["JB_HOST_DATA"]=Path.Combine(root,"state");
  var p=Process.Start(psi);
  try{
   p.BeginErrorReadLine();
   p.StandardInput.WriteLine(token);p.StandardInput.Close();
   return p;
  }catch{if(!p.HasExited)p.Kill();p.Dispose();throw;}
 }
 void Loop(){
  int delay=10;
  while(!stopping.WaitOne(0)){
   try{
    Status("Connecting to Discord");
    lock(gate){
     if(stopping.WaitOne(0))return;
     worker=StartWorker(Root,ReadToken(),"host.js");
    }
    string line;
    while((line=worker.StandardOutput.ReadLine())!=null){
     if(line.StartsWith("JohnBoard bot online")){Status("Online");delay=10;}
    }
    worker.WaitForExit();
   }catch(Exception){ }
   finally{
    lock(gate){
     if(worker!=null){if(!worker.HasExited)worker.Kill();worker.Dispose();worker=null;}
    }
   }
   if(stopping.WaitOne(0))break;
   Status("Offline. Check the connection and app token. Retrying in "+delay+" seconds.");
   if(stopping.WaitOne(delay*1000))break;
   delay=Math.Min(delay*2,300);
  }
 }
 protected override void OnStart(string[] args){new Thread(Loop){IsBackground=true}.Start();}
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
   foreach(string item in new[]{"node.exe","JohnBoardHost.exe","host.js","wire.js","storage.js","discord.json","NODE-LICENSE"})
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
 static void Setup(){
  var form=new Form{Text="JohnBoard Host",ClientSize=new Size(510,278),StartPosition=FormStartPosition.CenterScreen,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,Font=new Font("Segoe UI",10)};
  var message=new Label{Left=22,Top=18,Width=470,Height=55,Text="Run the Discord bot in the background at Windows startup, even when nobody is signed in."};
  var label=new Label{Left=22,Top=76,Width=465,Text="Bot token   ·   Leave blank to reuse your saved token"};
  var token=new TextBox{Left=22,Top=102,Width=465,UseSystemPasswordChar=true};
  var install=new Button{Left=22,Top=146,Width=206,Height=38,Text="Install or update and start"};
  var remove=new Button{Left=240,Top=146,Width=145,Height=38,Text="Remove service"};
  var status=new Label{Left=22,Top=202,Width=465,Height=66};
  form.Controls.AddRange(new Control[]{message,label,token,install,remove,status});
  var timer=new System.Windows.Forms.Timer{Interval=2000};
  Action refresh=delegate{
   try{
    remove.Enabled=Exists();
    status.Text=remove.Enabled?(new ServiceController(NameId).Status+"   "+(File.Exists(StatusFile)?File.ReadAllText(StatusFile):"")):"Service not installed";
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
  if(args.Length>0&&args[0]=="--service"){ServiceBase.Run(new JohnBoardHost());return;}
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
