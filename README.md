# VAU Zalo Notify Bot ✈️🔔

Bot Zalo tự động theo dõi và bắn thông báo **Ngày Rèn Luyện (NRL)** & **Điểm Rèn Luyện (ĐRL)** cho sinh viên Học viện Hàng không Việt Nam (VAU), chạy hoàn toàn miễn phí 24/7 trên **GitHub Actions** (Node.js 20+, **không cần cài thêm thư viện ngoài**).

> ⚠️ **Lưu ý bảo mật quan trọng:**
> - Trang sự kiện [`https://nrl.vau.edu.vn/events`](https://nrl.vau.edu.vn/events) và API công khai của nó **không cần đăng nhập**! Bạn **không cần** và **tuyệt đối không nên** nhập MSSV hay mật khẩu sinh viên vào code hoặc GitHub.
> - Chỉ lưu `ZALO_BOT_TOKEN`, `ZALO_CHAT_IDS`, và `FB_RSS_URL` trong **GitHub Repository Secrets** (không dán trực tiếp vào file code).

---

## Tính năng chính

1. **Theo dõi sự kiện Ngày Rèn Luyện (`nrl.vau.edu.vn/events`)**:
   - Quét trực tiếp API công khai (`status=open` & `status=ongoing_or_upcoming`).
   - Báo ngay khi có **sự kiện mới**: kèm tên sự kiện, số ngày rèn luyện (`+0.5 ngày`, ...), giờ mở/đóng đăng ký (giờ Việt Nam UTC+7), địa điểm, số lượng slot (`đã đăng ký / sức chứa`) và link đăng ký trực tiếp.
   - **Tự động nhắc trước 30 phút khi sắp mở đăng ký** (`remindBeforeOpenMinutes`) để bạn kịp săn các sự kiện ít slot!
2. **Theo dõi Fanpage Đoàn – Hội VAU (`facebook.com/DoanTNHoiSV.VAU`) & các kênh RSS khác**:
   - Đọc feed RSS/Atom hợp lệ (tạo dễ dàng từ Fanpage Facebook qua RSS.app / FetchRSS).
   - Tự gắn nhãn nổi bật `🔥 [THÔNG BÁO NRL/ĐRL]` khi bài viết khớp từ khóa rèn luyện (`rèn luyện`, `nrl`, `đrl`, `drl`, `tình nguyện`, `hội thảo`, `học bổng`...).
   - Hỗ trợ thêm nhiều kênh RSS khác (Khoa, CLB, website trường...) trong `config.json` hoặc Secret `EXTRA_RSS_FEEDS_JSON`.
3. **Chống gửi trùng & chống spam lần chạy đầu**:
   - Lưu ID các sự kiện/bài viết đã báo trong `data/state.json` và tự commit lại vào GitHub **chỉ khi có bài mới** (không tạo commit rác).

---

## Hướng dẫn cài đặt từ A–Z (chỉ mất ~5 phút)

### Bước 1: Tạo Bot Zalo miễn phí
Bạn có thể mở **Zalo Bot Creator** theo 1 trong 2 cách (nhanh nhất là bấm link trực tiếp):
- **Cách 1 (trên điện thoại / Zalo):** Mở trực tiếp link Mini App **https://zalo.me/s/botcreator** (gửi link này vào "Cloud của tôi" trên Zalo rồi bấm mở).
- **Cách 2 (trên máy tính):** Truy cập trang chính thức **https://bot.zaloplatforms.com/** (hoặc **https://bot.zapps.me/**) để đăng nhập / quét QR tạo bot.

Sau khi vào được Zalo Bot Creator:
1. Nhấn **Tạo bot** → đặt tên bắt đầu bằng `Bot` (ví dụ: `Bot NRL VAU`).
2. Copy **Bot Token** mà Zalo cấp cho bạn.
3. *(Nếu muốn nhận thông báo trong nhóm lớp)*: Vào chi tiết bot trong *Zalo Bot Creator* → **Mời Bot vào nhóm** và bấm xác nhận thêm vào nhóm.

### Bước 2: Lấy `chat_id` nhận thông báo
Chạy nhanh trên máy tính Windows (cần đã cài Node.js 20+):
1. Copy file `.env.example` thành `.env`, điền `ZALO_BOT_TOKEN=...`.
2. Mở terminal trong thư mục dự án và chạy:
   ```bash
   npm run get-chat-id
   ```
3. Ngay lúc terminal đang chờ (20 giây), mở Zalo **nhắn 1 tin bất kỳ** (VD: `hi`) vào chat với Bot (hoặc `@TênBot hi` trong nhóm lớp).
4. Terminal sẽ in ra `chat_id` → dán vào `ZALO_CHAT_IDS` trong `.env`.
5. Gửi thử tin nhắn kiểm tra:
   ```bash
   npm run test-zalo
   ```

### Bước 3: (Tùy chọn) Tạo link RSS cho Fanpage `DoanTNHoiSV.VAU`
Vì Facebook chặn việc cào dữ liệu trực tiếp nếu bạn không phải admin page, cách ổn định và hợp lệ nhất là dùng link RSS:
1. Vào [RSS.app](https://rss.app) (hoặc dịch vụ tạo RSS tương tự) → chọn **Facebook Page RSS** → dán `https://www.facebook.com/DoanTNHoiSV.VAU`.
2. Copy link feed dạng `https://rss.app/feeds/xxxxxx.xml`.
3. Dùng link này cho biến bí mật `FB_RSS_URL` ở Bước 4.

*(Nếu chưa cần Facebook ngay, bạn cứ bỏ trống `FB_RSS_URL` — bot vẫn theo dõi `nrl.vau.edu.vn/events` bình thường!)*

### Bước 4: Đưa lên GitHub để chạy tự động 24/7
1. Tạo 1 repository mới trên GitHub (ví dụ `vau-zalo-bot`).
   - *Mẹo:* Repo **Public** được miễn phí **không giới hạn** phút GitHub Actions (không lộ bí mật nào vì token nằm trong Secrets; `data/state.json` chỉ chứa ID sự kiện công khai). Repo **Private** cũng có sẵn 2.000 phút/tháng (~720 phút/tháng khi chạy 15 phút/lần nên vẫn đủ dùng miễn phí).
2. Upload toàn bộ code trong thư mục này lên repository GitHub của bạn (nhớ kiểm tra file `.env` **không** được upload lên).
3. Vào repository trên GitHub → **Settings** → **Secrets and variables** → **Actions** → nhấn **New repository secret** và thêm:
   - `ZALO_BOT_TOKEN`: Token bot Zalo ở Bước 1.
   - `ZALO_CHAT_IDS`: `chat_id` lấy ở Bước 2 (có thể nhập nhiều ID cách nhau bởi dấu phẩy, VD: `id_ca_nhan,id_nhom_lop`).
   - `FB_RSS_URL` *(tùy chọn)*: Link `.xml` RSS của Fanpage `DoanTNHoiSV.VAU` ở Bước 3.
4. Vào **Settings** → **Actions** → **General** → kéo xuống mục **Workflow permissions** → chọn **Read and write permissions** → nhấn **Save** *(để bot lưu được `data/state.json` sau mỗi lần gửi thông báo)*.
5. Vào tab **Actions** → chọn workflow **VAU Zalo Notify Bot** → nhấn **Run workflow**:
   - Chọn `test-zalo` để test gửi tin nhắn Zalo trước.
   - Sau đó chọn `normal` để chạy thật! Từ đó trở đi bot sẽ tự chạy mỗi **15 phút/lần**.

---

## Tùy chỉnh nhanh (`config.json`)

- `nrl.remindBeforeOpenMinutes`: Số phút nhắc trước khi sự kiện mở đăng ký (mặc định `30`, đặt `0` để tắt).
- `rss.feeds`: Thêm/bớt kênh RSS mới. Nếu để `"keywords": []`, bot sẽ gửi **mọi bài mới** từ kênh đó; nếu điền từ khóa (VD: `["rèn luyện", "đrl"]`), bot chỉ gửi các bài khớp từ khóa.
- `maxNotificationsPerRun`: Giới hạn tối đa số tin gửi trong 1 lần chạy (mặc định `10`).

## Lệnh chạy thử trên máy (Windows)

```bash
# Chạy thử toàn bộ (lấy sự kiện thật từ nrl.vau.edu.vn nhưng KHÔNG gửi Zalo và KHÔNG sửa state.json)
npm run dry-run

# Chạy bộ unit test
npm test
```
