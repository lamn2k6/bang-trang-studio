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
- **Không gian vô tận & Nhiều nền bảng**: Di chuyển bảng (`Space + kéo` hoặc `H`), phóng to/thu nhỏ (`Ctrl + cuộn chuột`), đổi nền (Trắng, Chấm bi, Kẻ ngang, Ô vuông, Bảng đen) và tùy chọn bắt dính lưới.
- **Quản lý nhiều bảng & Tự động lưu**: Tự động lưu toàn bộ bảng (kể cả hình ảnh dung lượng lớn) vào **IndexedDB** của trình duyệt.
- **Xuất & Lưu trữ**: Xuất ảnh **PNG nét cao 2x** (có nền hoặc trong suốt), xuất vector **SVG**, và lưu/mở file dự án `.board.json`.

## Chạy cục bộ

Chỉ cần mở bằng bất kỳ máy chủ tĩnh nào:

```bash
python3 -m http.server 8080
```

Sau đó truy cập `http://localhost:8080`.
