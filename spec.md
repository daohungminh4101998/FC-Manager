# Đặc tả nghiệp vụ — FC Manager

Ứng dụng quản lý nhiều đội bóng phong trào, mỗi đội có dữ liệu riêng: quản lý cầu thủ, lịch thi đấu, điểm danh, kết quả cá nhân sau trận (bàn thắng/kiến tạo, thống kê thủ môn, hậu vệ tham gia), thống kê, thu quỹ, và tài khoản người dùng theo vai trò. Giao diện tiếng Việt, single-page app, toàn bộ dữ liệu lưu trên Supabase.

## 0. Đội bóng, vai trò và tài khoản

Mỗi cầu thủ, trận đấu, đợt thu quỹ và tài khoản thuộc đúng **một đội**. Người dùng chỉ thấy dữ liệu của đội mình. Một người đá cho hai đội sẽ có hai hồ sơ và hai tài khoản riêng.

Phải đăng nhập mới xem được dữ liệu; chỉ `/intro`, `/login`, `/register` là công khai.

**Vai trò** (`role` trên bảng `login`):

- **SuperAdmin** ("Quản trị hệ thống"): chỉ có **duy nhất 1 tài khoản** (ràng buộc ở DB), không thuộc đội nào. Quản lý các đội và tài khoản Admin tại `/teams`; chọn một đội để thao tác như Admin của đội đó.
- **Admin** ("Quản trị viên"): toàn quyền trong đội của mình. Mỗi Admin gắn với đúng 1 đội, một đội có thể có nhiều Admin. Chỉ SuperAdmin tạo được tài khoản Admin.
- **Player** ("Cầu thủ"): chỉ xem dữ liệu của đội mình, và tự sửa được **hồ sơ của chính mình** (xem mục 1). Tại trang Điểm danh **chỉ thấy dòng của chính mình** và tự bật "Có mặt"/"Vắng mặt" rồi lưu; không có nút hành động hàng loạt. Không vào được trang "Sau trận". Trang Đóng quỹ chỉ xem, kể cả lịch sử đóng của mọi người trong đội (xem mục 7).
- **User** ("Người xem"): vai trò cũ, chỉ xem; không tạo mới được nữa.

**Quản lý đội** (`/teams`, chỉ SuperAdmin):

- Tạo đội, đổi tên (tên không trùng, không phân biệt hoa thường), vào đội.
- **Xóa mềm**: Admin và cầu thủ của đội không đăng nhập được, mã mời hết tác dụng; dữ liệu giữ nguyên và khôi phục được.
- **Xóa vĩnh viễn**: xóa đội cùng toàn bộ cầu thủ, trận đấu, thống kê, đóng quỹ và tài khoản; không khôi phục được từ giao diện.
- Tài khoản Admin của từng đội: tạo, đặt lại mật khẩu, khóa/mở khóa, xóa. Admin dùng luôn mật khẩu được cấp.

**Đăng ký tài khoản** (`/register`): cầu thủ nhập **mã mời của đội** (Admin xem, sao chép và đổi mã ở trang Cầu thủ), sau đó chọn tên mình trong danh sách cầu thủ đang hoạt động và **chưa có tài khoản** của đội đó. Mỗi cầu thủ có tối đa 1 tài khoản; tên đăng nhập không trùng trên toàn hệ thống. Đăng ký xong tự động đăng nhập.

**Đăng nhập** (`/login`): bằng tên đăng nhập (phân biệt hoa thường) và mật khẩu, qua Supabase Auth; mật khẩu chỉ được lưu dạng đã băm. Phiên được lưu trên trình duyệt và không tự hết hạn, nhưng được kiểm tra lại mỗi khi mở app hoặc quay lại tab: tài khoản bị khóa/xóa hoặc đội bị xóa mềm thì bị đăng xuất. Ngoài ra database từ chối tài khoản hoặc đội bị khóa ngay lập tức, không chờ lần kiểm tra đó.

**Mật khẩu** (tối thiểu 6 ký tự):

