<#
.SYNOPSIS
    Read-only Collector: current and previously connected USB and Bluetooth devices.
    Prints one JSON array of MigrationItem objects (Peripheral shape in details).
.NOTES
    Uses Get-PnpDevice (which also lists devices that are no longer present), with the registry
    as a fallback for USB and as the source of Bluetooth vendor and product identifiers.
    details.connected is true for devices currently present. Exit 1 when no source can be read.
#>
. (Join-Path $PSScriptRoot '_common.ps1')

function Get-UsbIds {
    param([string]$InstanceId)
    if ($InstanceId -match 'VID_([0-9A-Fa-f]{4})&PID_([0-9A-Fa-f]{4})') {
        return @{ Vendor = $Matches[1].ToLowerInvariant(); Product = $Matches[2].ToLowerInvariant() }
    }
    return $null
}

function Get-BluetoothRegistryIds {
    # Maps lowercase 12-digit device address to @{ Vendor; Product } where Windows recorded them.
    $map = @{}
    $root = 'HKLM:\SYSTEM\CurrentControlSet\Services\BTHPORT\Parameters\Devices'
    try {
        foreach ($k in Get-ChildItem -LiteralPath $root -ErrorAction Stop) {
            try {
                $p = Get-ItemProperty -LiteralPath $k.PSPath -ErrorAction Stop
                $vid = $p.PSObject.Properties['VID']; $pid_ = $p.PSObject.Properties['PID']
                if ($vid -and $pid_) {
                    $map[$k.PSChildName.ToLowerInvariant()] = @{
                        Vendor  = ('{0:x4}' -f [int]$vid.Value)
                        Product = ('{0:x4}' -f [int]$pid_.Value)
                    }
                }
            } catch { }
        }
    } catch { }
    return $map
}

function New-PeripheralItem {
    param([string]$Bus, [string]$Name, [string]$InstanceId, [string]$Vendor, [string]$Product, [bool]$Connected, [string]$DeviceClass)
    $details = [ordered]@{
        bus        = $Bus
        instanceId = $InstanceId
        vendorId   = $Vendor
        productId  = $Product
        connected  = $Connected
        deviceClass = $DeviceClass
    }
    return ConvertTo-MigrationItem -Kind 'peripheral' -Category 'Peripherals' -Name $Name -Source 'pnp' -Key $InstanceId -Details $details
}

try {
    $items = @()
    $seen = @{}
    $pnpOk = $false
    if (Test-CommandAvailable 'Get-PnpDevice') {
        $devices = @(Get-PnpDevice -ErrorAction Stop)   # includes devices that are not currently present
        $pnpOk = $true
        $btIds = Get-BluetoothRegistryIds
        foreach ($d in $devices) {
            $iid = "$($d.InstanceId)"
            if (-not $iid) { continue }
            $name = if ($d.FriendlyName) { "$($d.FriendlyName)" } else { "$($d.Name)" }
            if (-not $name) { continue }
            $connected = ("$($d.Status)" -eq 'OK') -or ($d.PSObject.Properties['Present'] -and $d.Present -eq $true)
            if ($iid -match '^USB\\VID_' -and $iid -notmatch '&MI_[0-9A-Fa-f]{2}') {
                if ($name -match 'Root Hub|Generic USB Hub|USB Hub$') { continue }
                $ids = Get-UsbIds $iid
                if ($seen.ContainsKey($iid.ToLowerInvariant())) { continue }
                $seen[$iid.ToLowerInvariant()] = $true
                $items += New-PeripheralItem -Bus 'usb' -Name $name -InstanceId $iid -Vendor $ids.Vendor -Product $ids.Product -Connected $connected -DeviceClass "$($d.Class)"
            } elseif ($iid -match '^(BTHENUM|BTHLE)\\DEV_([0-9A-Fa-f]{12})') {
                if ($seen.ContainsKey($iid.ToLowerInvariant())) { continue }
                $seen[$iid.ToLowerInvariant()] = $true
                $addr = $Matches[2].ToLowerInvariant()
                $v = $null; $p = $null
                if ($btIds.ContainsKey($addr)) { $v = $btIds[$addr].Vendor; $p = $btIds[$addr].Product }
                $items += New-PeripheralItem -Bus 'bluetooth' -Name $name -InstanceId $iid -Vendor $v -Product $p -Connected $connected -DeviceClass "$($d.Class)"
            }
        }
    }
    if (-not $pnpOk) {
        # Fallback: the USB enumeration hive lists every device that was ever connected.
        Write-CollectorWarning 'Get-PnpDevice unavailable; reading USB devices from the registry only.'
        $usbRoot = 'HKLM:\SYSTEM\CurrentControlSet\Enum\USB'
        foreach ($devKey in Get-ChildItem -LiteralPath $usbRoot -ErrorAction Stop) {
            if ($devKey.PSChildName -notmatch '^VID_[0-9A-Fa-f]{4}&PID_[0-9A-Fa-f]{4}$') { continue }
            $ids = Get-UsbIds $devKey.PSChildName
            foreach ($inst in Get-ChildItem -LiteralPath $devKey.PSPath -ErrorAction SilentlyContinue) {
                $props = Get-ItemProperty -LiteralPath $inst.PSPath -ErrorAction SilentlyContinue
                $name = "$($props.FriendlyName)"
                if (-not $name -and $props.DeviceDesc) { $name = ("$($props.DeviceDesc)" -split ';')[-1] }
                if (-not $name) { continue }
                $iid = "USB\$($devKey.PSChildName)\$($inst.PSChildName)"
                $items += New-PeripheralItem -Bus 'usb' -Name $name -InstanceId $iid -Vendor $ids.Vendor -Product $ids.Product -Connected $false -DeviceClass "$($props.Class)"
            }
        }
    }
    Write-MigrationJson $items
    exit 0
} catch {
    Stop-Collector "Peripheral collector failed: $($_.Exception.Message)"
}
