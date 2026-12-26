# Phát hành Vibecode Desktop

Bản Desktop phát hành qua **GitHub Releases**, không qua Microsoft Store hay Mac App Store. Mỗi đợt phát hành dùng chung một số phiên bản thống nhất với extension `t4vn.vibecode-studio` (ví dụ `1.0.1`, `1.0.2`, `1.1.0`) và đính kèm luôn file `.vsix` cùng bộ cài các hệ điều hành.

| Nền tảng / Gói | Tệp đính kèm trên GitHub Release | Tự cập nhật |
|---|---|---|
| Windows x64 | `Vibecode-Studio-Setup-x64-<version>.exe` | Có |
| macOS Apple Silicon | `Vibecode-Studio-macOS-arm64-<version>.dmg` | Có |
| Ubuntu, Debian x64 | `Vibecode-Studio-linux-x64-<version>.deb` | Chưa |
| VS Code / Open VSX | `vibecode-studio-<version>.vsix` | Qua Marketplace |

Không có bản cho Mac chip Intel. Muốn thêm lại, thêm `macos-latest` với `darwin-x64` vào `matrix` của hai workflow.

File `Vibecode-Studio-darwin-*.zip` dành cho bộ cập nhật tự động trên Mac, người dùng không cần tải trực tiếp.

## Số phiên bản thống nhất (App + Extension)

Vibecode Studio Desktop và extension `t4vn.vibecode-studio` **luôn dùng chung một số phiên bản `x.y.z`** khai báo trong `package.json` gốc (ví dụ `1.0.1`):

- **Phiên bản sản phẩm (`product.version`)**: `1.0.1` - hiển thị trong `Help -> About`, `vibecode --version`, tên file bộ cài, tag GitHub Release `desktop-v1.0.1` và `latest.json` của bộ tự cập nhật.
- **Phiên bản nhân Code-OSS (`product.vscodeVersion`)**: giữ nguyên theo bản VSCodium nền (ví dụ `1.143.17232`) cho bước kiểm tra `engines.vscode` và `vscode.version` API để toàn bộ extension VS Code / Open VSX cài đặt và kích hoạt bình thường.

Trước mỗi đợt phát hành bản mới (ví dụ lên `1.0.2` hoặc `1.1.0`), đồng bộ phiên bản trên toàn bộ monorepo bằng một lệnh duy nhất tại thư mục gốc:

```powershell
npm run version:sync -- 1.0.2
```

Lệnh này cập nhật đồng loạt (UTF-8 không BOM) tất cả các file `package.json` trong workspace và đường dẫn `vibecode-studio-<version>.vsix` trong `apps/desktop/extensions-manifest.json`. Nếu quên tăng số phiên bản mà chạy phát hành với `publish: true`, `resolve-release.mjs` sẽ dừng ngay từ bước đầu và nhắc chạy `npm run version:sync -- <next>`.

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

## Quy trình phát hành

1. Tăng phiên bản thống nhất (nếu phát hành bản mới): `npm run version:sync -- 1.0.2`, cập nhật `packages/vscode-extension/CHANGELOG.md`, commit và push lên `main`.
2. Mở GitHub -> Actions -> **Release Desktop IDE** -> **Run workflow**, để trống ô `publish` nếu muốn tải bộ cài trong mục Artifacts về cài thử trước.
3. Chạy **Release Desktop IDE** với ô `publish` được chọn (giữ `append_run_number` ở mặc định `false` để dùng đúng phiên bản sạch `1.0.1` / `1.0.2`). Workflow tạo GitHub Release `desktop-v<version>` kèm `.exe`, `.dmg`, `.zip`, `.deb` và `.vsix`, sau đó mới cập nhật feed `desktop-updates`.

App kiểm tra feed khoảng 30 giây sau khi mở, rồi mỗi giờ một lần. Khi có bản mới hơn (ví dụ `1.0.2` > `1.0.1`), các máy đã cài `1.0.1` tự động tải và cập nhật.

## Feed cập nhật

Feed là các file `latest.json` trong branch `desktop-updates`. Workflow tự tạo branch này ở lần phát hành đầu. Repo phải ở chế độ public thì app mới đọc được.

Để ngừng đưa ra một bản lỗi, revert commit mới nhất của branch `desktop-updates`. Máy đã cập nhật không tự hạ phiên bản, nên hãy tăng số phiên bản bằng `npm run version:sync` và phát hành bản sửa.

## Giới hạn hiện tại

- **Windows chưa ký code.** SmartScreen có thể cảnh báo khi tải. Cần chứng chỉ ký code riêng cho Windows.
- **Windows cập nhật khi thoát app.** App tải trước, sau đó cài khi người dùng thoát hoặc bấm khởi động lại.
- **Linux chưa có tự cập nhật**, và chỉ có gói `.deb` cho máy x64. Người dùng tải và cài bản mới bằng tay.

## Build trên máy

```powershell
npm run build:desktop
```

```powershell
npm run package:windows --workspace=@vibecode/desktop
```

Cần [Inno Setup 6](https://jrsoftware.org/isdl.php). Trên Ubuntu hoặc Debian, tạo gói `.deb` bằng:

```bash
npm run package:linux --workspace=@vibecode/desktop
```

Kết quả nằm trong `apps/desktop/out-distro/release/`.
