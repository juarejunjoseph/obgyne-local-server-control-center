param(
  [int]$PortalPort = 8780
)

$ErrorActionPreference = "Stop"

Write-Host "Configuring Windows Firewall for OB-Gyne Local Server Control Center..."

# Remove existing rules if present to keep idempotent
netsh advfirewall firewall delete rule name="OB-Gyne Clinic Portal" | Out-Null
netsh advfirewall firewall delete rule name="OB-Gyne mDNS Discovery" | Out-Null

# Allow inbound TCP on PortalPort (8780) for local clinic LAN
netsh advfirewall firewall add rule `
  name="OB-Gyne Clinic Portal" `
  dir=in `
  action=allow `
  protocol=TCP `
  localport=$PortalPort `
  profile=private,domain | Out-Null

# Allow inbound UDP on port 5353 for mDNS (obgyne-clinic.local)
netsh advfirewall firewall add rule `
  name="OB-Gyne mDNS Discovery" `
  dir=in `
  action=allow `
  protocol=UDP `
  localport=5353 `
  profile=private,domain | Out-Null

Write-Host "Windows Firewall rules configured: TCP $PortalPort and UDP 5353 (mDNS)."
