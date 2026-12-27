using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

partial class JohnBoard {
 const int StartupDelay=30000;
 readonly System.Windows.Forms.Timer schedule=new System.Windows.Forms.Timer{Interval=StartupDelay};
 readonly ToolStripMenuItem check=new ToolStripMenuItem("Check for updates");
 CancellationTokenSource updateRequest;
 Updates.Offer offer;
 string updateState="idle",installVersion="";
 bool automaticReview;

 // Keep the desktop's consent step separate from the unattended host updater.
 // The browser sends button commands only. Windows owns the release and paths.
 class DesktopUpdater {
  public virtual Updates.Offer Review(CancellationToken token){
   return Updates.Review(AppDomain.CurrentDomain.BaseDirectory,Store,Updates.Current,token);
  }
  public virtual string Download(Updates.Offer release,Action<string> progress,CancellationToken token){
   return Updates.Check(AppDomain.CurrentDomain.BaseDirectory,Store,false,Updates.Current,progress,release,token);
  }
  public virtual void OpenPage(string url){
   Process.Start(new ProcessStartInfo(url){UseShellExecute=true});
  }
  public virtual void Restart(string folder){
   var start=new ProcessStartInfo(Path.Combine(folder,"JohnBoard.exe"),"--after-update "+Process.GetCurrentProcess().Id);
   start.UseShellExecute=false;
   Process.Start(start);
  }
 }
 DesktopUpdater updater=new DesktopUpdater();
 void SetupUpdates(ContextMenuStrip menu){
  menu.Items.Add(check);
  check.Click+=delegate{
   if(updateRequest!=null)CancelUpdate();
   else if(offer!=null)RestoreWindow();
   else CheckUpdates(true);
  };
  tray.BalloonTipClicked+=delegate{if(offer!=null)RestoreWindow();};
  schedule.Tick+=delegate{CheckAtStartup();};
 }
 void CheckAtStartup(){
  if(!schedule.Enabled)return;
  schedule.Stop();
  if(checkAtStartup&&offer==null&&updateRequest==null)CheckUpdates(false);
 }
 void SendUpdateState(){
  string details=offer==null?installVersion:offer.Number+"|"+offer.Notes;
  SendDesktopMessage("update|"+updateState+"|"+Updates.VersionText+"|"+details);
 }
 void SetUpdateState(string state){
  updateState=state;
  check.Enabled=updateRequest==null||CanCancelUpdate();
  check.Text=offer!=null?"Review update":updateRequest!=null?"Cancel update":"Check for updates";
  SendUpdateState();
 }
 bool CanCancelUpdate(){return updateState=="checking"||updateState=="downloading";}
 void CancelUpdate(){
  if(updateRequest!=null&&CanCancelUpdate())updateRequest.Cancel();
 }
 void DismissOffer(){
  if(automaticReview)CancelUpdate();
  if(offer==null)return;
  offer=null;
  SetUpdateState("idle");
 }
 bool HandleUpdateCommand(string msg){
  switch(msg){
   case "updates:status":SendUpdateState();return true;
   case "updates:check":CheckUpdates(true);return true;
   case "updates:cancel":CancelUpdate();return true;
   case "updates:later":DismissOffer();return true;
   case "updates:notes":
    if(offer!=null){
     try{updater.OpenPage(offer.Page);}
     catch(Exception){SendDesktopMessage("updateLinkError");}
    }
    return true;
  }
  if(!msg.StartsWith("updates:install:",StringComparison.Ordinal))return false;
  // Never accept an outdated click, a path or a version from another offer.
  if(offer!=null&&msg=="updates:install:"+offer.Number)CheckUpdates(true,offer);
  else SendUpdateState();
  return true;
 }
 void UpdateProgress(CancellationTokenSource request,string phase){
  if(quitting||!IsHandleCreated)return;
  try{
   BeginInvoke(new Action(delegate{
    if(!quitting&&request==updateRequest&&!request.IsCancellationRequested)SetUpdateState(phase);
   }));
  }catch(InvalidOperationException){}
 }
 async void CheckUpdates(bool manual,Updates.Offer accepted=null){
  if(updateRequest!=null||quitting)return;
  schedule.Stop(); // A manual check replaces the pending startup check.
  var request=updateRequest=new CancellationTokenSource();
  var token=request.Token;
  automaticReview=!manual;
  offer=null;
  installVersion=accepted==null?"":accepted.Number;
  SetUpdateState(accepted==null?"checking":"downloading");
  string state="error";
  try{
   if(accepted==null){
    var result=await Task.Run(()=>updater.Review(token),token);
    token.ThrowIfCancellationRequested();
    if(quitting||!manual&&!checkAtStartup)return;
    offer=result;
    state=offer==null?"current":"available";
   }else{
    var folder=await Task.Run(()=>updater.Download(accepted,phase=>UpdateProgress(request,phase),token),token);
    if(quitting)return;
    if(folder==null)throw new Updates.ReleaseChanged();
    SetUpdateState("restarting");
    try{updater.Restart(folder);}
    catch(Exception){state="restartFailed";return;}
    Quit();
   }
  }catch(OperationCanceledException){state=manual?"canceled":"idle";}
   catch(Updates.RateLimited){state="limited";}
   catch(Updates.ReleaseChanged){state="changed";}
   catch(InvalidDataException){state="invalid";}
   catch(Exception){state="error";}
  finally{
   updateRequest=null;automaticReview=false;
   request.Dispose();
   if(!quitting){
    installVersion="";
    // Offline sign-in should stay quiet. A manual check reports its result.
    if(!manual&&offer==null)state="idle";
    SetUpdateState(state);
    if(background&&offer!=null)
     tray.ShowBalloonTip(8000,"JohnBoard v"+offer.Number+" is available","Open JohnBoard to see what's new.",ToolTipIcon.Info);
    else if(background&&manual&&state!="canceled")
     tray.ShowBalloonTip(4500,"JohnBoard "+Updates.VersionText,state=="current"?"You're up to date.":"Open JohnBoard Settings to check the update.",ToolTipIcon.Info);
   }
  }
 }
}
