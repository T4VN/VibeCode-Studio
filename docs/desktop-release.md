# Phát hành Vibecode Desktop

Bản Desktop phát hành qua **GitHub Releases**. Mỗi đợt có thêm gói `.msix` để nộp lên **Microsoft Store**. Không phát hành qua Mac App Store. Mỗi đợt phát hành dùng chung một số phiên bản thống nhất với extension `t4vn.vibecode-studio` (ví dụ `1.0.1`, `1.1.0`, `1.3.0`) và đính kèm luôn file `.vsix` cùng bộ cài các hệ điều hành.

| Nền tảng / Gói | Tệp đính kèm trên GitHub Release | Tự cập nhật |
|---|---|---|
| Windows x64 (Installer) | `Vibecode-Studio-Setup-x64-<version>.exe` | Có |
| Windows x64 (Microsoft Store) | `Vibecode-Studio-Store-x64-<version>.msix` | Qua Microsoft Store |
| macOS Apple Silicon | `Vibecode-Studio-macOS-arm64-<version>.dmg` | Có |
| Ubuntu, Debian x64 | `Vibecode-Studio-linux-x64-<version>.deb` | Chỉ báo có bản mới |
| VS Code / Open VSX | `vibecode-studio-<version>.vsix` | Qua Marketplace |

Không có bản cho Mac chip Intel. Muốn thêm lại, thêm `macos-latest` với `darwin-x64` vào `matrix` của workflow.

File `Vibecode-Studio-darwin-*.zip` dành cho bộ cập nhật tự động trên Mac, người dùng không cần tải trực tiếp.

## Số phiên bản thống nhất (App + Extension)

Vibecode Studio Desktop và extension `t4vn.vibecode-studio` **luôn dùng chung một số phiên bản `x.y.z`** khai báo trong `package.json` gốc (ví dụ `1.3.0`):

- **Phiên bản sản phẩm (`product.version`)**: `1.3.0` - hiển thị trong `Help -> About`, `vibecode --version`, tên file bộ cài, tag GitHub Release `desktop-v1.3.0` và `latest.json` của bộ tự cập nhật.
- **Phiên bản nhân Code-OSS (`product.vscodeVersion`)**: giữ nguyên theo bản VSCodium nền (ví dụ `1.143.17232`) cho bước kiểm tra `engines.vscode` và `vscode.version` API để toàn bộ extension VS Code / Open VSX cài đặt và kích hoạt bình thường.

Trước mỗi đợt phát hành bản mới (ví dụ lên `1.3.0`), đồng bộ phiên bản trên toàn bộ monorepo bằng một lệnh duy nhất tại thư mục gốc:

```powershell
npm run version:sync -- 1.3.0
```

Lệnh này cập nhật đồng loạt (UTF-8 không BOM) tất cả các file `package.json` trong workspace và đường dẫn `vibecode-studio-<version>.vsix` trong `apps/desktop/extensions-manifest.json`. Nếu số phiên bản đó đã phát hành rồi, `resolve-release.mjs` sẽ dừng ngay từ bước đầu và nhắc chạy `npm run version:sync -- <next>`.

## Chuẩn bị một lần: ký macOS

1. Tạo chứng chỉ **Developer ID Application** trong Apple Developer -> Certificates. Chỉ chủ tài khoản tạo được. Chứng chỉ của Mac App Store không dùng thay được.
2. Xuất chứng chỉ **kèm private key** ra file `.p12` có mật khẩu.
3. Tạo **Team API key** trong App Store Connect -> Users and Access -> Integrations, rồi tải file `.p8`.
4. Thêm đủ 5 secret sau trong GitHub -> Settings -> Secrets and variables -> Actions:

| Secret | Giá trị |
|---|---|
| `APPLE_DEVELOPER_ID_P12_BASE64` | File `.p12` mã hóa base64 |
| `APPLE_DEVELOPER_ID_P12_PASSWORD` | Mật khẩu của file `.p12` |
| `APPLE_API_KEY_P8_BASE64` | File `.p8` mã hóa base64 |
| `APPLE_API_KEY_ID` | Key ID |
| `APPLE_API_ISSUER_ID` | Issuer ID |

