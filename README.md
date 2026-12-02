# Auto3D VN — Plugin dựng 3D từ bản vẽ 2D cho SketchUp 2022 Pro

Plugin SketchUp 2022 Pro giúp chuẩn hóa bản vẽ 2D (file DWG/DXF hoặc nét 2D có sẵn trong model) và tự động dựng khối 3D theo Tag/Layer với giao diện tiếng Việt.

## Tính năng chính
- Nhập trực tiếp file 2D `.dwg` / `.dxf` hoặc quét bản vẽ 2D trong vùng chọn / toàn bộ model (hỗ trợ cả Group và Component lồng nhau).
- Tự nhận diện vai trò theo tên Tag tiếng Việt/Anh (`TUONG`, `COT`, `SAN`, `CUA`, `CUASO`, `DIM`, `TEXT`, `TRUC`...).
- Chuẩn hóa 2D trước khi dựng: ép phẳng về `Z = 0`, tự nối đầu nét hở nhỏ theo dung sai (mm), tự tạo mặt kín và lọc khoảng trống phòng trong tường nét đôi.
- Hỗ trợ cả **Tường nét đôi** và **Tường nét đơn** (tùy chỉnh độ dày theo từng Tag).
- Dựng toàn bộ trong một nhóm `Auto3D_KetQua` (giữ nguyên bản vẽ 2D gốc), chỉnh mặt trắng quay ra ngoài, hoàn tác bằng một lệnh `Ctrl+Z`.

## Cài đặt vào SketchUp 2022 Pro
1. Tải file `su_auto3d_vn.rbz` (hoặc tự đóng gói lại bằng `powershell -ExecutionPolicy Bypass -File build_rbz.ps1`).
2. Mở SketchUp 2022 Pro, vào **Extensions > Extension Manager > Install Extension...** và chọn `su_auto3d_vn.rbz`.
3. Mở bảng công cụ tại **Extensions > Dựng 3D từ 2D** hoặc trên thanh công cụ **Auto3D VN**.

## Kiểm tra cấu trúc
```bash
node test/check_plugin.js
```
