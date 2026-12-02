# Auto3D VN — Plugin dựng 3D từ bản vẽ 2D cho SketchUp 2022 Pro

Plugin SketchUp 2022 Pro giúp tự động dựng khối 3D từ bản vẽ CAD 2D (DWG/DXF, nét 2D có sẵn) và từ bản vẽ 2D định dạng **PDF, PNG, JPG/JPEG, BMP, WEBP** với giao diện tiếng Việt.

## Tính năng chính
### 1. Từ bản vẽ CAD / 2D (DWG, DXF, nét 2D trong SketchUp)
- Nhập trực tiếp file `.dwg` / `.dxf` hoặc quét bản vẽ 2D trong vùng chọn / toàn bộ model (hỗ trợ Group & Component lồng nhau).
- Tự nhận diện vai trò theo tên Tag tiếng Việt/Anh (`TUONG`, `COT`, `SAN`, `CUA`, `CUASO`, `DIM`, `TEXT`, `TRUC`...).
- Chuẩn hóa 2D: ép phẳng về `Z = 0`, nối khe hở nhỏ theo dung sai (mm), tự tạo mặt kín và lọc khoảng trống phòng trong tường nét đôi.
- Hỗ trợ cả **Tường nét đôi** và **Tường nét đơn** (tùy chỉnh độ dày theo từng Tag).

### 2. Từ file PDF và ảnh mặt bằng (PNG, JPEG, BMP, WEBP)
- Đọc trực tiếp file **PDF nhiều trang** trên Windows 10/11 qua `Windows.Data.Pdf` (không cần cài thêm Python/Poppler) và mọi ảnh PNG/JPG/JPEG/BMP/WEBP.
- Xem trước trực tiếp vùng tường nhận diện trên khung ảnh, lọc chữ/nét dim mảnh theo thời gian thực.
- Đặt tỉ lệ thực chính xác bằng **đo 2 điểm trên ảnh** (hoặc chọn nhanh tỉ lệ `1:50`, `1:100`, `1:200` cho bản vẽ PDF).
- Tự làm thẳng tường gần vuông góc 90°, dựng tường 3D (giữ rỗng bên trong phòng) và tùy chọn đặt kèm ảnh nền 2D đúng tỉ lệ dưới chân tường.

## Cài đặt vào SketchUp 2022 Pro
1. Tải file `su_auto3d_vn.rbz` (hoặc tự đóng gói bằng `powershell -ExecutionPolicy Bypass -File build_rbz.ps1`).
2. Mở SketchUp 2022 Pro, vào **Extensions > Extension Manager > Install Extension...** và chọn `su_auto3d_vn.rbz`.
3. Mở bảng công cụ tại **Extensions > Dựng 3D từ 2D** hoặc trên thanh công cụ **Auto3D VN**.

## Kiểm tra tự động
```bash
node test/check_plugin.js
```