- Mọi người tự đổi tại `/change-password` (biểu tượng chìa khóa trên thanh đầu trang).
- Cầu thủ quên mật khẩu: Admin của đội bấm biểu tượng chìa khóa cạnh tên cầu thủ ở trang Cầu thủ, app hiện **mật khẩu tạm** một lần. Cầu thủ bị đăng xuất, và phải đặt mật khẩu mới ngay khi đăng nhập bằng mật khẩu tạm; trước đó không xem được gì.

## 1. Quản lý cầu thủ (`/players`)

- CRUD danh sách cầu thủ: tên, **số áo**, **vị trí** (`GK` Thủ môn, `DEF` Hậu vệ, `MID` Tiền vệ, `FWD` Tiền đạo), số điện thoại (tùy chọn). Chỉ Admin thao tác được trên danh sách; các vai trò khác chỉ xem.
- **Cầu thủ tự sửa hồ sơ**: bấm ô chữ cái đầu của tên đăng nhập trên thanh đầu trang để mở popup "Hồ sơ của tôi". Sửa được đúng 4 trường: tên, số áo (1–99), vị trí, số điện thoại. Có hiệu lực ngay, không cần Admin duyệt, không lưu lịch sử. Database lấy hồ sơ từ phiên đăng nhập nên không sửa được của người khác. Admin và "Người xem" không gắn với cầu thủ nào nên không có popup này.
- **Không trùng họ tên** giữa các cầu thủ **đang hoạt động** trong cùng đội, áp dụng cho cả Admin lẫn cầu thủ, gồm cả lúc kích hoạt lại. Bỏ qua hoa thường và khoảng trắng thừa; khác dấu là tên khác. Số áo được phép trùng.
- **Vô hiệu hóa** cầu thủ thì tài khoản của họ bị khóa ngay, kể cả đang đăng nhập; kích hoạt lại thì dùng lại được.
- Tìm kiếm theo tên; xác nhận trước khi xóa (`ConfirmDialog`).
- Đây là danh sách gốc dùng xuyên suốt các module khác (điểm danh, sau trận, thống kê, đóng quỹ, đăng ký tài khoản Player).

## 2. Quản lý trận đấu (`/matches`)

- CRUD trận đấu: loại trận, đối thủ, ngày thi đấu, địa điểm, ghi chú (tùy chọn). Chỉ Admin thao tác được.
- **Loại trận**: "Thường" (mặc định) hoặc "Nội bộ" (đội tự chia nhau đá). Chọn lúc tạo và **không đổi được sau đó**, cả hai chiều.
- **Trận nội bộ** không có đối thủ và không có kết quả, hiển thị là "Trận nội bộ" kèm nhãn "Nội bộ". Không chia 2 đội: mọi cầu thủ được điểm danh và ghi bàn, kiến tạo như trận thường. Ô link highlight luôn hiện trong form (trận thường chỉ hiện khi đã có kết quả).
- Trận được coi là **"đã đấu" (quá khứ)** nếu ngày thi đấu không sau ngày hiện tại; **"sắp tới"** nếu sau ngày hiện tại. Quy tắc so sánh ngày này (`dayjs(m.date).isAfter(dayjs())`) được dùng lặp lại ở Dashboard, Thống kê và Sau trận để lọc trận.
- Database có lịch chạy tự động tạo một trận "Không rõ" cho ngày hiện tại nếu ngày đó chưa có trận — chỉ áp dụng cho đội FC Anh Em.
- Link nhanh "Cập nhật sau trận" trên mỗi trận đã đấu chỉ hiển thị với Admin (khớp với việc trang Sau trận chỉ Admin được vào).

## 3. Điểm danh (`/attendance`)

