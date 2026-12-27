using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

partial class JohnBoard {
 // The WebView draws the caption. Windows still owns resizing, the system
 // menu, snapping, and the maximize/restore operation during a caption drag.
 const int WM_GETMINMAXINFO=0x24,WM_NCCALCSIZE=0x83,WM_NCHITTEST=0x84,WM_NCPAINT=0x85,WM_NCACTIVATE=0x86,WM_DPICHANGED=0x2E0;
 const int WM_SYSCOMMAND=0x112,SC_MINIMIZE=0xF020;
 const int ResizeMargin=5;
 [StructLayout(LayoutKind.Sequential)]
 struct MinMaxInfo {public Point Reserved,MaxSize,MaxPosition,MinTrackSize,MaxTrackSize;}
 [StructLayout(LayoutKind.Sequential)]
 struct NativeRect {public int Left,Top,Right,Bottom;}
 [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
 [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hwnd);
 [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd,int index);
 [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr hwnd,int index,int value);
 [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int cx,int cy,uint flags);
 bool integrated=true,frameReady;
 int dpi=96;
 Size normalSize=new Size(970,820);
 string sizeFile;

 int Pixels(int units){return (int)Math.Round(units*dpi/96.0);}
 void EnableNativeResize(){
  if(!integrated)return;
  // Let WinForms calculate restored sizes as borderless. Set the native
  // sizing and menu styles on the HWND only, never in its size calculations.
  const int GWL_STYLE=-16,WS_THICKFRAME=0x40000,WS_SYSMENU=0x80000,WS_MINIMIZEBOX=0x20000,WS_MAXIMIZEBOX=0x10000;
  SetWindowLong(Handle,GWL_STYLE,GetWindowLong(Handle,GWL_STYLE)|WS_THICKFRAME|WS_SYSMENU|WS_MINIMIZEBOX|WS_MAXIMIZEBOX);
  SetWindowPos(Handle,IntPtr.Zero,0,0,0,0,0x37);
 }
 void ConfigureFrame(){
  AutoScaleMode=AutoScaleMode.None;
  FormBorderStyle=FormBorderStyle.None;
  StartPosition=FormStartPosition.Manual;
  SetStyle(ControlStyles.ResizeRedraw,true);
  sizeFile=Path.Combine(root,"window.pref");
  try{
   var fields=File.ReadAllText(sizeFile).Trim().Split(' ');
   int w,h;
   if(fields.Length==3&&int.TryParse(fields[0],out w)&&int.TryParse(fields[1],out h)&&
      w>=676&&h>=500&&w<=16384&&h<=16384){
    normalSize=new Size(w,h);
    if(fields[2]=="max")previous=FormWindowState.Maximized;
   }
  }catch(IOException){}catch(UnauthorizedAccessException){}
  var area=Screen.FromPoint(Cursor.Position).WorkingArea;
  Location=area.Location;
  try{dpi=Math.Max(96,(int)GetDpiForWindow(Handle));}catch(EntryPointNotFoundException){}
  int width=Math.Min(area.Width,Pixels(normalSize.Width));
  int height=Math.Min(area.Height,Pixels(normalSize.Height));
  Bounds=new Rectangle(area.X+(area.Width-width)/2,area.Y+(area.Height-height)/2,width,height);
  Padding=new Padding(Pixels(ResizeMargin));
  ResizeEnd+=delegate{SaveWindowSize();};
 }
 void SaveWindowSize(){
  if(sizeFile==null||!frameReady)return;
  try{
   File.WriteAllText(sizeFile,normalSize.Width+" "+normalSize.Height+(previous==FormWindowState.Maximized?" max":" normal"));
  }catch(IOException){}catch(UnauthorizedAccessException){}
 }
 void EnsureOnScreen(){
  // A display may have been disconnected while the window was in the tray.
  // Preserve snapped positions and negative coordinates on secondary screens.
  if(WindowState!=FormWindowState.Normal)return;
  var titleBar=new Rectangle(Left,Top,Width,Pixels(60));
  foreach(var screen in Screen.AllScreens){
   var part=Rectangle.Intersect(screen.WorkingArea,titleBar);
   if(part.Width>=Pixels(80)&&part.Height>=Pixels(18))return;
  }
  var area=Screen.FromPoint(Cursor.Position).WorkingArea;
  int w=Math.Min(Width,area.Width),h=Math.Min(Height,area.Height);
  Bounds=new Rectangle(area.Left+(area.Width-w)/2,area.Top+(area.Height-h)/2,w,h);
 }
 void EnableCaption(CoreWebView2 core){
  try{
   // Set this before the first navigation. CSS app-region delegates title-bar
   // input to Windows, including double click and drag out of maximize.
   core.Settings.IsNonClientRegionSupportEnabled=true;
   core.Settings.IsZoomControlEnabled=false;
  }catch(NotImplementedException){
   // An old WebView2 runtime still needs a draggable system caption.
   integrated=false;
   FormBorderStyle=FormBorderStyle.Sizable;
  }
  EnableNativeResize();
  frameReady=true;
  FrameChanged();
 }
 void FrameChanged(){
  if(!integrated||WindowState==FormWindowState.Maximized)Padding=Padding.Empty;
  else Padding=new Padding(Pixels(ResizeMargin));
  if(!frameReady)return;
  if(WindowState==FormWindowState.Normal&&Visible)
   normalSize=new Size((int)Math.Round(Width*96.0/dpi),(int)Math.Round(Height*96.0/dpi));
  if(lastState!=WindowState)SendWindowState();
 }
 FormWindowState? lastState;
 void SendWindowState(){
  if(!frameReady||!integrated||background||quitting||web==null||web.IsDisposed)return;
  try{
   lastState=WindowState;
   web.CoreWebView2.PostWebMessageAsString(WindowState==FormWindowState.Maximized?"window|maximized":"window|normal");
  }catch(InvalidOperationException){}
 }
 bool HandleWindowCommand(string msg){
  if(!integrated||quitting)return false;
  switch(msg){
   case "window:status":SendWindowState();return true;
   case "window:minimize":HideToTray();return true;
   case "window:maximize":WindowState=WindowState==FormWindowState.Maximized?FormWindowState.Normal:FormWindowState.Maximized;return true;
   case "window:closeWindow":Close();return true; // normal close-to-tray behavior
   default:return false;
  }
 }
 protected override void OnPaint(PaintEventArgs e){
  base.OnPaint(e);
  if(integrated&&WindowState==FormWindowState.Normal&&ClientSize.Width>0&&ClientSize.Height>0)
   using(var pen=new Pen(Color.FromArgb(43,46,61),Pixels(1)))e.Graphics.DrawRectangle(pen,0,0,ClientSize.Width-1,ClientSize.Height-1);
 }
 protected override void WndProc(ref Message m){
  // Hide directly for the system menu and taskbar too, so the HWND keeps
  // its normal or maximized bounds while JohnBoard lives in the tray.
  if(m.Msg==WM_SYSCOMMAND&&(m.WParam.ToInt64()&0xfff0)==SC_MINIMIZE&&!quitting){
   HideToTray();
   m.Result=IntPtr.Zero;return;
  }
  if(integrated){
   switch(m.Msg){
    case WM_NCACTIVATE:
     // Keep activation and system-menu behavior, but don't let DefWindowProc
     // draw the standard light sizing frame over our dark client margins.
     if(WindowState!=FormWindowState.Minimized)m.LParam=new IntPtr(-1);
     break;
    case WM_NCCALCSIZE:
     // Keep WS_THICKFRAME and the system menu, but use the full window as
     // client space. Windows may extend a maximized HWND beyond the work
     // area by an invisible sizing border. Never place content in that strip.
     if(IsZoomed(m.HWnd)){
      var rect=(NativeRect)Marshal.PtrToStructure(m.LParam,typeof(NativeRect));
      var area=Screen.FromRectangle(Rectangle.FromLTRB(rect.Left,rect.Top,rect.Right,rect.Bottom)).WorkingArea;
      rect.Left=Math.Max(rect.Left,area.Left);rect.Top=Math.Max(rect.Top,area.Top);
      rect.Right=Math.Min(rect.Right,area.Right);rect.Bottom=Math.Min(rect.Bottom,area.Bottom);
      Marshal.StructureToPtr(rect,m.LParam,false);
     }
     m.Result=IntPtr.Zero;return;
    case WM_GETMINMAXINFO:
     base.WndProc(ref m);
     var screen=Screen.FromHandle(m.HWnd);
     var work=screen.WorkingArea;
     var limits=(MinMaxInfo)Marshal.PtrToStructure(m.LParam,typeof(MinMaxInfo));
     limits.MaxSize=new Point(work.Width,work.Height);
     limits.MaxPosition=new Point(work.Left-screen.Bounds.Left,work.Top-screen.Bounds.Top);
     limits.MinTrackSize=new Point(Math.Min(work.Width,Pixels(676)),Math.Min(work.Height,Pixels(500)));
     Marshal.StructureToPtr(limits,m.LParam,false);
     m.Result=IntPtr.Zero;return;
    case WM_NCHITTEST:
     var point=PointToClient(new Point(unchecked((short)m.LParam.ToInt64()),unchecked((short)(m.LParam.ToInt64()>>16))));
     int margin=WindowState==FormWindowState.Normal?Pixels(ResizeMargin):0;
     bool left=point.X<margin,right=point.X>=ClientSize.Width-margin;
     bool top=point.Y<margin,bottom=point.Y>=ClientSize.Height-margin;
     // HTTOPLEFT through HTBOTTOMRIGHT, HTLEFT, HTRIGHT, or HTCLIENT.
     m.Result=(IntPtr)(top?(left?13:right?14:12):bottom?(left?16:right?17:15):left?10:right?11:1);
     return;
    case WM_DPICHANGED:
     dpi=Math.Max(96,(int)(m.WParam.ToInt64()&65535));
     var r=(NativeRect)Marshal.PtrToStructure(m.LParam,typeof(NativeRect));
     Bounds=Rectangle.FromLTRB(r.Left,r.Top,r.Right,r.Bottom);
     FrameChanged();
     m.Result=IntPtr.Zero;return;
   }
  }
  base.WndProc(ref m);
 }
}
