# Bảng Trắng Studio (Interactive Whiteboard)

Ứng dụng bảng trắng trực tuyến chạy hoàn toàn bằng HTML/CSS/JavaScript thuần, hoạt động mượt mà ngay trên **GitHub Pages** mà không cần máy chủ backend.

- **Chạy trực tiếp (GitHub Pages):** https://lamn2k6.github.io/bang-trang-studio/

## Tính năng nổi bật

- **Viết & Vẽ mượt mà**: Bút viết tay (`P`) với đường cong Bézier mượt, bút dạ quang (`M`) trong suốt để đánh dấu, và tẩy đối tượng (`E`).
- **Kẻ đường & Hình khối chính xác**: Thước kẻ đường thẳng (`L`) hiển thị khoảng cách `px` & góc độ, mũi tên một/hai đầu (`A`), hình chữ nhật, hình tròn/oval, hình thoi, tam giác, ngôi sao; hỗ trợ giữ `Shift` để khóa góc 15° hoặc tỷ lệ 1:1, tùy chọn nét liền / nét đứt / nét chấm và màu nền.
- **Văn bản & Giấy ghi chú**: Gõ chữ trực tiếp trên bảng (`T`) với 4 phông chữ (Hiện đại, Viết tay, Cổ điển, Lập trình) và giấy ghi chú Sticky Notes (`N`) nhiều màu sắc.
- **Chèn & Chỉnh sửa Hình ảnh linh hoạt**:
  - Tải ảnh lên từ máy (`I`, hỗ trợ nhiều ảnh cùng lúc).
  - Kéo thả ảnh trực tiếp vào trang web.
  - Dán ảnh chụp màn hình bằng `Ctrl+V`.
  - Hỗ trợ phóng to/thu nhỏ giữ đúng tỷ lệ, xoay góc, chỉnh độ mờ và đưa ảnh xuống lớp dưới để viết/vẽ ghi chú đè lên ảnh.
- **Bút chiếu Laser (`K`)**: Vệt sáng mờ dần tiện lợi khi thuyết trình hoặc giảng dạy.
- **Tối ưu chuyên biệt cho Touchpad laptop**:
  - Trượt 2 ngón để di chuyển bảng mượt mà, chụm/mở 2 ngón để phóng to/thu nhỏ theo tỷ lệ thực (hỗ trợ cả Safari macOS & ngăn trình duyệt vuốt quay lại trang).
  - **Vẽ chạm lướt (`Giữ W`)**: Giữ phím `W` rồi rê nhẹ ngón tay trên touchpad để viết/vẽ/kéo đối tượng mà không cần nhấn giữ nút chuột.
  - **Kẻ 2 chạm (Tap-Tap)**: Chạm điểm đầu, rê tay rồi chạm điểm cuối để kẻ đường thẳng, mũi tên và hình khối cực dễ trên touchpad.
  - **Chống rung nét vẽ (Stabilizer)**: Làm mượt nét viết tay bằng touchpad, tùy chỉnh 0%–85% trong bảng cài đặt Touchpad.
  - **Menu nhanh chạm 2 ngón (chuột phải)** ngay trên bảng.
- **Chế độ Tối (Dark Mode) & Nhiều kiểu nền bảng**: Chuyển nhanh chế độ Sáng / Tối chỉ với 1 chạm (hoặc `Shift+D`), tự động đảo độ tương phản nét mực đen ↔ trắng và bút dạ quang để dễ nhìn ban đêm; kết hợp linh hoạt 4 kiểu nền (Trơn, Chấm bi, Kẻ ngang, Ô vuông) trên cả 2 chế độ.
- **Không gian vô tận**: Di chuyển bảng (`Space + kéo` hoặc `H`), phóng to/thu nhỏ (`Ctrl + cuộn chuột` hoặc `Alt + cuộn`), và tùy chọn bắt dính lưới.
- **Quản lý nhiều bảng & Tự động lưu**: Tự động lưu toàn bộ bảng (kể cả hình ảnh dung lượng lớn) vào **IndexedDB** của trình duyệt.
- **Xuất & Lưu trữ**: Xuất ảnh **PNG nét cao 2x** (có nền hoặc trong suốt), xuất vector **SVG**, và lưu/mở file dự án `.board.json`.

## Chạy cục bộ

Chỉ cần mở bằng bất kỳ máy chủ tĩnh nào:

```bash
python3 -m http.server 8080
```

Sau đó truy cập `http://localhost:8080`.