- Chọn 1 trận (mặc định là trận đầu danh sách, hoặc theo query param `?match=`), điểm danh **có mặt / vắng mặt** cho từng cầu thủ.
- **Admin**: toàn quyền — có nút "Tất cả có mặt"/"Tất cả vắng" để đánh dấu hàng loạt, sửa trạng thái từng người, và lưu.
- **User**: chỉ xem toàn bộ danh sách, trạng thái hiển thị dạng nhãn (badge), không có nút chỉnh sửa hay lưu.
- **Player**: chỉ thấy **dòng của chính mình** trong danh sách (các cầu thủ khác không hiển thị), có thể tự bật Có mặt/Vắng mặt và lưu cho bản thân; không thấy nút hành động hàng loạt.
- Khi Admin lưu: **ghi đè toàn bộ** bản ghi điểm danh cũ của trận đó (xóa rồi insert lại), không có lịch sử điểm danh theo thời gian. Cầu thủ không được đánh dấu tường minh sẽ được lưu là "vắng".
- Khi Player lưu: chỉ dòng của chính mình thay đổi. Đồng đội chưa có dữ liệu ở trận đó được ghi là "vắng", ai đã có thì giữ nguyên.
- Mỗi trận chỉ có **một** bản ghi điểm danh (không hỗ trợ nhiều đợt điểm danh cho cùng một trận).

## 4. Cập nhật sau trận (`/performance`) — chỉ Admin

Chỉ áp dụng cho **trận đã đấu**. Nếu trận chưa có dữ liệu điểm danh, mặc định coi **tất cả cầu thủ đều có mặt**; ngược lại chỉ những cầu thủ được đánh dấu "có mặt" mới xuất hiện trong các form nhập liệu bên dưới.

- **Bàn thắng / kiến tạo**: với mỗi cầu thủ có mặt, nhập số bàn thắng và số kiến tạo (không còn ràng buộc theo vị trí).
- **Thủ môn**: nhập theo từng dòng độc lập — mỗi dòng gồm chọn 1 cầu thủ (trong số cầu thủ có mặt), số bàn thua, và **số trận đã chơi** dưới dạng số thập phân trong khoảng `(0, 1]` (hỗ trợ trường hợp thay thủ môn giữa trận, ví dụ 0.5 nếu chỉ chơi nửa trận). Có thể thêm nhiều dòng thủ môn cho cùng 1 trận (khi có thay người), nhưng **một cầu thủ không được xuất hiện nhiều hơn 1 dòng** trong cùng một trận.
- **Hậu vệ**: chọn (checkbox) những cầu thủ có mặt đã thi đấu ở vị trí hậu vệ trận đó — độc lập với vị trí đăng ký (`position`) của cầu thủ.
- Bấm "Lưu" sẽ ghi đè toàn bộ 3 phần dữ liệu trên cho trận đang chọn (xóa dữ liệu cũ của trận, ghi lại dữ liệu mới).

## 5. Thống kê (`/statistics`)

Có bộ lọc **năm** dùng chung cho toàn trang (mặc định "Tất cả", hoặc chọn 1 năm cụ thể dựa trên năm thi đấu) — mọi số liệu bên dưới đều được tính lại theo năm đã chọn.

- **Trận nội bộ** không tính vào thắng/hòa/thua, tỷ lệ thắng (cả tử số lẫn mẫu số), các chuỗi trận, 5 trận gần nhất và kết quả theo mùa; không làm đứt chuỗi. Mọi số liệu khác vẫn tính, gồm cả bàn thua và số trận của thủ môn.
- **Bảng tổng hợp theo cầu thủ** (giữ từ trước): số trận tham dự / vắng của mỗi cầu thủ (chỉ tính trận đã đấu), tổng bàn thắng, tổng bàn thua (cộng dồn từ vai trò thủ môn), tổng kiến tạo. Vắng > 2 trận được tô đỏ cảnh báo. Có 3 thẻ nổi bật: Vua phá lưới, Vua kiến tạo, Tham dự nhiều nhất. Có thể sắp xếp theo mọi cột, tìm kiếm theo tên.
- **Vua phá lưới** (danh sách đầy đủ, sắp xếp giảm dần theo bàn thắng): click vào một cầu thủ để xem chi tiết từng trận đã ghi bàn.
- **Vua kiến tạo** (tương tự, sắp xếp theo kiến tạo).
- **Thủ môn xuất sắc nhất**: tổng bàn thua, tổng số trận đã bắt (cộng dồn số thập phân), và tỉ lệ bàn thua/trận (làm tròn 2 chữ số). Sắp xếp mặc định **tăng dần theo tỉ lệ bàn thua/trận** (ít thua nhất xếp đầu). Click để xem chi tiết từng trận (bàn thua, số trận của trận đó).
- **Hậu vệ tham gia nhiều nhất**: đếm số trận mỗi cầu thủ được ghi nhận đá hậu vệ, sắp xếp giảm dần. Click để xem danh sách các trận đã tham gia.

