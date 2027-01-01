; Установщик WISP VPN. Собирает pack/build.js, он передаёт Version и Node.
#define Root AddBackslash(SourcePath) + "..\"
; Для проверок рядом с рабочей копией: ISCC /DDir=... /DHost=...
#ifndef Dir
#define Dir "WISP-VPN"
#endif
#ifndef Host
#define Host "com.wisp.browser"
#endif

[Setup]
AppId={#Dir}-browser
AppName=WISP VPN
AppVersion={#Version}
AppVerName=WISP VPN {#Version}
AppPublisher=WISP
AppPublisherURL=https://mywisp.uk
AppSupportURL=https://github.com/KimberlyWay/wisp-browser
VersionInfoVersion={#Version}
VersionInfoDescription=Установка WISP VPN для браузера
; Папка всегда одна: по этому пути браузер помнит расширение.
DefaultDirName={localappdata}\{#Dir}
UsePreviousAppDir=no
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
DisableWelcomePage=no
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
CloseApplications=no
SetupMutex={#Dir}-setup
UninstallDisplayIcon={app}\wisp.ico
SetupIconFile=look\wisp.ico
OutputBaseFilename=WISP-VPN
Compression=lzma2/ultra64
SolidCompression=yes
LZMAUseSeparateProcess=yes
WizardStyle=modern dark windows11 hidebevels
WizardBackColor=#0f0a1a
WizardBackImageFile=look\back.png
WizardImageFile=
WizardSmallImageFile=

[Languages]
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"

[Messages]
SetupAppTitle=WISP VPN
SetupWindowTitle=WISP VPN
UninstallAppFullTitle=WISP VPN
ConfirmUninstall=Удалить WISP VPN с этого компьютера?%n%nРасширение останется в браузере, его нужно убрать отдельно: страница расширений, WISP VPN, «Удалить».
WizardUninstalling=Удаление
UninstallStatusLabel=Это займёт несколько секунд.
StatusUninstalling=Удаляем WISP VPN
UninstalledAll=WISP VPN удалён с компьютера.%n%nЕсли расширение ещё есть в браузере, уберите его на странице расширений.
ExitSetupTitle=WISP VPN
ExitSetupMessage=Установка ещё не закончена. Выйти?

[Dirs]
Name: "{app}"; Flags: uninsalwaysuninstall

[InstallDelete]
; остатки версии 0.4.4, которая ставилась из архива
Type: files; Name: "{app}\setup.js"

[Files]
Source: "look\title.ttf"; Flags: dontcopy
Source: "look\logo.png"; Flags: dontcopy
Source: "look\button.png"; Flags: dontcopy
Source: "{#Node}"; DestDir: "{app}"; DestName: "node.exe"; Flags: ignoreversion; Check: Changed('node.exe', '{#GetSHA256OfFile(Node)}')
Source: "{#Root}bin\xray.exe"; DestDir: "{app}\bin"; Flags: ignoreversion; Check: Changed('bin\xray.exe', '{#GetSHA256OfFile(Root + "bin\xray.exe")}')
Source: "{#Root}bin\geoip.dat"; DestDir: "{app}\bin"; Flags: ignoreversion; Check: Changed('bin\geoip.dat', '{#GetSHA256OfFile(Root + "bin\geoip.dat")}')
Source: "{#Root}bin\geosite.dat"; DestDir: "{app}\bin"; Flags: ignoreversion; Check: Changed('bin\geosite.dat', '{#GetSHA256OfFile(Root + "bin\geosite.dat")}')
Source: "{#Root}bin\LICENSE"; DestDir: "{app}\bin"; Flags: ignoreversion
Source: "{#Root}LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion
#if FileExists(ExtractFilePath(Node) + "LICENSE")
Source: "{#ExtractFilePath(Node)}LICENSE"; DestDir: "{app}"; DestName: "node-LICENSE.txt"; Flags: ignoreversion
#endif
Source: "{#Root}helper.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Root}links.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Root}update.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Root}mihomo.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "host.cmd"; DestDir: "{app}"; Flags: ignoreversion
Source: "com.wisp.browser.json"; DestDir: "{app}"; DestName: "{#Host}.json"; Flags: ignoreversion
Source: "look\wisp.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Root}extension\*"; Excludes: "\manifest.json"; DestDir: "{app}\extension"; Flags: ignoreversion recursesubdirs createallsubdirs
; Номер версии появляется на диске последним: по нему расширение узнаёт, что установка закончена.
Source: "{#Root}extension\manifest.json"; DestDir: "{app}\extension"; DestName: "manifest.new"; Flags: ignoreversion

[Registry]
Root: HKCU; Subkey: "Software\Google\Chrome\NativeMessagingHosts\{#Host}"; ValueType: string; ValueData: "{app}\{#Host}.json"
Root: HKCU; Subkey: "Software\Microsoft\Edge\NativeMessagingHosts\{#Host}"; ValueType: string; ValueData: "{app}\{#Host}.json"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\data"
Type: filesandordirs; Name: "{app}\update"
Type: files; Name: "{app}\bin\prizrak-core.exe"
Type: files; Name: "{app}\bin\prizrak-core.txt"
Type: files; Name: "{app}\bin\Model.bin"
Type: files; Name: "{app}\extension\manifest.json"
Type: files; Name: "{app}\hwid.txt"

[Code]
const
  Paper = $FFF5FA;   // цвета записаны как BGR
  Dim = $A89AA0;
  Lilac = $F983C0;

type
  TState = (sNew, sUpdate, sAgain);

var
  State: TState;
  Logo, Button: TBitmapImage;
  Title, Text, Hint, Note, Action: TLabel;
  Steps: array of TControl;
  Page, Folder: TNewEdit;
  More: TNewButton;
  Track, Fill: TPanel;
  Broken, InBrowser: Boolean;

function AddFontResourceEx(Name: String; Flags, Reserved: Cardinal): Integer;
  external 'AddFontResourceExW@gdi32.dll stdcall setuponly';
function SendMessage(Wnd: HWND; Msg: Cardinal; W, L: Longint): Longint;
  external 'SendMessageW@user32.dll stdcall setuponly';

// ---------- файлы и процессы ----------

function Changed(Name, Hash: String): Boolean;
var
  Path: String;
begin
  Path := ExpandConstant('{app}\') + Name;
  Result := True;
  if FileExists(Path) then
    try
      Result := CompareText(GetSHA256OfFile(Path), Hash) <> 0;
    except
    end;
end;

// Сколько наших процессов ещё работает. Чужие node.exe и xray.exe не трогаем: смотрим на папку.
function Running(Stop: Boolean): Integer;
var
  Locator, Service, List, Item: Variant;
  I: Integer;
  App, Path: String;
begin
  Result := 0;
  App := Lowercase(ExpandConstant('{app}\'));
  try
    Locator := CreateOleObject('WbemScripting.SWbemLocator');
    Service := Locator.ConnectServer('.', 'root\cimv2');
    List := Service.ExecQuery('SELECT * FROM Win32_Process WHERE Name = ''node.exe'' OR Name = ''xray.exe'' OR Name = ''prizrak-core.exe''');
    for I := 0 to List.Count - 1 do begin
      Item := List.ItemIndex(I);
      if VarIsNull(Item.ExecutablePath) then Continue;
      Path := Item.ExecutablePath;
      if Pos(App, Lowercase(Path)) <> 1 then Continue;
      Result := Result + 1;
      if Stop then Item.Terminate(0);
    end;
  except
    Log('Процессы не проверить: ' + GetExceptionMessage);
  end;
end;

// Сначала убираем запись о помощнике, иначе браузер тут же запустит его снова.
procedure Unregister;
var
  Keys: TArrayOfString;
  I: Integer;
  Value: String;
begin
  Keys := ['Software\Google\Chrome', 'Software\Microsoft\Edge'];
  for I := 0 to 1 do begin
    Keys[I] := Keys[I] + '\NativeMessagingHosts\{#Host}';
    if RegQueryStringValue(HKCU, Keys[I], '', Value) and (CompareText(Value, ExpandConstant('{app}\{#Host}.json')) = 0) then
      RegDeleteKeyIncludingSubkeys(HKCU, Keys[I]);
  end;
end;

function StopHelper: Boolean;
var
  I: Integer;
begin
  Unregister;
  for I := 1 to 20 do begin
    Result := Running(True) = 0;
    if Result then Exit;
    Sleep(250);
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  // Помощника запускает только расширение. Работает — значит, оно точно есть в браузере.
  // Не работает — неизвестно: VPN выключен, браузер закрыт или расширение убрали.
  InBrowser := Running(False) > 0;
  if not (Changed('node.exe', '{#GetSHA256OfFile(Node)}') or Changed('bin\xray.exe', '{#GetSHA256OfFile(Root + "bin\xray.exe")}')) then Exit;
  while not StopHelper do
    if SuppressibleMsgBox('VPN ещё работает. Закройте браузер и нажмите «Повтор».', mbError, MB_RETRYCANCEL, IDCANCEL) = IDCANCEL then begin
      Result := 'Файлы заняты. Закройте браузер и запустите установку ещё раз.';
      Exit;
    end;
end;

function Starts(Name, Args: String): Boolean;
var
  Code: Integer;
begin
  Result := Exec(ExpandConstant('{app}\') + Name, Args, '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
  if not Result then Log(Name + ' не запустился: ' + IntToStr(Code));
end;

procedure CurStepChanged(Step: TSetupStep);
begin
  if Step <> ssPostInstall then Exit;
  Broken := not (Starts('bin\xray.exe', 'version') and Starts('node.exe', '--version'));
  DeleteFile(ExpandConstant('{app}\extension\manifest.json'));
  RenameFile(ExpandConstant('{app}\extension\manifest.new'), ExpandConstant('{app}\extension\manifest.json'));
end;

function GetCustomSetupExitCode: Integer;
begin
  if Broken then Result := 20;
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
begin
  if Step = usUninstall then StopHelper;
end;

// ---------- окно ----------

function AddLabel(X, Y, W, H, Size: Integer; Color: TColor; Caption: String): TLabel;
begin
  Result := TLabel.Create(WizardForm);
  Result.Parent := WizardForm;
  Result.AutoSize := False;
  Result.WordWrap := True;
  Result.Transparent := True;
  Result.SetBounds(ScaleX(X), ScaleY(Y), ScaleX(W), ScaleY(H));
  Result.Font.Size := Size;
  Result.Font.Color := Color;
  Result.StyleElements := Result.StyleElements - [seFont];
  Result.Caption := Caption;
end;

procedure AddStep(Control: TControl);
begin
  SetArrayLength(Steps, GetArrayLength(Steps) + 1);
  Steps[GetArrayLength(Steps) - 1] := Control;
end;

procedure CopyClick(Sender: TObject);
var
  Edit: TNewEdit;
  I: Integer;
begin
  if TNewButton(Sender).Tag = 1 then Edit := Page else Edit := Folder;
  Edit.SelectAll;
  SendMessage(Edit.Handle, $0301, 0, 0); // WM_COPY
  Edit.SelLength := 0;
  for I := 0 to GetArrayLength(Steps) - 1 do
    if Steps[I] is TNewButton then TNewButton(Steps[I]).Caption := 'Скопировать';
  TNewButton(Sender).Caption := 'Скопировано';
end;

function AddCopy(Y, Number: Integer; Value: String): TNewEdit;
var
  Button: TNewButton;
begin
  Result := TNewEdit.Create(WizardForm);
  Result.Parent := WizardForm;
  Result.SetBounds(ScaleX(72), ScaleY(Y), ScaleX(330), ScaleY(25));
  Result.ReadOnly := True;
  Result.Text := Value;
  AddStep(Result);
  Button := TNewButton.Create(WizardForm);
  Button.Parent := WizardForm;
  Button.SetBounds(ScaleX(410), ScaleY(Y - 1), ScaleX(112), ScaleY(27));
  Button.Caption := 'Скопировать';
  Button.Tag := Number;
  Button.OnClick := @CopyClick;
  AddStep(Button);
end;

procedure AddNumbered(Y, H, Number: Integer; Caption: String);
var
  L: TLabel;
begin
  L := AddLabel(40, Y - 4, 28, 26, 13, Lilac, IntToStr(Number));
  L.Font.Name := 'WISP Title';
  AddStep(L);
  AddStep(AddLabel(72, Y, 450, H, 10, Paper, Caption));
end;

procedure Show(Name, Body: String; WithLogo, WithSteps: Boolean);
var
  I: Integer;
begin
  Logo.Visible := WithLogo;
  if WithLogo then Title.Top := ScaleY(158) else Title.Top := ScaleY(26);
  if WithLogo then Title.Font.Size := 20 else Title.Font.Size := 15;
  Title.Caption := Name;
  Text.Caption := Body;
  Text.Visible := not WithSteps;
  Note.Visible := WithSteps;
  Hint.Visible := False;
  More.Visible := False;
  for I := 0 to GetArrayLength(Steps) - 1 do Steps[I].Visible := WithSteps;
end;

function AddPicture(Name: String; X, Y, W, H: Integer): TBitmapImage;
begin
  ExtractTemporaryFile(Name);
  Result := TBitmapImage.Create(WizardForm);
  Result.Parent := WizardForm;
  Result.SetBounds(ScaleX(X), ScaleY(Y), ScaleX(W), ScaleY(H));
  Result.Stretch := True;
  Result.BackColor := clNone;
  Result.PngImage.LoadFromFile(ExpandConstant('{tmp}\') + Name);
end;

function AddBar(W: Integer; Color: TColor): TPanel;
begin
  Result := TPanel.Create(WizardForm);
  Result.Parent := WizardForm;
  Result.StyleElements := [];
  Result.BevelOuter := bvNone;
  Result.ParentBackground := False;
  Result.Color := Color;
  Result.SetBounds(ScaleX(110), ScaleY(270), ScaleX(W), ScaleY(5));
end;

procedure CurInstallProgressChanged(Now, Max: Integer);
begin
  if Max > 0 then Fill.Width := Round(1.0 * Track.Width * Now / Max);
end;

procedure NextClick(Sender: TObject);
begin
  if WizardForm.CurPageID = wpPreparing then WizardForm.Close
  else WizardForm.NextButton.OnClick(WizardForm.NextButton);
end;

procedure CancelButtonClick(PageID: Integer; var Cancel, Confirm: Boolean);
begin
  Confirm := PageID = wpInstalling;
end;

procedure ShowSteps(Sender: TObject);
begin
  Show('Осталось добавить в браузер', '', False, True);
end;

// Файлы обновились, но расширение могли убрать из браузера: шаги показываем сразу.
procedure ShowCheck;
begin
  if State = sUpdate then Show('Обновлено', '', False, True) else Show('Файлы на месте', '', False, True);
  Title.Top := ScaleY(14);
  Hint.Visible := True;
end;

procedure InitializeWizard;
var
  Before: AnsiString;
begin
  ExtractTemporaryFile('title.ttf');
  AddFontResourceEx(ExpandConstant('{tmp}\title.ttf'), $10, 0); // только для этого окна

  if FileExists(ExpandConstant('{localappdata}\{#Dir}\hwid.txt')) then begin
    State := sUpdate;
    if LoadStringFromFile(ExpandConstant('{localappdata}\{#Dir}\extension\manifest.json'), Before)
      and (Pos('"version": "{#Version}"', String(Before)) > 0) then State := sAgain;
  end;

  WizardForm.ClientWidth := ScaleX(560);
  WizardForm.ClientHeight := ScaleY(440);
  WizardForm.Position := poScreenCenter;
  WizardForm.OuterNotebook.Visible := False;
  WizardForm.CancelButton.Visible := False;
  WizardForm.BackButton.Visible := False;

  Logo := AddPicture('logo.png', 232, 48, 96, 96);

  Title := AddLabel(20, 158, 520, 40, 20, Paper, '');
  Title.Alignment := taCenter;
  Title.Font.Name := 'WISP Title';
  Text := AddLabel(70, 206, 420, 90, 11, Paper, '');
  Text.Alignment := taCenter;

  Hint := AddLabel(20, 46, 520, 20, 9, Lilac, 'WISP VPN уже есть в браузере? Просто откройте его окошко. Если нет, добавьте:');
  Hint.Alignment := taCenter;

  AddNumbered(74, 20, 1, 'Откройте новую вкладку и вставьте в адресную строку:');
  Page := AddCopy(98, 1, 'chrome://extensions');
  AddNumbered(138, 20, 2, 'Включите «Режим разработчика»: в Chrome справа вверху, в Edge слева.');
  AddNumbered(172, 40, 3, 'Нажмите «Загрузить распакованное расширение», вставьте в поле «Папка» этот путь и нажмите «Выбор папки»:');
  Folder := AddCopy(214, 2, ExpandConstant('{localappdata}\{#Dir}\extension'));
  AddNumbered(254, 40, 4, 'Нажмите на кусочек пазла возле адресной строки, откройте WISP VPN и вставьте ссылку подписки.');
  Note := AddLabel(72, 306, 450, 40, 9, Dim, 'Режим разработчика не выключайте: без него расширение отключится.');

  More := TNewButton.Create(WizardForm);
  More.Parent := WizardForm;
  More.SetBounds(ScaleX(170), ScaleY(316), ScaleX(220), ScaleY(30));
  More.Caption := 'Расширения нет в браузере?';
  More.OnClick := @ShowSteps;

  Track := AddBar(340, $3A2229);
  Fill := AddBar(0, $F755A8);

  // Своя кнопка поверх окна. Настоящая спрятана за краем, чтобы работал Enter.
  Button := AddPicture('button.png', 180, 374, 200, 40);
  Button.Cursor := crHand;
  Button.OnClick := @NextClick;
  Action := AddLabel(180, 384, 200, 22, 11, clWhite, '');
  Action.Alignment := taCenter;
  Action.Font.Style := [fsBold];
  Action.Cursor := crHand;
  Action.OnClick := @NextClick;
end;

procedure CurPageChanged(PageID: Integer);
begin
  WizardForm.CancelButton.Visible := False;
  WizardForm.BackButton.Visible := False;
  Track.Visible := PageID = wpInstalling;
  Fill.Visible := Track.Visible;
  WizardForm.NextButton.Left := -ScaleX(1000);
  Button.Visible := PageID <> wpInstalling;
  Action.Visible := Button.Visible;
  case PageID of
    wpWelcome: begin
      case State of
        sNew: Show('WISP VPN', 'VPN для Chrome и Edge. Через него пойдёт только браузер, остальные программы работают как обычно.', True, False);
        sUpdate: Show('WISP VPN', 'Обновим до версии {#Version}. Подписки и настройки останутся.', True, False);
        sAgain: Show('WISP VPN', 'Версия {#Version} уже стоит. Можно поставить её заново: подписки и настройки останутся.', True, False);
      end;
      case State of
        sNew: Action.Caption := 'Установить';
        sUpdate: Action.Caption := 'Обновить';
        sAgain: Action.Caption := 'Поставить заново';
      end;
    end;
    wpPreparing: begin
      Action.Caption := 'Закрыть';
      Show('Не получилось', WizardForm.PreparingLabel.Caption, True, False);
    end;
    wpInstalling: Show('WISP VPN', 'Копируем файлы', True, False);
    wpFinished: begin
      Action.Caption := 'Готово';
      if Broken then
        Show('Файлы не запускаются', 'Скорее всего, помешал антивирус. Верните из карантина xray.exe и node.exe, добавьте в исключения папку' + #13#10 + ExpandConstant('{app}') + #13#10 + 'и запустите установку ещё раз.', True, False)
      else if State = sNew then
        ShowSteps(nil)
      else if not InBrowser then
        ShowCheck
      else begin
        if State = sUpdate then
          Show('Обновлено', 'Откройте окошко WISP VPN в браузере: оно закроется и обновит расширение. Потом откройте его ещё раз.', True, False)
        else
          Show('Готово', 'Файлы на месте. Если окошко WISP VPN просит помощника, нажмите в нём «Проверить».', True, False);
        More.Visible := True;
      end;
    end;
  end;
  WizardForm.NextButton.Caption := Action.Caption;
end;
