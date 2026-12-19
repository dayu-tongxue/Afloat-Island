# Draw the original Afloat icon geometry and generic plugin pictograms.
# No external artwork, fonts or image inputs are used.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$code=@"
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
public static class AfloatIcon615 {
 static GraphicsPath Round(float x,float y,float w,float h,float r){var p=new GraphicsPath();float d=2*r;p.AddArc(x,y,d,d,180,90);p.AddArc(x+w-d,y,d,d,270,90);p.AddArc(x+w-d,y+h-d,d,d,0,90);p.AddArc(x,y+h-d,d,d,90,90);p.CloseFigure();return p;}
 static Bitmap Render(int size,string kind){var b=new Bitmap(size,size,PixelFormat.Format32bppArgb);using(var g=Graphics.FromImage(b)){g.SmoothingMode=SmoothingMode.AntiAlias;g.PixelOffsetMode=PixelOffsetMode.HighQuality;g.ScaleTransform(size/256f,size/256f);g.Clear(Color.Transparent);
 if(kind=="logo"){
 using(var p=Round(2,2,252,252,56))using(var bg=new LinearGradientBrush(new Rectangle(0,0,256,256),Color.FromArgb(223,249,252),Color.FromArgb(112,187,224),0f)){g.FillPath(bg,p);using(var rim=new Pen(Color.FromArgb(220,255,255,255),2))g.DrawPath(rim,p);}
 using(var ink=new SolidBrush(Color.FromArgb(17,38,67))){using(var p=new GraphicsPath()){p.StartFigure();p.AddBezier(36,84,36,57,53,42,83,42);p.AddLine(83,42,167,42);p.AddBezier(167,42,199,42,207,75,181,92);p.AddLine(181,92,76,141);p.AddBezier(76,141,53,151,36,132,36,112);p.CloseFigure();g.FillPath(ink,p);}using(var p=new GraphicsPath()){p.StartFigure();p.AddBezier(70,172,55,183,57,207,83,212);p.AddLine(83,212,171,212);p.AddBezier(171,212,218,212,220,181,220,159);p.AddLine(220,159,220,133);p.AddBezier(220,133,218,102,192,100,170,110);p.CloseFigure();g.FillPath(ink,p);}}
 using(var line=new Pen(Color.FromArgb(205,242,252,255),5)){line.StartCap=LineCap.Round;line.EndCap=LineCap.Round;g.DrawLine(line,77,156,180,102);}
 }else if(kind=="link"){
 using(var pen=new Pen(Color.FromArgb(132,220,240),18)){pen.StartCap=LineCap.Round;pen.EndCap=LineCap.Round;pen.LineJoin=LineJoin.Round;g.TranslateTransform(128,128);g.RotateTransform(-45);using(var p=new GraphicsPath()){p.AddArc(-100,-32,64,64,90,180);p.AddLine(-68,-32,-25,-32);p.AddArc(-57,-32,64,64,270,90);p.AddArc(36,-32,64,64,-90,180);p.AddLine(68,32,25,32);p.AddArc(-7,-32,64,64,90,90);g.DrawPath(pen,p);}g.DrawLine(pen,-31,0,31,0);}
 }else if(kind=="traffic"){
 using(var pen=new Pen(Color.FromArgb(116,213,241),22)){pen.StartCap=LineCap.Round;pen.EndCap=LineCap.Round;pen.LineJoin=LineJoin.Round;g.DrawLines(pen,new[]{new Point(67,46),new Point(67,201),new Point(24,159)});g.DrawLine(pen,67,201,110,159);g.DrawLines(pen,new[]{new Point(189,210),new Point(189,55),new Point(146,97)});g.DrawLine(pen,189,55,232,97);}
 }}return b;}
 static void Png(string path,int size,string kind){using(var b=Render(size,kind)){b.Save(path,ImageFormat.Png);}}
 public static void Run(string root){string icons=Path.Combine(root,"src-tauri","icons");Png(Path.Combine(icons,"logo.png"),256,"logo");Png(Path.Combine(icons,"tray.png"),32,"logo");using(var b=Render(32,"logo")){var bytes=new byte[32*32*4];for(int y=0;y<32;y++)for(int x=0;x<32;x++){var c=b.GetPixel(x,y);int i=4*(y*32+x);bytes[i]=c.R;bytes[i+1]=c.G;bytes[i+2]=c.B;bytes[i+3]=c.A;}File.WriteAllBytes(Path.Combine(icons,"tray.rgba"),bytes);}
 int[] sizes={16,32,48,64,128,256};byte[][] images=new byte[sizes.Length][];for(int i=0;i<sizes.Length;i++)using(var b=Render(sizes[i],"logo"))using(var s=new MemoryStream()){b.Save(s,ImageFormat.Png);images[i]=s.ToArray();}using(var w=new BinaryWriter(File.Create(Path.Combine(icons,"icon.ico")))){w.Write((ushort)0);w.Write((ushort)1);w.Write((ushort)sizes.Length);int off=6+16*sizes.Length;for(int i=0;i<sizes.Length;i++){w.Write((byte)(sizes[i]%256));w.Write((byte)(sizes[i]%256));w.Write((byte)0);w.Write((byte)0);w.Write((ushort)1);w.Write((ushort)32);w.Write(images[i].Length);w.Write(off);off+=images[i].Length;}foreach(var image in images)w.Write(image);}
 string[] paths={"plugins/afloat-tools.link-collector/icon.png","plugins/afloat-tools.network-traffic/icon.png","plugin-dev/link-collector/icon.png","plugin-dev/network-traffic/icon.png","plugin-dev/capsule-example/icon.png","plugin-dev/page-template/icon.png"};foreach(string p in paths)Png(Path.Combine(root,p),64,p.Contains("link-collector")?"link":p.Contains("network-traffic")?"traffic":"logo");}
}
"@
Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing
[AfloatIcon615]::Run($root)