## 6. Dashboard (`/`)

Trang tổng quan, tổng hợp dữ liệu từ các module khác, không có nghiệp vụ tính toán riêng:

- Thẻ số liệu: tổng cầu thủ, tổng trận đấu, tổng bàn thắng, tổng kiến tạo (toàn bộ trận, gồm cả trận nội bộ, không phân biệt quá khứ/tương lai, không lọc theo năm).
- "Trận tiếp theo": trận đầu tiên có ngày sau hôm nay.
- "Trận đã đấu": 4 trận gần nhất trong số các trận đã diễn ra.
- Danh sách rút gọn cầu thủ.
- Khối **quỹ của đội** (xem mục 7): tổng đã đóng, tổng đã chi, quỹ còn lại.

## 7. Đóng quỹ (`/contributions`, `/contributions/:id`)

**Quỹ còn lại = Tổng đã đóng − Tổng đã chi**, tính chung cho cả đội, chỉ tính tiền đã đóng thật, không tính tiền còn thiếu. Không có số dư ban đầu: tiền đã chi từ trước phải nhập thành khoản chi. Ba số này hiện ở đầu trang danh sách đợt thu và ở Dashboard; database tự cộng từ từng giao dịch và từng khoản chi.

### Đợt thu

Mô hình 3 cấp: **Đợt thu quỹ (Contribution)** → **Nghĩa vụ đóng của từng cầu thủ (ContributionPlayer)** → **Giao dịch thanh toán (ContributionTransaction)**. Mọi thành viên trong đội đều **xem** được; chỉ **Admin của đội và SuperAdmin** được tạo, sửa, xóa đợt thu, ghi nhận thanh toán, và sửa, xóa giao dịch.

- **Tạo đợt thu mới**: nhập tên đợt, số tiền mặc định mỗi người, hạn đóng, mô tả (tùy chọn).
  - Khi tạo, hệ thống **tự động khởi tạo nghĩa vụ đóng góp cho mọi cầu thủ đang active của đội** (`is_active = true`) với số tiền = số tiền mặc định của đợt, trạng thái ban đầu `unpaid`.
- **Trang chi tiết đợt thu**: liệt kê từng cầu thủ với số tiền phải đóng / đã đóng / còn thiếu / trạng thái, và cho phép **ghi nhận thanh toán** (số tiền, hình thức: tiền mặt / chuyển khoản / khác, ngày thu, ghi chú).
  - Mỗi lần ghi nhận thanh toán: tạo 1 bản ghi giao dịch. Mỗi khi giao dịch được thêm, sửa hoặc xóa, database **tự tính lại** `amount_paid` (bằng tổng các giao dịch) và trạng thái của cầu thủ đó:
    - `amount_paid >= amount_due` → `paid` (đã đóng)
    - `0 < amount_paid < amount_due` → `partial` (đóng một phần)
    - `amount_paid == 0` → `unpaid` (chưa đóng)
    - `exempt` (miễn giảm) không tự động suy ra — chỉ được set thủ công (ở nơi khác/DB), không có UI để gán trạng thái này trong code hiện tại.
  - **Lịch sử giao dịch**: nút "Lịch sử" ở đầu trang hiện mọi giao dịch của đợt; nút "Lịch sử" ở mỗi dòng chỉ hiện giao dịch của cầu thủ đó trong đợt đang xem. Ai trong đội cũng xem được cả hai.
  - **Sửa, xóa giao dịch**: icon trên mỗi dòng lịch sử, chỉ Admin và SuperAdmin thấy. Sửa được số tiền, ngày, hình thức, ghi chú; ghi nhầm người thì xóa rồi thu lại. Xóa là xóa hẳn, có hỏi lại. Đợt đã quá hạn vẫn sửa, xóa được. Mỗi lần sửa, xóa được ghi nhật ký (ai, lúc nào, giá trị cũ), chỉ xem được trong Supabase.
