; Vibecode Studio per-user installer. Built by scripts/package-windows.mjs, which passes the defines.
#define AppName "Vibecode Studio"
#define ExeName "Vibecode.exe"

[Setup]
AppId={{{#AppGuid}}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=T4VN
AppPublisherURL=https://t4vn.com
AppUpdatesURL=https://github.com/T4VN/VibeCode-Studio/releases
VersionInfoVersion={#FileVersion}
DefaultDirName={userpf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
AppMutex={code:GetAppMutex}
SetupMutex={#MutexName}setup
CloseApplications=force
RestartApplications=no
SetupIconFile={#IconFile}
UninstallDisplayName={#AppName}
UninstallDisplayIcon={app}\{#ExeName}
WizardStyle=modern
Compression=lzma2/ultra64
SolidCompression=yes
LZMADictionarySize=65536
LZMAUseSeparateProcess=yes
LZMANumBlockThreads=2
SourceDir={#AppDir}
OutputDir={#OutDir}
OutputBaseFilename={#OutName}

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

; Remove program files from the previous version so that nothing stale is loaded after an update.
[InstallDelete]
Type: filesandordirs; Name: "{app}\locales"
Type: filesandordirs; Name: "{app}\resources\app\out"
Type: filesandordirs; Name: "{app}\resources\app\extensions"
Type: filesandordirs; Name: "{app}\resources\app\node_modules"
Type: filesandordirs; Name: "{app}\resources\app\node_modules.asar.unpacked"
Type: files; Name: "{app}\resources\app\node_modules.asar"
Type: filesandordirs; Name: "{app}\resources\app\node-compile-cache"

[Files]
Source: "*"; Excludes: "\resources\app\product.json,\resources\app\node-compile-cache"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#ProductJson}"; DestDir: "{app}\resources\app"; DestName: "product.json"; Flags: ignoreversion

[UninstallDelete]
Type: filesandordirs; Name: "{app}\resources\app\node-compile-cache"

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#ExeName}"; AppUserModelID: "{#AppUserModelId}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#ExeName}"; Tasks: desktopicon; AppUserModelID: "{#AppUserModelId}"

[Registry]
Root: HKCU; Subkey: "Software\Classes\AppUserModelId\{#AppUserModelId}"; ValueType: string; ValueName: "DisplayName"; ValueData: "{#AppName}"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\AppUserModelId\{#AppUserModelId}"; ValueType: string; ValueName: "IconUri"; ValueData: "{app}\resources\app\extensions\t4vn.vibecode-studio\media\icon.png"
Root: HKCU; Subkey: "Software\Classes\AppUserModelId\{#AppUserModelId}"; ValueType: dword; ValueName: "ShowInSettings"; ValueData: "1"

[Run]
Filename: "{app}\{#ExeName}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent
Filename: "{app}\{#ExeName}"; Parameters: "{code:GetRelaunchArgs}"; Flags: nowait postinstall skipifnotsilent; Check: ShouldRelaunch

[Code]
{ The updater inside the app starts this installer while the app is still running:
    /verysilent /update="<flag>" /cancel="<flag>" /sessionend="<flag>" /relaunchargs="<file>"
  Setup signals "<mutex>-ready", which makes the app offer "Restart to Update", and waits for the
  app to exit. The app deletes the /update flag file only when the user chose to restart. }

function IsAppUpdate: Boolean;
begin
  Result := ExpandConstant('{param:update|}') <> '';
end;

function FlagExists(const Param: String): Boolean;
var
  FileName: String;
begin
  FileName := ExpandConstant(Param);
  Result := (FileName <> '') and FileExists(FileName);
end;

function GetAppMutex(Param: String): String;
begin
  if IsAppUpdate then
    Result := ''
  else
    Result := '{#MutexName}';
end;

function ShouldRelaunch: Boolean;
begin
  { "runcode" is what the app passes when it starts a silent update after it has already quit. }
  if IsAppUpdate then
    Result := not FlagExists('{param:update|}')
  else
    Result := Pos('runcode', Lowercase(ExpandConstant('{param:mergetasks|}'))) > 0;
end;

function GetRelaunchArgs(Param: String): String;
var
  FileName: String;
  Args: AnsiString;
begin
  Result := '';
  FileName := ExpandConstant('{param:relaunchargs|}');
  if (FileName <> '') and FileExists(FileName) and LoadStringFromFile(FileName, Args) then
    Result := UTF8Decode(Args);
end;

function IsLocked(const FileName: String): Boolean;
var
  Stream: TFileStream;
begin
  Result := False;
  if not FileExists(FileName) then
    exit;
  try
    Stream := TFileStream.Create(FileName, fmOpenReadWrite or fmShareExclusive);
    Stream.Free;
  except
    Result := True;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Attempts: Integer;
begin
  Result := '';
  if not IsAppUpdate then
    exit;

  CreateMutex('{#MutexName}-ready');
  Log('Update is ready, waiting for the app to exit.');
  while CheckForMutexes('{#MutexName}') do
  begin
    if FlagExists('{param:cancel|}') then
    begin
      Result := 'The update was cancelled.';
      exit;
    end;
    Sleep(500);
  end;

  { Never start replacing files while Windows is shutting down. }
  Sleep(1000);
  if FlagExists('{param:sessionend|}') then
  begin
    Result := 'Windows is shutting down.';
    exit;
  end;

  { Helper processes can outlive the main window for a moment. }
  Attempts := 0;
  while IsLocked(ExpandConstant('{app}\{#ExeName}')) do
  begin
    Attempts := Attempts + 1;
    if Attempts > 120 then
    begin
      Result := '{#AppName} is still running.';
      exit;
    end;
    Sleep(500);
  end;
end;
