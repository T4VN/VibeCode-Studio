# Phát hành Vibecode Studio lên VS Code Marketplace & Open VSX

Extension **`Vibecode Studio` (`t4vn.vibecode-studio`)** dùng chung một số phiên bản thống nhất với ứng dụng **Vibecode Studio Desktop** (ví dụ `1.0.1`, `1.0.2`, `1.1.0`). File `.vsix` có thể đóng gói trực tiếp trên máy để tải lên giao diện web của **VS Code Marketplace** và **Open VSX**, đồng thời cũng được tự động đính kèm vào mỗi bản GitHub Release của Desktop.

## 1. Đồng bộ số phiên bản (khi lên bản mới)

Trước khi đóng gói phiên bản mới (ví dụ `1.0.2`), chạy lệnh đồng bộ tại thư mục gốc `VibeCode-Studio` để tất cả `package.json` và `apps/desktop/extensions-manifest.json` khớp nhau 100%:

```powershell
npm run version:sync -- 1.0.2
```

Sau đó thêm mục mới tương ứng vào `packages/vscode-extension/CHANGELOG.md`.

## 2. Đóng gói file `.vsix` trên máy

Tại thư mục gốc `VibeCode-Studio`, chạy:

```powershell
npm run build:ext
```

File đóng gói được tạo tại:

```text
packages/vscode-extension/build/vibecode-studio-1.0.1.vsix
```

Kiểm tra nhanh toàn bộ typecheck và bộ test trước khi đăng:

```powershell
npm run typecheck
npm test
```

## 3. Đăng lên VS Code Marketplace (kéo-thả trên web)

1. Mở [https://marketplace.visualstudio.com/manage](https://marketplace.visualstudio.com/manage) và đăng nhập tài khoản Microsoft của T4VN.
2. Nếu chưa tạo Publisher **`t4vn`**, bấm **Create publisher** với:
   - **ID:** `t4vn` (phải khớp trường `"publisher": "t4vn"` trong `packages/vscode-extension/package.json`)
   - **Name:** `T4VN`
3. Trong trang quản lý của publisher `t4vn`:
   - **Lần đầu phát hành:** bấm **+ New extension** -> chọn **Visual Studio Code** -> kéo-thả file `packages/vscode-extension/build/vibecode-studio-1.0.1.vsix` vào khung tải lên -> bấm **Upload**.
   - **Cập nhật phiên bản mới:** chạy `npm run version:sync -- <x.y.z>`, cập nhật `packages/vscode-extension/CHANGELOG.md`, chạy `npm run build:ext`, rồi bấm menu **`...` -> Update** cạnh `Vibecode Studio` trên trang Manage để tải file `.vsix` mới lên.

Sau vài phút xác thực, trang công khai sẽ hoạt động tại:
`https://marketplace.visualstudio.com/items?itemName=t4vn.vibecode-studio`

## 4. Đăng lên Open VSX (cho Cursor, VSCodium, Windsurf)

1. Mở [https://open-vsx.org](https://open-vsx.org), đăng nhập bằng GitHub và ký Eclipse Publisher Agreement trong mục hồ sơ.
2. Trong **Profile -> Namespaces**, tạo namespace **`t4vn`** (nếu chưa có).
3. Bấm **Publish Extension** trên giao diện web (hoặc dùng `npx ovsx publish packages/vscode-extension/build/vibecode-studio-1.0.1.vsix -p <OVSX_TOKEN>`) để tải lên cùng file `vibecode-studio-1.0.1.vsix`.

Trang công khai trên Open VSX sẽ hoạt động tại:
`https://open-vsx.org/extension/t4vn/vibecode-studio`
