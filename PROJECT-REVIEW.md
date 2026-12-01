# Football Analytics Platform — Rà soát hệ thống

Cập nhật ngày 01/12/2026. Phạm vi gồm triển khai auth, lỗi của các tính năng hiện có và vận hành phát hành.

## Trạng thái hiện tại

- **Auth.** Đăng ký, xác minh email và khôi phục mật khẩu đã được triển khai. Production chưa bật đăng ký public và còn thiếu cấu hình gửi email xác minh. [Trang đăng nhập](apps/web/src/app/login/page.tsx) · [Cấu hình auth](apps/web/src/lib/account/config.ts)
- **Phát hành web.** Kiểm tra trên `dev`, merge PR vào `main`, rồi Vercel build và áp dụng migration trước khi đưa bản mới lên web chính. Production đã phục vụ commit `5505c26` của PR #4 khi kiểm tra ngày 01/12/2026. [Hướng dẫn release](deploy/release.md#deploying-from-main) · [PR #4](https://github.com/phucnguyne/Football-Analytics-Platform/pull/4)

## Phạm vi auth

Giữ đăng nhập bằng email và mật khẩu qua NextAuth Credentials, cookie phiên hiện tại và Prisma `User`/`Session` để Dashboard, CLB yêu thích, dự đoán, bình luận và Push tiếp tục dùng cùng ID. [NextAuth Credentials](https://next-auth.js.org/providers/credentials)

### Luồng người dùng

| Luồng | Trang và API | Hành vi |
|---|---|---|
| Đăng ký | `/register` và `POST /api/auth/register` | Nhập email để nhận mã 6 số. Phản hồi chung cho email hợp lệ dù email đã có tài khoản hay chưa. Gửi lại chịu giới hạn tần suất. |
| Xác minh và tạo tài khoản | `/verify-email` và `POST /api/auth/verify-email` | Nhập mã trong email và chọn mật khẩu. POST dùng mã một lần và tạo tài khoản `USER` trong cùng giao dịch. Sau đó đăng nhập và quay lại trận hoặc CLB đang xem. |
| Quên mật khẩu | `/forgot-password` và `POST /api/auth/forgot-password` | Phản hồi chung, gửi mã có thời hạn nếu tài khoản đã xác minh có thể phục hồi. |
| Đặt lại mật khẩu | `/reset-password` và `POST /api/auth/reset-password` | Nhập mã và mật khẩu mới. Thu hồi các phiên hiện có và yêu cầu đăng nhập lại. |

Thêm liên kết Đăng ký và Quên mật khẩu trên trang Đăng nhập. Sau xác minh, giữ trang trận hoặc CLB đích qua một đường dẫn nội bộ đã kiểm tra.

### Dữ liệu, quyền và vận hành

- **Danh tính và migration.** Dùng một hàm chuẩn hóa email cho login, đăng ký, reset và rate limiter. Thêm khóa email chuẩn hóa duy nhất bằng migration mở rộng. Rà trùng theo chữ hoa/thường trước khi áp dụng ràng buộc và giữ nguyên `User.id` cùng quan hệ hiện có. Xử lý các email trùng bằng xác nhận chủ sở hữu trước khi backfill. Tài khoản cũ có `emailVerified = null` đi qua luồng xác minh riêng, dùng lại ID và quyền hiện có. Xác nhận chủ sở hữu tài khoản quản trị trước khi bật yêu cầu xác minh toàn bộ.
- **Mật khẩu và thu hồi phiên.** Dùng Argon2id cho mật khẩu mới và khi reset. Cho phép hash bcrypt hiện có đăng nhập theo giới hạn 72 byte, rồi nâng hash sau lần xác thực thành công. Với mật khẩu mới, yêu cầu tối thiểu 15 ký tự, hỗ trợ ít nhất 64 ký tự và chặn mật khẩu phổ biến đã lộ. Ràng buộc việc cấp phiên với phiên bản thông tin xác thực để một login đang chạy không tạo lại phiên bằng mật khẩu vừa bị reset. Phát hành code đọc được cả hai loại hash trước khi bắt đầu ghi Argon2id để giữ đường rollback. [OWASP Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) · [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- **Mã xác minh và reset.** Mã 6 số được tạo ngẫu nhiên, lưu dưới dạng HMAC gắn với yêu cầu, email và mục đích. Mã hết hạn sau 10 phút, bị khóa sau 5 lần sai và chỉ dùng một lần. Gửi lại vô hiệu hóa mã trước đó. Tiêu thụ mã, cập nhật tài khoản và thu hồi phiên trong giao dịch tương ứng. Tài khoản cũ vẫn xác minh bằng liên kết riêng. [OWASP Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)
- **Quyền truy cập.** Khách xem dữ liệu bóng đá công khai. Tài khoản đã xác minh dùng Dashboard, favorite, dự đoán cá nhân, bình luận và Push theo quyền sở hữu. `ADMIN` do quy trình quản trị cấp và kiểm tra phía server. Dùng chung kiểm tra phiên và quyền ở route, giữ bảo vệ Origin cho các POST mới, giữ cookie HttpOnly/SameSite và Secure trên HTTPS. Giới hạn tần suất theo mục đích, IP tin cậy và email đã chuẩn hóa, đồng thời giữ cùng mã phản hồi và luồng xử lý tương đương để giảm lộ trạng thái tài khoản. [Proxy hiện tại](apps/web/src/proxy.ts) · [OWASP CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
- **Gửi email và trải nghiệm người dùng.** Worker gửi qua Gmail SMTP bằng Nodemailer với App Password. Cùng địa chỉ Gmail xuất hiện ở mục Liên hệ hỗ trợ cuối trang. Hàng đợi mã hóa nội dung, khóa công việc đang xử lý và thử lại khi lỗi tạm thời. Trang auth hỗ trợ tiếng Việt, tiếng Anh và trình quản lý mật khẩu.
- **Tiêu chí mở đăng ký public.** Kiểm tra bằng smoke test trên PostgreSQL trong CI và thử gửi mã vào hộp thư thật. Hai yêu cầu đồng thời cùng email chỉ tạo một tài khoản. Mã hết hạn, đã dùng hoặc sai mục đích bị từ chối. Reset thu hồi phiên trên hai thiết bị. Tài khoản cũ giữ quyền. Hai tài khoản trên một trình duyệt độc lập về dữ liệu và Push. Khách nhận `401`, người thiếu quyền nhận `403` trên các API yêu cầu vai trò và callback chỉ trở về URL nội bộ.

## P0 · Sửa ngay hoặc hoàn tất trước khi mở đăng ký

- [ ] **P0-01 · Mở đăng ký public**
  Hoàn tất cấu hình Gmail và kiểm tra mã đăng ký, mã đặt lại mật khẩu bằng hộp thư thật trước khi bật đăng ký public.
  Đóng mục khi người dùng tự đi từ trang trận tới tài khoản đã xác minh và theo dõi CLB. Người dùng cũ vẫn truy cập được.

  Smoke test PostgreSQL xác nhận mã dùng một lần, callback về trang trận, theo dõi CLB, thu hồi hai phiên sau reset và giữ ID, quyền khi xác minh tài khoản cũ. Migration mã xác minh đã chạy trên Docker dev. Còn xác nhận gửi và nhận mã thật qua Gmail, rồi phát hành trên production. [Smoke test auth](apps/web/tests/postgres-smoke.test.cjs) · [Các bước bật đăng ký](deploy/release.md#account-rollout)

- [x] **P0-02 · Lỗi dữ liệu**
  **Giải không nhận diện có thể trả dữ liệu của giải khác.** Các truy vấn Matches, Teams và Standings bỏ điều kiện `leagueId` khi code không có ánh xạ. Định danh giải trước khi query dữ liệu local, kiểm tra mùa thuộc giải và trả lỗi rõ ràng nếu không hỗ trợ. [Matches](apps/web/src/app/api/competitions/[competition]/matches/route.ts) · [Teams](apps/web/src/app/api/competitions/[competition]/teams/route.ts) · [Standings](apps/web/src/services/standings.service.ts)
  Đóng mục khi mã giải không hỗ trợ hoặc ID mùa thuộc giải khác không trả dữ liệu sai.

  Matches, Teams và Standings dùng chung kiểm tra giải và mùa. Smoke test trên `main` xác nhận cả ba API trả `404` cho mã giải không hỗ trợ và ID mùa thuộc giải khác. [Xác định giải và mùa](apps/web/src/lib/resolve-competition-season.ts) · [Smoke test PostgreSQL](apps/web/tests/postgres-smoke.test.cjs)

- [ ] **P0-03 · Lỗi dữ liệu**
  **Live có thể bỏ lỡ kết quả tới muộn và không tự thêm trận.** Edge chỉ hỏi ngày hiện tại theo UTC. RPC bỏ qua ID trận chưa có trong DB. Trạng thái live còn có thể bị hai lần sync ghi ngược thứ tự vì payload thiếu mốc cập nhật từ provider. Thêm job nhập fixture và standings theo giải/mùa, cửa sổ đối soát trận qua ngày và trận hoãn, và quy tắc nhận cập nhật mới. Ghi riêng thời điểm lấy dữ liệu thành công và thời điểm provider cập nhật. [Edge Function](supabase/functions/sync-live/index.ts) · [RPC cập nhật trận](packages/database/prisma/migrations/20261130010000_ordered_match_sync/migration.sql) · [Script nhập lịch và standings](packages/database/scripts/sync-current.ts)
  Đóng mục khi lịch đổi và fixture mới xuất hiện sau job kế tiếp. Retry an toàn, cập nhật cũ không ghi đè trạng thái mới. Live hiển thị dữ liệu chậm và bắt được cập nhật trong hai chu kỳ cron kể từ khi provider có dữ liệu mới, khi được kiểm tra trên một vòng đấu.

  **Đã chạy trên production.** Job nhập Premier League mùa 2026/27 xử lý 380 trận và 20 dòng bảng xếp hạng. Lần chạy lặp bỏ qua 380 trận có cùng mốc cập nhật. DB xác nhận 380 trận và 20 đội trong bảng. Đã phát hành Edge `sync-live`, xác minh web nhận mốc mới qua cron mỗi phút và cron đối soát mỗi 15 phút lấy dữ liệu provider thành công. Còn đo độ trễ cập nhật tỷ số và trạng thái qua một vòng đấu thực tế. [Lần nhập đầu](https://github.com/phucnguyne/Football-Analytics-Platform/actions/runs/46664863746) · [Lần chạy lặp](https://github.com/phucnguyne/Football-Analytics-Platform/actions/runs/46665839945) · [Smoke test PostgreSQL](apps/web/tests/postgres-smoke.test.cjs)

- [ ] **P0-04 · Rủi ro phân quyền và trình duyệt dùng chung**
  **Service worker bỏ qua `private/no-store` khi cache HTML trong danh sách công khai.** Query client cũng dùng `keepPreviousData` mặc định. Khẳng định chính sách cache cho dữ liệu theo user, tôn trọng header trên HTML, loại token khỏi cache và xóa query riêng tư khi đổi phiên. Chốt hành vi Push trên máy dùng chung. Hiện logout thu hồi phiên còn subscription tiếp tục tồn tại cho tới khi bị gỡ hoặc chuyển chủ. [Service worker](apps/web/public/sw.js) · [Query provider](apps/web/src/providers/query-provider.tsx) · [Push subscription](apps/web/src/app/api/push/subscription/route.ts)
  Đóng mục khi kiểm tra A đăng xuất rồi B đăng nhập trên cùng trình duyệt, kể cả offline, và xác nhận Dashboard, token, cache riêng tư và Push đều tuân theo quyền và chính sách thiết bị.

  Service worker đã tôn trọng `private/no-store` và bỏ URL chứa token khỏi cache. Query cache đổi theo phiên và Push kiểm tra phiên hiện hành khi hiển thị. Test đã xác nhận chặn Push khi offline hoặc đổi phiên. Còn kiểm tra A đăng xuất rồi B đăng nhập trên cùng trình duyệt thật, gồm Dashboard, cache offline và Push. [Test service worker](apps/web/tests/service-worker.test.cjs)

- [ ] **P0-05 · Vận hành release**
  Phát hành qua PR và check bắt buộc. Áp dụng migration tương thích ngược trước khi đưa web/Edge lên production. Thử rollback app với schema đã mở rộng. [Script release](packages/database/scripts/apply-env.mjs) · [CI](.github/workflows/ci.yml)

  `main` đã yêu cầu PR và CI pass. Vercel đã phát hành PR #4, endpoint readiness trên web chính trả `200` với commit `5505c26`. Còn thử rollback. [Quy tắc bảo vệ `main`](https://github.com/phucnguyne/Football-Analytics-Platform/rules/28386608) · [Hướng dẫn release](deploy/release.md#deploying-from-main)

- [x] **P0-06 · Chất lượng release**
  Smoke test trên DB thử nghiệm cho đăng ký, recovery, truy cập chéo tài khoản, follow CLB, chuyển trạng thái trận và Compare có hoặc thiếu dữ liệu chung. Thêm kiểm tra migration mới và Edge Function vào CI. Mốc ban đầu là 75/75 test Jest và coverage theo dòng **22,86%** (1.170/5.117 dòng) với TypeScript trong `src` của các app và package, bỏ qua tệp khai báo và thư mục build. Cố định cùng phạm vi đo trong CI, mục tiêu trung gian 30% rồi trên 60%, ưu tiên nhánh auth, phân quyền và sync. [Cấu hình Jest](jest.config.cjs) · [CI](.github/workflows/ci.yml)
  Đóng mục khi smoke test chặn release khi lỗi, CI ghi số đo coverage có thể so sánh giữa các lần chạy.

  CI chạy smoke test trên PostgreSQL, kiểm tra migration và Edge Function. Check bắt buộc chặn merge vào `main` nếu lỗi. Lần chạy trên `main` ngày 01/12/2026 đạt **113/113 test** và **34,91% coverage theo dòng** (2.166/6.204), vượt mốc 30%. Mục tiêu trên 60% tiếp tục theo dõi. [Kết quả CI](https://github.com/phucnguyne/Football-Analytics-Platform/actions/runs/46643461031)

- [x] **P0-07 · Rủi ro ghi đè dữ liệu thật**
  Đã gỡ `mock-player-stats.ts` và `mock-understat.ts` khỏi workspace. Kiểm tra chỉ đọc production ngày 30/11/2026 thấy bảng thống kê cầu thủ trống và không có bản ghi cú sút hoặc bàn thắng mang xG hay tọa độ. Tại thời điểm kiểm tra, không có bản ghi thuộc phạm vi ghi của hai script để lấy mẫu đối chiếu hoặc nhập lại. [Kết quả audit production](deploy/release.md#production-analytics-audit)


## P1 · Lỗi và kiểm tra tính năng hiện có

- [ ] **P1-01 · Lỗi hiển thị**
  Platform Stats trả `200` với số 0 nếu DB lỗi. Live store ghi lỗi fetch vào console và kết thúc trạng thái tải. Hiển thị riêng trạng thái chưa có dữ liệu, dữ liệu cũ và lỗi hệ thống. [Platform Stats](apps/web/src/app/api/platform-stats/route.ts) · [Live store](apps/web/src/store/useLiveStore.ts)

- [ ] **P1-02 · Web Push**
  Xác minh dispatcher và VAPID qua thiết bị thật trong production. Ghi nhận queue lag, tỷ lệ gửi và lượt hết hạn. Kiểm tra khả năng xử lý backlog khi worker đọc tối đa 100 delivery/lượt và bỏ qua bản ghi quá 10 phút. [Delivery worker](packages/database/src/push-delivery.ts) · [Hướng dẫn Web Push](README.md#dashboard-exports-and-web-push)
  Đóng mục khi thiết bị theo đúng CLB nhận được một thông báo bàn thắng và một thông báo chung cuộc. Retry cùng sự kiện và cấu hình thiết bị dùng chung đều được kiểm tra.

- [ ] **P1-03 · Chất lượng analytics**
  Scouting có thể lấy snapshot mùa cũ và bỏ cầu thủ từng thuộc CLB khác do lọc theo toàn bộ lịch sử CLB. Kiểm tra dữ liệu trả về theo đúng mùa và CLB, gồm trường hợp cầu thủ chuyển đội. [Scouting API](apps/web/src/app/api/teams/[teamId]/scouting/route.ts) · [Dữ liệu cầu thủ](README.md#recorded-premier-league-player-analytics)

- [ ] **P1-04 · Lỗi dữ liệu dự báo**
  Season Forecast bỏ qua trận `POSTPONED` chưa được đổi lịch và trận quá giờ vẫn còn `TIMED`. Kiểm tra cách tính các trận này trong phần còn lại của mùa. [Mô phỏng mùa giải](apps/web/src/services/season-prediction.service.ts)

- [ ] **P1-05 · Hiệu năng**
  Đo p95, tỷ lệ lỗi, số lần gọi provider và thời gian query cho Match Detail, Compare và Search trên nhiều vòng, tách cache nóng/lạnh. Match Detail vẫn có nhánh gọi provider khi đang đá và đọc lịch sử để fit mô hình cho trận sắp đá. Cache kết quả fit và điều chỉnh tần suất gọi nếu số đo chỉ ra đây là điểm chậm. [Dịch vụ trận đấu](apps/web/src/services/match.service.ts)
  Đóng mục khi có số trước/sau trên cùng tải, đồng thời giữ mục tiêu độ mới của Live.

## Đề xuất luồng phát hành qua một sandbox

Dùng một sandbox riêng cho các lần phát hành sau này, với cấu hình và database thử nghiệm riêng. Hiện tại Vercel phát hành web trực tiếp từ `main`.

1. **Kiểm tra trên `dev`.** Chạy test và thử các thay đổi trước khi merge vào `main`.
2. **Tạo bản triển khai trên sandbox.** Mỗi lần cập nhật `main`, build và đưa bản đó lên sandbox. Áp dụng migration trên database thử nghiệm nếu có, rồi chạy smoke test các luồng bị ảnh hưởng.
3. **Đưa bản đã kiểm tra lên web chính.** Khi smoke test đạt, phát hành đúng bản đã kiểm tra trên sandbox. Áp dụng migration production nếu cần trước khi chuyển web chính sang bản mới. Nếu sandbox lỗi, web chính tiếp tục phục vụ bản hiện tại.

## P2 · Dọn dữ liệu demo

- [x] **Dọn mock khỏi giao diện và mã nguồn web.** Home và Live đọc dữ liệu thật. Đã xóa bộ dữ liệu xem thử, generator chiến thuật và scouting cùng các thành phần demo không có nơi gọi. Dự báo Poisson tính từ kết quả đã ghi nhận và hiển thị nhãn mô hình. [Scouting API](apps/web/src/app/api/teams/[teamId]/scouting/route.ts) · [Tài liệu dữ liệu dự báo](README.md#recorded-premier-league-player-analytics)
