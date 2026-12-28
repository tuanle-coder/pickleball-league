# Cài đặt tài khoản, điểm danh và quỹ

Làm theo đúng thứ tự. Token và khoá bí mật chỉ nhập vào Cloudflare hoặc SePay, không gửi qua chat và không ghi vào file trong thư mục này (repo công khai).

## 1. Bot Telegram

1. Mở @BotFather, gõ `/newbot`, đặt tên. Giữ lại **token**.
2. Trong ứng dụng nhỏ của @BotFather, chọn bot > **Login Widget**, thêm hai địa chỉ:
   - `https://tuanle-coder.github.io`
   - `https://tuanle-coder.github.io/pickleball-league/v2/`
3. Ghi lại **Client ID**. Giữ thuật toán ký mặc định `RS256`.
4. Thêm bot vào nhóm của đội.

## 2. Firebase

Mở [console Firebase](https://console.firebase.google.com/), dự án `pickleball-league-18624`.

1. **Authentication** > **Get started**. Không cần bật nhà cung cấp nào.
2. **Project settings** > **Service accounts** > **Generate new private key**. File JSON tải về là khoá toàn quyền, để ngoài thư mục dự án và xoá sau bước 3.
3. Vào web hiện tại, **Cài đặt** > **Xuất file sao lưu**.

## 3. Cloudflare Worker

Tạo tài khoản miễn phí tại [cloudflare.com](https://dash.cloudflare.com/sign-up). Điền Client ID vào `TELEGRAM_CLIENT_ID` trong `worker/wrangler.toml`, rồi chạy trong thư mục `worker`:

```bash
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put BOT_TOKEN
npx wrangler secret put TELEGRAM_SECRET
npx wrangler secret put SEPAY_API_KEY
npx wrangler secret put ADMIN_IDS
npx wrangler secret put FIREBASE_SA < /đường/dẫn/file-khoá.json
```

- `TELEGRAM_SECRET`, `SEPAY_API_KEY`: hai chuỗi ngẫu nhiên khác nhau, tạo bằng `openssl rand -hex 24`.
- `ADMIN_IDS`: Telegram ID của admin, cách nhau dấu phẩy. Chưa biết ID thì đặt tạm `0`, làm bước 4, nhắn `/id` cho bot rồi đặt lại.

Lệnh `deploy` in ra địa chỉ dạng `https://pickleball-club.TEN.workers.dev`, gọi là **địa chỉ máy chủ**.

## 4. Nối bot với máy chủ

Chạy trong Terminal, lệnh hỏi token nên token không lưu vào lịch sử:

```bash
read -s "T?Token bot: "; echo; read -s "S?TELEGRAM_SECRET: "; echo; read "U?Địa chỉ máy chủ: "; curl -s "https://api.telegram.org/bot$T/setWebhook" --data-urlencode "url=$U/telegram" --data-urlencode "secret_token=$S" --data-urlencode 'allowed_updates=["message","poll_answer"]'; unset T S
```

Kết quả có `"ok":true` là được. Sau đó admin gõ `/nhom` trong nhóm của đội.

## 5. Khoá dữ liệu và mở web mới

Hai việc này làm liền nhau. Giữa hai bước, không ai nhập được tỉ số.

1. Firebase > **Realtime Database** > **Rules**: chép lại luật cũ để phòng khi cần, dán nội dung `firebase/database.rules.json`, bấm **Publish**.
2. Điền địa chỉ máy chủ và Client ID vào `v2/config.js`, rồi đưa nhánh này lên GitHub.

Admin đăng nhập, vào **Tôi**: gán tên mình, nhập mức tiền và tài khoản nhận quỹ. Mời cả đội đăng nhập và chọn tên, admin bấm **Duyệt**.

Luật mới vẫn để ngỏ dữ liệu giải cũ (`rounds`, `teams`) vì trang cũ không có đăng nhập. Muốn khoá thành chỉ đọc, đổi `.write` của hai mục đó thành `false`.

## 6. SePay

1. Tạo tài khoản tại [sepay.vn](https://sepay.vn), chọn gói miễn phí, liên kết tài khoản nhận quỹ.
2. Tạo webhook: sự kiện **tiền vào**, địa chỉ `ĐỊA-CHỈ-MÁY-CHỦ/sepay`, xác thực **API Key**, dán giá trị `SEPAY_API_KEY`.
3. Chuyển thử số tiền nhỏ bằng mã QR trong tab **Quỹ & lịch**.

## Xem thử trên máy

```bash
python3 -m http.server 8791 --bind 127.0.0.1
```

Mở `http://localhost:8791/v2/?demo=admin` hoặc `?demo=member`. Chế độ này dùng số liệu quỹ mẫu và không ghi vào dữ liệu thật. Bỏ `?demo=…` thì trang **ghi vào giải thật**.
