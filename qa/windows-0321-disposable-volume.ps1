$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64'){throw 'Requires a disposable Windows x64 GitHub runner'}
$root=Join-Path $env:RUNNER_TEMP ('Tweaks0321Disk-'+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $root
$image=Join-Path $root 'Fixture.vhd'
$cmd=Join-Path $root 'create.txt'
try {
  if(Test-Path -LiteralPath $image){throw 'Collision on disposable disk image'}
  Set-Content -LiteralPath $cmd -Encoding Ascii -Value @(('create vdisk file="'+$image+'" maximum=128 type=expandable'),'exit')
  & diskpart.exe /s $cmd
  if($LASTEXITCODE -ne 0 -or -not(Test-Path -LiteralPath $image)){throw 'Could not create disposable VHD'}
  $mounted=Mount-DiskImage -ImagePath $image -StorageType VHD -Access ReadWrite -PassThru
  $disks=@($mounted | Get-Disk)
  if($disks.Count -ne 1){throw 'Fixture image did not map to exactly one disk'}
  $disk=$disks[0]
  if($disk.IsBoot -or $disk.IsSystem -or $disk.PartitionStyle -ne 'RAW' -or $disk.Size -lt 100MB -or $disk.Size -gt 140MB){throw 'Refusing to write to a non-fixture disk'}
  $init=Initialize-Disk -InputObject $disk -PartitionStyle MBR -PassThru
  $part=New-Partition -InputObject $init -UseMaximumSize -AssignDriveLetter
  $v=Format-Volume -Partition $part -FileSystem NTFS -NewFileSystemLabel 'Tweaks0321Fixture' -Confirm:$false
  $letter=[string]$v.DriveLetter
  if($letter -notmatch '^[A-Z]$' -or ($letter+':') -ieq $env:SystemDrive -or $v.FileSystemLabel -ne 'Tweaks0321Fixture'){throw 'Disposable volume identity check failed'}
  $env:TWEAKS_0321_TEST_VOLUME=$letter+':\'
  & node qa/windows-0321-disposable-volume.cjs
  if($LASTEXITCODE -ne 0){throw 'Native Windows feature fixture failed'}
}finally{
  Remove-Item Env:TWEAKS_0321_TEST_VOLUME -ErrorAction SilentlyContinue
  if(Test-Path -LiteralPath $image){Dismount-DiskImage -ImagePath $image -ErrorAction SilentlyContinue}
  Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}
