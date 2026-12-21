$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8
# BPLUS_EMPTY_ITEMS. Read only; never open cloud/offline content or mutate paths.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class BplusStreamInspection {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct StreamData {
  public long bytes; [MarshalAs(UnmanagedType.ByValTStr,SizeConst=296)] public string name;
 }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true,ExactSpelling=true)] static extern IntPtr FindFirstStreamW(string path,int level,out StreamData data,uint flags);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true,ExactSpelling=true)] static extern bool FindNextStreamW(IntPtr handle,out StreamData data);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool FindClose(IntPtr handle);
 public static int Check(string path,bool dir) {
  StreamData s; IntPtr h=FindFirstStreamW(path,0,out s,0);
  if(h==new IntPtr(-1)) return (dir&&Marshal.GetLastWin32Error()==38)?0:2;
  try {
   if(dir || s.name!="::$DATA") return 1;
   if(s.bytes!=0) return 3;
   if(FindNextStreamW(h,out s)) return 1;
   return Marshal.GetLastWin32Error()==38?0:2;
  } finally {FindClose(h);}
 }
}
'@
$drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($scope))
if($drive.DriveType -ne [IO.DriveType]::Fixed -or $drive.DriveFormat -ne 'NTFS'){return [pscustomobject]@{ok=$false;reason='ntfs'}}
# Hidden, system, reparse, offline, pinned/unpinned, recall on open/data access,
# encrypted files and unknown recall states are not ordinary empty findings.
$deny=0x5c5406
$excluded=@('prefetch','appdata','windows','program files','program files (x86)','programdata','system volume information','$recycle.bin','windowsapps','recovery','config.msi','$windows.~bt','$winreagent','boot','efi','msocache','perflogs','.git','.svn','node_modules')
function Is-Denied([string]$path) {
 foreach($x in $denyPaths) {
  if($path.Equals($x,[StringComparison]::OrdinalIgnoreCase) -or $path.StartsWith(($x+'\'),[StringComparison]::OrdinalIgnoreCase)){return $true}
 };return $false
}
function Check-Ancestors([string]$path) {
 if(Is-Denied $path){return $false}
 for($d=[IO.DirectoryInfo]::new($path); $d.Parent; $d=$d.Parent) {
  if(($d.Attributes.value__ -eq -1) -or ($d.Attributes.value__ -band $deny) -or $excluded -contains $d.Name) {return $false}
 }; return $true
}
if($scope -eq $drive.RootDirectory.FullName){
 if(!$partition){return [pscustomobject]@{ok=$false;reason='scope'}}
 $disk=Get-CimInstance Win32_LogicalDisk -Filter ("DeviceID='"+$scope.Substring(0,2)+"'")
 if(!$disk -or $disk.DriveType -ne 3 -or $disk.FileSystem -ne 'NTFS' -or $disk.VolumeSerialNumber -ine $serial){return [pscustomobject]@{ok=$false;reason='scope'}}
} elseif($partition){return [pscustomobject]@{ok=$false;reason='scope'}}
if(-not (Check-Ancestors $scope)){return [pscustomobject]@{ok=$false;reason='scope'}}
$tasks=New-Object 'System.Collections.Generic.Stack[string]'; $tasks.Push($scope)
$rows=New-Object 'System.Collections.Generic.List[object]'; $checked=0; $protected=0; $unread=0; $limited=$false; $clock=[Diagnostics.Stopwatch]::StartNew()
while($tasks.Count -gt 0 -and -not $limited) {
 $dir=$tasks.Pop()
 try {
  if(-not (Check-Ancestors $dir)){$protected++;continue}
  foreach($item in [IO.DirectoryInfo]::new($dir).EnumerateFileSystemInfos()) {
   if($checked -ge 20000 -or $clock.ElapsedMilliseconds -ge 16000 -or $rows.Count -ge 1000) {$limited=$true;break}
   $checked++
   try {
    $item.Refresh(); $attr=$item.Attributes.value__
    if($attr -eq -1){$unread++;continue}
    if(($attr -band $deny) -or $excluded -contains $item.Name -or (Is-Denied $item.FullName)){$protected++;continue}
    $isDir=(($attr -band 16) -ne 0)
    if($isDir) { $tasks.Push($item.FullName); if(-not $wantFolders){continue}; $entries=$item.EnumerateFileSystemInfos().GetEnumerator(); try { if($entries.MoveNext()){continue} } finally {$entries.Dispose()} }
    elseif(-not $wantFiles -or $item.Length -ne 0){continue}
    if(-not (Check-Ancestors $dir)){$protected++;continue}
    $state=[BplusStreamInspection]::Check($item.FullName,$isDir)
    if($state -eq 2){$unread++;continue}; if($state -ne 0){$protected++;continue}
    $kind=if($isDir){'folder'}else{'file'}
    $rows.Add([pscustomobject]@{kind=$kind;relative=$item.FullName.Substring($scope.TrimEnd('\').Length+1)})
   } catch {$unread++}
  }
 } catch {$unread++}
}
if($partition){
 $after=Get-CimInstance Win32_LogicalDisk -Filter ("DeviceID='"+$scope.Substring(0,2)+"'")
 if(!$after -or $after.DriveType -ne 3 -or $after.FileSystem -ne 'NTFS' -or $after.VolumeSerialNumber -ine $serial){return [pscustomobject]@{ok=$false;reason='scope'}}
}
[pscustomobject]@{ok=$true;checked=$checked;protected=$protected;unread=$unread;limited=$limited;items=$rows.ToArray()}
