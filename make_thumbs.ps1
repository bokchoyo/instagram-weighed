# Makes small stills of photos and videos with the thumbnailer built into Windows. Called by build.py.
#   -Jobs: a JSON file with [{ "source": ..., "target": ..., "width": ... }, ...]
param([Parameter(Mandatory)][string]$Jobs)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Runtime.InteropServices;
public static class ShellThumb {
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFactory { [PreserveSig] int GetImage(SZ size, int flags, out IntPtr h); }
  [StructLayout(LayoutKind.Sequential)] public struct SZ { public int cx, cy; }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string p, IntPtr b, [MarshalAs(UnmanagedType.LPStruct)] Guid g, [MarshalAs(UnmanagedType.Interface)] out object o);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
  public static Bitmap Get(string path, int size) {
    object o; SHCreateItemFromParsingName(path, IntPtr.Zero, new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), out o);
    SZ z; z.cx = size; z.cy = size; IntPtr h;
    int hr = ((IFactory)o).GetImage(z, 0x9, out h);
    if (hr != 0) throw new Exception("thumbnail failed: 0x" + hr.ToString("x"));
    try { return new Bitmap(Image.FromHbitmap(h)); } finally { DeleteObject(h); }
  }
}
'@
$jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq 'image/jpeg'
$quality = New-Object System.Drawing.Imaging.EncoderParameters 1
$quality.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]78)

function Save-Resized($Bitmap, [int]$Width, [string]$Path) {
  $newWidth = [math]::Min($Width, $Bitmap.Width)
  $newHeight = [int]($Bitmap.Height * $newWidth / $Bitmap.Width)
  $small = New-Object System.Drawing.Bitmap $newWidth, $newHeight
  $canvas = [System.Drawing.Graphics]::FromImage($small)
  $canvas.InterpolationMode = 'HighQualityBicubic'
  $canvas.DrawImage($Bitmap, 0, 0, $newWidth, $newHeight)
  $small.Save($Path, $jpeg, $quality)
  $canvas.Dispose(); $small.Dispose()
}

$list = Get-Content -Raw -Encoding UTF8 $Jobs | ConvertFrom-Json
$failed = 0
foreach ($job in $list) {
  try {
    $still = [ShellThumb]::Get($job.source, 1280)
    Save-Resized $still $job.width $job.target
    $still.Dispose()
  } catch { $failed++ }   # one odd file shouldn't stop the rest
}
if ($failed) { "$failed pictures could not be read and were skipped" }
