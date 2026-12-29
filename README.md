# Đồ đạc trong nhà

App web ghi lại đồ đạc trong nhà theo phòng, tủ, hộp. Cài được lên iPhone và Android, cả nhà dùng chung một danh sách.

- Giao diện chạy trên **GitHub Pages** (repo này). Repo không chứa dữ liệu của ai.
- Dữ liệu nằm trong **Google Sheet** của chủ nhà, ảnh nằm trong một thư mục Google Drive riêng tư.
- Vào app bằng tên và mã PIN. Nhập sai 8 lần thì khoá 15 phút.

## Bước 1: Tạo nơi chứa dữ liệu (làm một lần)

1. Vào https://sheets.new, đặt tên bảng tính là "Đồ đạc trong nhà".
2. **Tiện ích mở rộng → Apps Script**. Xoá code mẫu, dán toàn bộ `src/Code.gs`, bấm **Lưu**.
3. Bấm **⚙ Cài đặt dự án**, bật "Hiển thị tệp kê khai appsscript.json". Quay lại trình sửa, dán nội dung `src/appsscript.json`, bấm **Lưu**.
4. Chọn hàm **setup**, bấm **Chạy**, cấp quyền. Quyền Drive chỉ dùng để lưu ảnh vào thư mục "Ảnh - Đồ đạc trong nhà".
5. Mở lại bảng tính, trang **Thành viên**: sửa tên từng người, xem mã PIN. Thêm người thì thêm dòng, PIN từ 6 số. Điền cột **Email** để người đó tự lấy lại PIN khi quên.
6. **Triển khai → Tuỳ chọn triển khai mới → Ứng dụng web**. Thực thi dưới dạng: **Tôi**. Người có quyền truy cập: **Bất kỳ ai**. Chép link kết thúc bằng `/exec`.

## Bước 2: Nối app với dữ liệu

Mở `config.js`, dán link `/exec` vào giữa hai dấu nháy rồi lưu.

## Bước 3: Bật trang web

Repo → **Settings → Pages** → Source: *Deploy from a branch* → nhánh `main`, thư mục `/ (root)` → **Save**.

## Bước 4: Cài lên điện thoại

- **iPhone:** mở link bằng Safari → Chia sẻ → Thêm vào MH chính.
- **Android:** mở link bằng Chrome → menu ⋮ → Cài đặt ứng dụng (hoặc Thêm vào màn hình chính).

## Chuyển dữ liệu cũ

Bản cũ → **Tổng quan** → cuối trang → **Sao lưu kèm ảnh**. Bản mới → nút **⋯** → **Nhập từ bản sao lưu**. Nhập lại không bị trùng.

## Lưu ý

- Không sửa trang "Đồ đạc" và "Phòng" trực tiếp trong bảng tính: app đọc dữ liệu từ cột ẩn. Sửa trong app.
- Món đã xoá được chép sang trang "Đã xoá".
- Cập nhật `Code.gs`: dán code mới, Lưu, rồi **Triển khai → Quản lý các bản triển khai → ✏️ → Phiên bản mới**. Link giữ nguyên.
- Nhãn QR: vào một phòng → nút **QR** cạnh tên tủ hoặc hộp, hoặc **In nhãn QR** để in cả phòng. Quét bằng nút quét trong ô tìm kiếm, hoặc bằng camera điện thoại. Đổi tên, chuyển chỗ thì dùng nút **Đổi tên, chuyển chỗ** trong nhãn để mã cũ vẫn đúng.
- Giá: chỉ người có **TRUE** ở cột "Xem giá" trong trang Thành viên mới thấy. Người khác không nhận được dữ liệu giá. Không ghi giá trong ô Ghi chú, vì ghi chú ai cũng đọc được.
- Quên PIN: màn hình Log in → **Quên mã PIN?**. Mã 6 số gửi về email, dùng trong 10 phút.
- Biểu tượng: Lucide (ISC). Tạo mã QR: qrcode-generator (MIT). Đọc mã QR: jsQR (Apache 2.0).