- Danh sách đợt thu (`ContributionsPage`) hiện luôn hiển thị trạng thái tĩnh "Đang mở" cho mọi đợt (chưa tính theo hạn đóng hay đã thu đủ chưa).

### Khoản chi

Tab "Khoản chi" cạnh tab "Đợt thu". Khoản chi trừ vào quỹ chung, không gắn với đợt thu nào. Cả đội **xem** được; chỉ **Admin của đội và SuperAdmin** được thêm, sửa, xóa.

- Bắt buộc: nội dung, số tiền (lớn hơn 0), ngày chi, hình thức. Tùy chọn: ghi chú, ảnh hóa đơn.
- Chi nhiều hơn số quỹ đang có thì form cảnh báo nhưng vẫn lưu được; quỹ còn lại thành số âm, màu đỏ.
- Xóa là xóa hẳn, có hỏi lại, và xóa luôn ảnh. Mỗi lần sửa, xóa được ghi nhật ký (ai, lúc nào, giá trị cũ), chỉ xem được trong Supabase.
- Người thao tác thấy số mới ngay; người khác thấy khi mở hoặc tải lại trang.

### Export và import CSV

Chỉ **Admin của đội và SuperAdmin**, kiểm tra ở database.

- **Export** luôn xuất toàn bộ dữ liệu quỹ của đội ra một file, mở được bằng Excel và Google Sheets, gồm phần đầu mỗi thông tin một dòng (tên đội, lúc xuất, 3 số tổng, mã đội) và 2 bảng: đóng quỹ, khoản chi. Tiền dạng `1000000`, ngày dạng `30/12/2026`.
  - Bảng đóng quỹ: mỗi lần đóng một dòng; người chưa đóng vẫn có một dòng. "Phải đóng" và "Đã đóng" lặp lại ở người đóng nhiều lần, nên muốn cộng tiền thì dùng cột "Số tiền lần này". Thông tin của đợt (mỗi người, hạn đóng, mô tả, lúc tạo) cũng lặp lại ở mọi dòng của đợt đó; đợt không có ai phải đóng có một dòng để trống phần cầu thủ.
  - Các cột "Mã ..." ở cuối là để import lại đúng người, đúng đợt.
  - Không có ảnh chứng minh và ảnh hóa đơn.
- **Import** chỉ để khôi phục khi đã mất hết: nút chỉ bấm được khi đội **không còn đợt thu và khoản chi nào**. Vì vậy import lại cùng một file không tạo ra dòng trùng.
  - Chọn file bằng nút hoặc kéo thả vào khung. File được kiểm tra trước. Có lỗi thì báo từng dòng theo số dòng trong Excel và không ghi gì. Không lỗi thì hiện số dòng sẽ thêm và số quỹ sau khi import, bấm xác nhận mới ghi.
  - Ghi tất cả hoặc không ghi gì. Mọi số tổng được tính lại từ chi tiết; số tổng trong file lệch thì chỉ cảnh báo.
  - Chỉ nhận file của đúng đội đó. Cầu thủ không còn trong app được tạo lại với mã cũ, ở trạng thái vô hiệu hóa.
  - Tiền phải là số nguyên không âm, không có dấu ngăn cách.

## Ghi chú về trạng thái triển khai (chưa hoàn thiện / hạn chế đã biết)

- Trang danh sách đợt thu quỹ chưa tính trạng thái "đã đóng đủ" / "quá hạn" thực tế — luôn hiển thị "Đang mở".
- Import CSV không khôi phục được khi chỉ mất một phần dữ liệu quỹ.
- Điểm danh không giữ lịch sử theo thời gian — lần lưu sau ghi đè lần lưu trước.
- Phân quyền theo vai trò và tách dữ liệu theo đội được thực thi ở database (Supabase RLS); việc ẩn nút trên giao diện chỉ để dễ dùng. Mọi thành viên trong đội vẫn đọc được số điện thoại của nhau và mã mời của đội.
- Không có đăng nhập bằng email nên không tự lấy lại mật khẩu được: phải nhờ Admin của đội (cầu thủ) hoặc SuperAdmin (Admin).
