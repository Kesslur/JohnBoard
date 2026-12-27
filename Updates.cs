using System;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Reflection;
using System.Security.Cryptography;
using System.Diagnostics;
using System.Threading;
[assembly: AssemblyVersion("1.7.0.0")]
[assembly: AssemblyFileVersion("1.7.0.0")]

internal static class Updates {
 internal static readonly Version Current=Assembly.GetExecutingAssembly().GetName().Version;
 internal static readonly string VersionText=Current.ToString(3);
 internal static string Exe(bool host){return host?"JohnBoardHost.exe":"JohnBoard.exe";}
 internal static string Asset(bool host){return host?"JohnBoard-Host-Windows.zip":"JohnBoard-Windows.zip";}
 internal static string Digest(string path){
  using(var sha=SHA256.Create())using(var f=File.OpenRead(path))return BitConverter.ToString(sha.ComputeHash(f)).Replace("-","").ToLowerInvariant();
 }
 internal static Version Verify(string ticket,bool host,string zip){
  string[] parts=ticket.Trim().Split('|');
  if(parts.Length!=4||parts[1]!=Asset(host)||parts[2].Length!=64)throw new InvalidDataException();
  var v=new Version(parts[0]);
  if(v.Build<0||v.Revision!=-1||v.ToString(3)!=parts[0])throw new InvalidDataException();
  using(var pub=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("JohnBoard.ReleaseKey")))
  using(var rsa=new RSACryptoServiceProvider(new CspParameters(24){Flags=CspProviderFlags.CreateEphemeralKey})){
   rsa.FromXmlString(pub.ReadToEnd());
   var bytes=Encoding.UTF8.GetBytes(string.Join("|",parts,0,3));
   if(!rsa.VerifyData(bytes,"SHA256",Convert.FromBase64String(parts[3])))throw new InvalidDataException("Invalid release signature.");
  }
  if(zip!=null&&(new FileInfo(zip).Length>160L*1024*1024||Digest(zip)!=parts[2]))throw new InvalidDataException("Invalid download.");
  return new Version(v.Major,v.Minor,v.Build,0);
 }
 internal static string Latest(string store,bool host){
  var best=Current;string result=null;
  if(!Directory.Exists(store))return null;
  foreach(string dir in Directory.GetDirectories(store)){
   Version v;
   if(!Version.TryParse(Path.GetFileName(dir),out v)||v<=best||File.Exists(Path.Combine(dir,"failed")))continue;
   try{
    var file=Path.Combine(dir,Exe(host));
    if(AssemblyName.GetAssemblyName(file).Version!=v)continue;
    if(Verify(File.ReadAllText(Path.Combine(dir,"release.sig")),host,null)!=v)continue;
    result=dir;best=v;
   }catch{}
  }
  return result;
 }
 // Antivirus scanners can briefly hold newly extracted Windows executables.
 static void MoveStaged(string tmp,string target){
  for(int i=0;;i++){
   try{Directory.Move(tmp,target);return;}
   catch(IOException){if(i>=7||Directory.Exists(target))throw;}
   catch(UnauthorizedAccessException){if(i>=7)throw;}
   Thread.Sleep(100*(i+1));
  }
 }
 static void CleanTemporary(string path){
  try{if(Directory.Exists(path))Directory.Delete(path,true);}
  catch(IOException){}catch(UnauthorizedAccessException){}
 }
 internal static string Stage(string store,bool host,string ticket,string zip,Version current){
  Version version=Verify(ticket,host,zip);
  if(version<=current)return null;
  string target=Path.Combine(store,version.ToString());
  if(Directory.Exists(target)){
   if(File.Exists(Path.Combine(target,"failed")))throw new InvalidDataException("A previous start failed.");
   if(File.ReadAllText(Path.Combine(target,"release.sig")).Trim()!=ticket.Trim()||
      AssemblyName.GetAssemblyName(Path.Combine(target,Exe(host))).Version!=version)throw new InvalidDataException("Invalid staged update.");
   return target;
  }
  string tmp=Path.Combine(store,"incoming-"+Guid.NewGuid().ToString("N"));
  Directory.CreateDirectory(tmp);
  try{
   long total=0;
   using(var archive=ZipFile.OpenRead(zip)){
    string prefix=host?"JohnBoardHost/":"JohnBoard/";
    foreach(var entry in archive.Entries){
     var name=entry.FullName;
     if(!name.StartsWith(prefix,StringComparison.Ordinal)||name.Contains("\\")||name.Contains(":")||name.Contains("../"))throw new InvalidDataException();
     if(name.EndsWith("/"))continue;
     string path=Path.GetFullPath(Path.Combine(tmp,name.Substring(prefix.Length)));
     if(!path.StartsWith(tmp+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)||path.EndsWith(".key")||path.EndsWith(".dpapi"))throw new InvalidDataException();
     if((total+=entry.Length)>700L*1024*1024)throw new InvalidDataException();
     Directory.CreateDirectory(Path.GetDirectoryName(path));
     entry.ExtractToFile(path);
    }
   }
   if(AssemblyName.GetAssemblyName(Path.Combine(tmp,Exe(host))).Version!=version)throw new InvalidDataException("Wrong executable version.");
   foreach(string f in new[]{"node.exe","discord.json",host?"host.js":"server.js","update.js"})if(!File.Exists(Path.Combine(tmp,f)))throw new InvalidDataException();
   File.WriteAllText(Path.Combine(tmp,"release.sig"),ticket);
   MoveStaged(tmp,target);
   return target;
  }finally{CleanTemporary(tmp);}
 }
 internal sealed class RateLimited : IOException {}
 internal sealed class Unavailable : IOException {}
 internal static string Check(string app,string store,bool host,Version current,Action<string> report=null){
  Directory.CreateDirectory(store);
  var job=Path.Combine(store,"check-"+Guid.NewGuid().ToString("N"));
  Directory.CreateDirectory(job);
  try{
   var psi=new ProcessStartInfo(Path.Combine(app,"node.exe"),"update.js");
   psi.UseShellExecute=false;psi.CreateNoWindow=true;psi.WorkingDirectory=app;
   psi.RedirectStandardOutput=true;psi.RedirectStandardError=true;
   psi.EnvironmentVariables.Remove("NODE_OPTIONS");psi.EnvironmentVariables.Remove("NODE_PATH");
   psi.EnvironmentVariables["JB_UPDATE_JOB"]=job;
   psi.EnvironmentVariables["JB_UPDATE_VERSION"]=current.ToString(3);
   psi.EnvironmentVariables["JB_UPDATE_KIND"]=host?"host":"desktop";
   using(var p=Process.Start(psi)){
    p.OutputDataReceived+=delegate(object sender,DataReceivedEventArgs e){
     if(e.Data=="downloading"&&report!=null)report("downloading");
    };
    p.BeginErrorReadLine();p.BeginOutputReadLine();

    if(!p.WaitForExit(300000)){p.Kill();p.WaitForExit();throw new TimeoutException();}
    p.WaitForExit(); // Flush the asynchronous progress callback before verification.
    if(p.ExitCode==4)throw new Unavailable();
    if(p.ExitCode==5)throw new RateLimited();
    if(p.ExitCode!=0)throw new IOException("Cannot reach update feed.");
   }
   var ticket=Path.Combine(job,"release.sig");
   if(!File.Exists(ticket))return null;
   if(report!=null)report("verifying");
   return Stage(store,host,File.ReadAllText(ticket),Path.Combine(job,"release.zip"),current);
  }finally{CleanTemporary(job);}
 }
}