Lệnh PowerShell sau chép nội dung base64 của file vào clipboard:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\duong-dan\file.p12")) | Set-Clipboard
```

Không commit các file này. Khi thiếu bất kỳ secret nào trong 5 secret trên, workflow vẫn build Windows và Linux, và bỏ qua macOS.

## Chuẩn bị một lần: ký Windows miễn phí qua SignPath (Open Source MIT)

Dự án tuân thủ chính sách ký mã nguồn mở tại [`SECURITY.md#code-signing-policy`](../SECURITY.md#code-signing-policy) (*Free code signing provided by SignPath.io, certificate by SignPath Foundation*).

1. Đăng ký tài khoản **SignPath Foundation (Open Source)** cho repo `T4VN/VibeCode-Studio`, tạo Project và Signing Policy gắn với workflow `.github/workflows/release-desktop.yml`.
2. Thêm đủ 4 secret sau trong GitHub -> Settings -> Secrets and variables -> Actions:

| Secret | Giá trị |
|---|---|
| `SIGNPATH_API_TOKEN` | API token của CI user trên SignPath |
| `SIGNPATH_ORGANIZATION_ID` | Organization ID trên SignPath |
| `SIGNPATH_PROJECT_SLUG` | Project slug trên SignPath |
| `SIGNPATH_SIGNING_POLICY_SLUG` | Signing Policy slug cho release |

Khi đủ 4 secret, workflow `Release Desktop IDE` tự động nộp file `Vibecode-Studio-Setup-x64-<version>.exe` lên SignPath, kiểm tra chữ ký Authenticode (`Valid`), rồi đưa bản đã ký vào bản nháp Release. Khi thiếu secret (ví dụ trên fork hoặc build thử), workflow hiện thông báo và tiếp tục đóng gói bản chưa ký như bình thường.

## Phát hành lên Microsoft Store (Win32 `.exe` hoặc `.msix`, $0)

