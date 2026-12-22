$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
function Inventory {
 $rows=@(Get-PnpDevice -PresentOnly)
 if($rows.Count -gt 2000){throw 'Device inventory is incomplete'}
 return $rows
}
function DeviceCodes($row){
 $p=@(Get-PnpDeviceProperty -InstanceId $row.InstanceId -KeyName 'DEVPKEY_Device_HardwareIds','DEVPKEY_Device_CompatibleIds')
 @($p | ForEach-Object {$_.Data} | ForEach-Object {([string]$_).ToUpperInvariant()} | Where-Object {$_})
}
function FindOffers {
 $all=@(Inventory)
 $missing=@($all | Where-Object {[int]$_.ConfigManagerErrorCode -eq 28})
 if($missing.Count -gt 50){throw 'Too many missing devices for a verified complete review'}
 $out=@(foreach($x in $missing){[pscustomobject]@{instance=[string]$x.InstanceId;name=if($x.FriendlyName){[string]$x.FriendlyName}else{[string]$x.InstanceId};codes=@(DeviceCodes $x);choices=@()}})
 if(!$missing.Count){return [pscustomobject]@{items=$out;found=@();sourceOk=$true}}
 $session=New-Object -ComObject Microsoft.Update.Session
 $session.ClientApplicationID='B+ Windows Tweaks missing drivers'
 $found=@()
 try {$found=@($session.CreateUpdateSearcher().Search("IsInstalled=0 and IsHidden=0 and Type='Driver'").Updates)}catch{return [pscustomobject]@{items=$out;found=@();sourceOk=$false}}
 if($found.Count -gt 400){return [pscustomobject]@{items=$out;found=@();sourceOk=$false}}
 # Safety: match exact hardware IDs only (not the looser compatible IDs for the candidate).
 $hard=@{}
 foreach($row in $out){
  $hp=Get-PnpDeviceProperty -InstanceId $row.instance -KeyName 'DEVPKEY_Device_HardwareIds'
  $hard[$row.instance]=@($hp.Data | ForEach-Object {([string]$_).ToUpperInvariant()})
 }
 foreach($u in $found){
  try {
   $hw=([string]$u.DriverHardwareID).ToUpperInvariant()
   if(!$hw -or !$u.Identity.UpdateID -or $u.InstallationBehavior.CanRequestUserInput -or $u.BundledUpdates.Count -ne 0){continue}
   $hits=@($out|Where-Object {$hard[$_.instance] -contains $hw});if($hits.Count -ne 1){continue}
   # If this ID also matches another present device, including one already working, do not offer it.
   $sameClass=@($all | Where-Object {$_.InstanceId -ne $hits[0].instance -and $_.InstanceId.Split([char]92)[0] -ieq $hits[0].instance.Split([char]92)[0]})
   $another=$false
   foreach($non in $sameClass){if((DeviceCodes $non) -contains $hw){$another=$true;break}}
   if($another){continue}
   $hits[0].choices+=@([pscustomobject]@{id=[string]$u.Identity.UpdateID;rev=[int]$u.Identity.RevisionNumber;title=[string]$u.Title;vendor=[string]$u.DriverProvider;hardware=$hw;eula=[bool]$u.EulaAccepted})
  }catch{continue}
 }
 return [pscustomobject]@{items=$out;found=$found;session=$session;sourceOk=$true}
}
$r=FindOffers
if(!$selection){[pscustomobject]@{ok=$true;sourceOk=$r.sourceOk;items=$r.items};return}
if(!$r.sourceOk){[pscustomobject]@{error='drSourceUnavailable'};return}
$d=@($r.items|Where-Object {$_.instance -ieq $selection.instance})
if($d.Count -ne 1 -or $d[0].choices.Count -ne 1){[pscustomobject]@{error='drChanged'};return}
$o=$d[0].choices[0]
if($o.id -ine $selection.id -or $o.rev -ne $selection.rev -or $o.hardware -ine $selection.hardware){[pscustomobject]@{error='drChanged'};return}
if(!$o.eula){[pscustomobject]@{error='drTerms'};return}
$u=@($r.found|Where-Object {$_.Identity.UpdateID -ieq $o.id -and $_.Identity.RevisionNumber -eq $o.rev})
if($u.Count -ne 1){[pscustomobject]@{error='drChanged'};return}
$items=New-Object -ComObject Microsoft.Update.UpdateColl
$null=$items.Add($u[0]);$dl=$r.session.CreateUpdateDownloader();$dl.Updates=$items
$download=$dl.Download()
if([int]$download.ResultCode -ne 2 -or [int]$download.GetUpdateResult(0).ResultCode -ne 2 -or !$u[0].IsDownloaded){[pscustomobject]@{error='drDownloadFailed'};return}
$still=@(Inventory | Where-Object {$_.InstanceId -ieq $selection.instance})
if($still.Count -ne 1 -or [int]$still[0].ConfigManagerErrorCode -ne 28 -or (DeviceCodes $still[0]) -notcontains $o.hardware){[pscustomobject]@{error='drChanged'};return}
$installer=$r.session.CreateUpdateInstaller();$installer.Updates=$items
$installed=$installer.Install()
$after=@(Inventory | Where-Object {$_.InstanceId -ieq $selection.instance})
$code=if($after.Count -eq 1 -and $null -ne $after[0].ConfigManagerErrorCode){[int]$after[0].ConfigManagerErrorCode}else{$null}
[pscustomobject]@{ok=([int]$installed.ResultCode -eq 2 -and [int]$installed.GetUpdateResult(0).ResultCode -eq 2);reboot=[bool]$installed.RebootRequired;code=$code;result=[int]$installed.ResultCode}
