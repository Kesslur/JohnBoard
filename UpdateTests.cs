using System;
using System.IO;
using System.Threading;
class UpdateTests {
 static void Reject(Action action){
  try{action();}catch(InvalidDataException){return;}
  throw new Exception("Unsafe package accepted");
 }
 static void Main(){
  var offer=new Updates.Offer("2.0.0","First line\nSecond line",Updates.Current);
  if(offer.Page!="https://github.com/Kesslur/JohnBoard-Desktop/releases/tag/v2.0.0")throw new Exception("Unexpected notes URL");
  foreach(string value in new[]{"1.0.0","02.0.0","2.0.0.0","2.0.0-beta","2.0.0/other"})
   Reject(()=>new Updates.Offer(value,"",Updates.Current));
  foreach(bool host in new[]{false,true}){
   try{
    Updates.Check(null,null,host,Updates.Current,null,host?offer:null);
    throw new Exception("Invalid approval accepted");
   }catch(InvalidOperationException){}
  }
  foreach(bool host in new[]{false,true}){
   string zip=Updates.Asset(host);
   string ticket=File.ReadAllText(zip+".sig");
   Version latest=Updates.Verify(ticket,host,zip);
   Reject(()=>Updates.Verify(ticket,!host,zip));
   Reject(()=>Updates.Verify("9.9.9"+ticket.Substring(ticket.IndexOf('|')),host,zip));
   Reject(()=>Updates.Verify(ticket,host,Updates.Asset(!host)));
   string dir=Path.Combine(Path.GetTempPath(),"jb-"+Guid.NewGuid().ToString("N").Substring(0,8));
   try{
    try{
     Updates.Stage(dir,host,ticket,zip,Updates.Current,new CancellationToken(true));
     throw new Exception("Canceled update staged");
    }catch(OperationCanceledException){}
    if(Directory.Exists(dir))throw new Exception("Canceled update created a directory");
    if(Updates.Stage(dir,host,ticket,zip,latest)!=null)throw new Exception("Downgrade");
    string staged=Updates.Stage(dir,host,ticket,zip,Updates.Current);
    if(staged==null||Updates.Latest(dir,host)!=staged)throw new Exception("Activation failed");
    if(Updates.Stage(dir,host,ticket,zip,Updates.Current)!=staged)throw new Exception("Repeat staging failed");
    if(!host&&!File.Exists(Path.Combine(staged,"public","updates.js")))throw new Exception("Missing client update UI");
    if(File.Exists(Path.Combine(staged,"operator.key")))throw new Exception("Private key in release");
    File.WriteAllText(Path.Combine(staged,"failed"),"test");
    Reject(()=>Updates.Stage(dir,host,ticket,zip,Updates.Current));
    if(Updates.Latest(dir,host)!=null)throw new Exception("Failed build selected");
    Console.WriteLine("Verified and staged "+zip+" "+latest);
   }finally{if(Directory.Exists(dir))Directory.Delete(dir,true);}
  }
 }
}
