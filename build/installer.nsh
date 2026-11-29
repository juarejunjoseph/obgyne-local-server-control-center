!macro customInstall
  nsExec::ExecToLog '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="OB-Gyne Control Center Local Test (TCP 8780)"'
  Pop $0
  nsExec::ExecToLog '"$SYSDIR\netsh.exe" advfirewall firewall add rule name="OB-Gyne Control Center Local Test (TCP 8780)" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" protocol=TCP localport=8780 remoteip=LocalSubnet profile=private'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "The private-network firewall rule could not be created. The clinic app can still run on this PC. Ask your Windows administrator to allow this app on TCP 8780 for the Private profile and local subnet."
  ${EndIf}
!macroend

!macro customUnInstall
  nsExec::ExecToLog '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="OB-Gyne Control Center Local Test (TCP 8780)"'
  Pop $0
!macroend
