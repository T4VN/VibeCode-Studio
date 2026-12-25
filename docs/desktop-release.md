# Phát hành Vibecode Desktop

Bản Desktop phát hành qua **GitHub Releases**, không qua Microsoft Store hay Mac App Store.

| Nền tảng | Người dùng tải | Tự cập nhật |
|---|---|---|
| Windows x64 | `Vibecode-Studio-Setup-x64-<version>.exe` | Có |
| macOS Apple Silicon | `Vibecode-Studio-macOS-arm64-<version>.dmg` | Có |
| Ubuntu, Debian x64 | `Vibecode-Studio-linux-x64-<version>.deb` | Chưa |

Không có bản cho Mac chip Intel. Muốn thêm lại, thêm `macos-latest` với `darwin-x64` vào `matrix` của hai workflow.

File `Vibecode-Studio-darwin-*.zip` dành cho bộ cập nhật trên Mac, người dùng không cần tải.

## Chuẩn bị một lần: ký macOS

1. Tạo chứng chỉ **Developer ID Application** trong Apple Developer → Certificates. Chỉ chủ tài khoản tạo được. Chứng chỉ của Mac App Store không dùng thay được.
2. Xuất chứng chỉ **kèm private key** ra file `.p12` có mật khẩu.
3. Tạo **Team API key** trong App Store Connect → Users and Access → Integrations, rồi tải file `.p8`.
4. Thêm các secret sau trong GitHub → Settings → Secrets and variables → Actions:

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

Không commit các file này. Khi chưa có secret, workflow vẫn build Windows và Linux, và bỏ qua macOS.

## Phát hành

1. GitHub → Actions → **Release Desktop IDE** → **Run workflow** trên `main`. Khi cả ba bản build xong, workflow tạo một **bản nháp** trong [Releases](https://github.com/T4VN/VibeCode-Studio/releases). Chỉ người có quyền ghi vào repo mới thấy.
2. Tải bộ cài từ bản nháp và cài thử. Đây chính là file người dùng sẽ tải.
3. Nếu ổn, mở bản nháp, sửa ghi chú nếu cần, giữ **Set as the latest release** rồi bấm **Publish release**. Nếu hỏng, xóa bản nháp.

Sau khi bấm Publish, workflow **Offer Desktop Update** tự chạy và cập nhật feed. Nếu nó lỗi, bấm **Re-run jobs**: trang tải vẫn dùng được, chỉ app đã cài chưa thấy bản mới.

App hỏi feed khoảng 30 giây sau khi mở, rồi mỗi giờ một lần, và báo bản mới ngay. Bản gốc VSCodium chờ 5 ngày; script đóng gói bỏ thời gian chờ này.

Đừng đổi tag của bản nháp và đừng chọn **Set as a pre-release**, vì feed sẽ không được cập nhật đúng.

App kiểm tra feed khoảng 30 giây sau khi mở, rồi mỗi giờ một lần.

## Số phiên bản

`1.143.172320042` gồm phiên bản VSCodium `1.143.17232` và lần chạy workflow thứ `42`. Số này cũng là phiên bản API mà extension kiểm tra, nên phải giữ dạng `x.y.z`.

**Không đổi tên hoặc tạo lại file `release-desktop.yml`:** GitHub sẽ đếm lại từ 1, và app đã cài có thể không nhận bản mới.

## Feed cập nhật

Feed là các file `latest.json` trong branch `desktop-updates`. Workflow tự tạo branch này ở lần phát hành đầu. Publish một bản nháp cũ không kéo feed lùi về bản cũ. Repo phải ở chế độ public thì app mới đọc được.

Để ngừng đưa ra một bản lỗi, revert commit mới nhất của branch `desktop-updates`. Máy đã cập nhật không tự hạ phiên bản, nên hãy phát hành bản sửa.

## Giới hạn hiện tại

- **Windows chưa ký code.** SmartScreen có thể cảnh báo khi tải. Cần chứng chỉ ký code riêng cho Windows.
- **Windows cập nhật khi thoát app.** App tải trước, sau đó cài khi người dùng thoát hoặc bấm khởi động lại.
- **Linux chỉ báo có bản mới.** Nút **Update** tải file `.deb` bằng trình duyệt, người dùng tự cài. Chỉ có gói `.deb` cho máy x64.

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