1. Đăng ký tài khoản **Individual Developer ($0)** tại [storedeveloper.microsoft.com](https://storedeveloper.microsoft.com) (không tốn phí đăng ký).
2. **Cách 1 — Gói `.msix` (Microsoft tự ký miễn phí $0, không cần chứng chỉ riêng):**
   - Trong Partner Center -> **Product management -> Product Identity**, lấy 3 giá trị và thêm vào GitHub -> Settings -> Secrets and variables -> Actions (tùy chọn; nếu bỏ trống, CI dùng mặc định `T4VN.VibecodeStudio` / `CN=T4VN` / `T4VN`):

| Secret (tùy chọn) | Giá trị từ Partner Center -> Product Identity |
|---|---|
| `MSIX_IDENTITY_NAME` | Package/Identity/Name (ví dụ `T4VN.VibecodeStudio`) |
| `MSIX_PUBLISHER` | Package/Identity/Publisher (ví dụ `CN=XXXXXXXX-...`) |
| `MSIX_PUBLISHER_DISPLAY_NAME` | Package/Properties/PublisherDisplayName (ví dụ `T4VN`) |

   - Tải tệp `Vibecode-Studio-Store-x64-<version>.msix` từ bản nháp Release và nộp trực tiếp lên Partner Center. Gói `.msix` tự động gỡ `updateUrl` khỏi `product.json` để tránh xung đột với cơ chế cập nhật của Microsoft Store.
   - Gói dùng hai quyền hạn chế, Partner Center sẽ hỏi lý do khi nộp. Microsoft có thể từ chối, nên hãy ghi rõ:

| Quyền | Lý do để điền (tiếng Anh) |
|---|---|
| `runFullTrust` | `Desktop code editor based on Code-OSS. It opens the user's projects, runs a terminal, and starts developer tools that the user installed.` |
| `unvirtualizedResources` | `Developer tools that the user installs from the built-in terminal are stored in AppData and must also work in other programs. Settings must stay the same when the user moves between the installer version and the Store version.` |

   - Nhờ `unvirtualizedResources`, app ghi thẳng vào AppData thật: dùng chung cài đặt với bản `.exe`, và công cụ cài từ terminal của app dùng được ở chương trình khác. Đổi lại, gỡ bản Store không xóa dữ liệu trong `%APPDATA%\Vibecode`, giống bản `.exe`.
   - Gói cần Windows 10 phiên bản 1903 (bản dựng 18362) trở lên: đó là bản đầu tiên hỗ trợ `unvirtualizedResources`. Đừng hạ `MinVersion` thấp hơn khi gói còn dùng quyền này. Chưa chạy thử trên Windows 1903. Trang tải về của website vẫn ghi mức của gói đang có trên Store, nên chỉ sửa trang sau khi bản mới được duyệt.
3. **Cách 2 — Gói Win32 `.exe`:**
   - Chọn tạo ứng dụng **Win32 (EXE)** và trỏ trực tiếp tới URL tải về `Vibecode-Studio-Setup-x64-<version>.exe` đã ký từ GitHub Releases.
   - Cấu hình cờ kiểm duyệt cho bộ cài Inno Setup:
     - **Cài đặt im lặng (Silent install):** `/VERYSILENT /NORESTART /SP-` (không tự mở app nhờ `skipifsilent`).
     - **Gỡ cài đặt im lặng (Silent uninstall):** `/VERYSILENT /NORESTART`.

## Quy trình phát hành

1. Tăng phiên bản thống nhất (nếu phát hành bản mới): `npm run version:sync -- 1.3.0`, cập nhật `packages/vscode-extension/CHANGELOG.md`, commit và push lên `main`.
2. GitHub → Actions → **Release Desktop IDE** → **Run workflow** trên `main`. Khi cả ba bản build xong, workflow tạo một **bản nháp** trong [Releases](https://github.com/T4VN/VibeCode-Studio/releases). Chỉ người có quyền ghi vào repo mới thấy.
3. Tải bộ cài từ bản nháp và cài thử. Đây chính là file người dùng sẽ tải.
4. Nếu ổn, mở bản nháp, sửa ghi chú nếu cần, giữ **Set as the latest release** rồi bấm **Publish release**. Nếu hỏng, xóa bản nháp.

Sau khi bấm Publish, workflow **Offer Desktop Update** tự chạy và cập nhật feed. Nếu nó lỗi, bấm **Re-run jobs**: trang tải vẫn dùng được, chỉ app đã cài chưa thấy bản mới.

Chạy lại workflow khi bản nháp cùng số phiên bản còn đó thì file trong bản nháp được thay bằng bản mới.

Đừng đổi tag của bản nháp và đừng chọn **Set as a pre-release**, vì feed sẽ không được cập nhật đúng.

App hỏi feed khoảng 30 giây sau khi mở, rồi mỗi giờ một lần, và báo bản mới ngay (bản gốc VSCodium chờ 5 ngày, script đóng gói bỏ thời gian chờ này). Khi có bản mới hơn (ví dụ `1.2.0` > `1.0.1`), máy Windows và macOS đã cài `1.0.1` tự tải và cập nhật; Linux chỉ báo có bản mới.

## Feed cập nhật

Feed là các file `latest.json` trong branch `desktop-updates`. Workflow tự tạo branch này ở lần phát hành đầu. Publish một bản nháp cũ không kéo feed lùi về bản cũ. Repo phải ở chế độ public thì app mới đọc được.

Để ngừng đưa ra một bản lỗi, revert commit mới nhất của branch `desktop-updates`. Máy đã cập nhật không tự hạ phiên bản, nên hãy tăng số phiên bản bằng `npm run version:sync` và phát hành bản sửa.

## Giới hạn hiện tại

- **Windows ký code tùy chọn qua SignPath.** Khi chưa cấu hình 4 secret `SIGNPATH_*`, SmartScreen có thể cảnh báo khi tải; sau khi bật SignPath Foundation OSS, bộ cài `.exe` được ký Authenticode hợp lệ tự động trong CI.
- **Windows cập nhật khi thoát app.** App tải trước, sau đó cài khi người dùng thoát hoặc bấm khởi động lại.
- **Linux chỉ báo có bản mới.** Nút **Update** tải file `.deb` bằng trình duyệt, người dùng tự cài. Chỉ có gói `.deb` cho máy x64.

## Build trên máy

```powershell
npm run build:desktop
```

```powershell
npm run package:windows --workspace=@vibecode/desktop
```

Cần [Inno Setup 6](https://jrsoftware.org/isdl.php). Để đóng gói thêm tệp Microsoft Store `.msix` trên máy Windows (cần Windows 10/11 SDK có `makeappx.exe`):

```powershell
npm run package:msix --workspace=@vibecode/desktop
```

Trên Ubuntu hoặc Debian, tạo gói `.deb` bằng:

```bash
npm run package:linux --workspace=@vibecode/desktop
```

Kết quả nằm trong `apps/desktop/out-distro/release/`.
