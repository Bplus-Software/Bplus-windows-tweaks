'use strict';
// Device details, read from Windows' own WMI/CIM classes. Nothing is guessed: a field that Windows does not report is left empty.
const win = require('./win');
const arr = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);

async function read() {
  const script = "$ErrorActionPreference='SilentlyContinue'; " +
    "$o=[ordered]@{}; " +
    "$o.cpu=@(Get-CimInstance Win32_Processor | Select-Object Name,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed,SocketDesignation); " +
    "$o.ram=@(Get-CimInstance Win32_PhysicalMemory | Select-Object BankLabel,DeviceLocator,Capacity,Speed,ConfiguredClockSpeed,Manufacturer,PartNumber,SMBIOSMemoryType); " +
    "$o.gpu=@(Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion,CurrentHorizontalResolution,CurrentVerticalResolution,CurrentRefreshRate); " +
    "$o.board=Get-CimInstance Win32_BaseBoard | Select-Object Manufacturer,Product,Version; " +
    "$o.bios=Get-CimInstance Win32_BIOS | Select-Object Manufacturer,SMBIOSBIOSVersion,ReleaseDate; " +
    "$o.sys=Get-CimInstance Win32_ComputerSystem | Select-Object Manufacturer,Model,TotalPhysicalMemory,SystemType; " +
    "$o.os=Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber,OSArchitecture,InstallDate,LastBootUpTime; " +
    "$o.disks=@(Get-PhysicalDisk | Select-Object FriendlyName,MediaType,BusType,Size,HealthStatus); " +
    "$o.vols=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object DeviceID,VolumeName,Size,FreeSpace,FileSystem); " +
    "$o.net=@(Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | Select-Object Name,InterfaceDescription,MacAddress,LinkSpeed); " +
    "$o.ip=@(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '169.254*' -and $_.IPAddress -ne '127.0.0.1' } | Select-Object InterfaceAlias,IPAddress); " +
    "$o";
  const r = await win.psJson(script, { timeout: 60000 });
  if (!r) return null;
  const d = {};
  for (const k of Object.keys(r)) d[k] = r[k];
  for (const k of ['cpu', 'ram', 'gpu', 'disks', 'vols', 'net', 'ip']) d[k] = arr(d[k]);
  return d;
}
module.exports = { read };
