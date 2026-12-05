!macro customInstall
  ; Configure Windows Firewall inbound rules for OB-Gyne Clinic Portal (TCP 8780) and mDNS (UDP 5353)
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="OB-Gyne Clinic Portal"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="OB-Gyne mDNS Discovery"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="OB-Gyne Clinic Portal" dir=in action=allow protocol=TCP localport=8780 profile=private,domain'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="OB-Gyne mDNS Discovery" dir=in action=allow protocol=UDP localport=5353 profile=private,domain'
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="OB-Gyne Clinic Portal"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="OB-Gyne mDNS Discovery"'
!macroend
