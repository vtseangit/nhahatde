# Kế hoạch launch NHÀ HẠT DẺ

Kế hoạch có đúng 4 bước. Chuyển khoản ngân hàng nằm trong bước 1 và bước 4, không tạo bước launch thứ 5.

1. **Hoàn thiện dữ liệu cửa hàng và cấu hình thanh toán trong Settings**
   - Hoàn thiện menu, công thức, định mức, giá vốn, quy đổi và tồn kho thực tế.
   - Thông tin ngân hàng ban đầu để trống. Owner nhập tên ngân hàng, BIN, số tài khoản, tên chủ tài khoản và tải ảnh QR VietQR.
   - Settings giải mã ảnh, kiểm CRC/định dạng và chỉ lưu QR chuyển khoản khớp đúng BIN cùng số tài khoản.
   - Giữ tiền mặt hoạt động. Chỉ mở chuyển khoản online sau khi đã lưu cấu hình hợp lệ.
2. **Áp dụng migrations và cấu hình Supabase production**
   - Kiểm tra project ref, backup, thứ tự migration, Auth, RLS và Storage.
   - Chưa áp dụng migration hosted trong quá trình phát triển tính năng này.
3. **Deploy Customer/Admin lên Vercel và cấu hình domains**
   - Kiểm tra biến môi trường production trước khi bật lưu lượng.
   - Chưa deploy Vercel trong quá trình phát triển tính năng này.
4. **Chạy end-to-end smoke tests**
   - Đặt đơn tiền mặt và kiểm tra quy trình đơn.
   - Đặt đơn chuyển khoản, kiểm tra ảnh/tài khoản/số tiền và xác nhận thủ công trong Admin sau khi đối chiếu tiền vào.
   - Kiểm tra đơn vẫn pending trước xác nhận; xem audit log cho thao tác xác nhận.
