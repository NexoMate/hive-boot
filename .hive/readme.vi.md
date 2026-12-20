# Khung Hive cho artifact

Hive là tập hợp hợp đồng khai báo cho agent, không phải runtime thực thi. Bắt đầu với [catalog](config-definitions/catalog.yaml), [invariants](config-definitions/invariants.yaml), [skill artifact](skills/artifact/SKILL.md) và [hướng dẫn tiếng Anh](README.md).

Để xem version framework đã cài và tra cứu danh mục file cùng vai trò của chúng, đọc `.hive/manifest.json`:

```sh
node -p "require('./.hive/manifest.json').frameworkVersion"
```

Manifest tóm tắt các tài nguyên của framework, không phải cấu hình dự án. Cấu hình riêng của dự án vẫn nằm trong `.hive-config/` và không được đóng gói cùng framework. Catalog và schema tiếp tục là nguồn chuẩn. Khi phát hành, đồng bộ `frameworkVersion` với version trong `package.json`; cập nhật danh mục khi thêm, xóa hoặc đổi mục đích file được đóng gói.

## Cài đặt và thiết lập

Tạo `.hive-config/` thuộc sở hữu dự án và dùng catalog cùng invariants được đóng gói để định nghĩa cấu hình cần thiết. Installer không bao gồm ví dụ project config, phase, policy, template hay registry. Chọn adapter [GitHub Copilot](adapters/github-copilot.md), [Claude](adapters/claude.md), [Cursor](adapters/cursor.md), [Kiro](adapters/kiro.md) hoặc [OpenCode](adapters/opencode.md); làm theo cách gọi thủ công và kiểm tra quyền truy cập. Hai skill chuẩn `artifact` và `getting-started` vẫn nằm trong `.hive/skills/`. Với agent được chọn, installer tạo hai wrapper skill native mỏng trỏ tới skill chuẩn; chưa xác minh nền tảng có tự phát hiện hoặc nạp chúng hay không.

### Cài đặt bằng GitHub installer

Installer yêu cầu Node.js 20+, npm, kết nối mạng và quyền truy cập repository GitHub; hỗ trợ Linux, macOS và Windows. Đường dẫn ghi theo kế hoạch từ chối thành phần symlink; symlink legacy được giữ lại và cảnh báo. Installer kiểm tra lại đường dẫn trước khi ghi và xóa legacy. API filesystem portable của Node không thể gắn mọi thao tác với thư mục cha đã xác thực, vì vậy việc thay thế thư mục/đường dẫn đồng thời giữa bước kiểm tra và thao tác filesystem vẫn có thể chuyển hướng thao tác ghi hoặc xóa. Không chạy cài đặt khi tiến trình khác đang thay đổi các thư mục đích. Chạy tại thư mục gốc của dự án đích:

```sh
npx github:cuongnm0808/hiveboot init
```

Chế độ tương tác cho phép chọn agent, quyết định ghi đè hay bỏ qua từng file xung đột, đồng thời hỏi riêng có xóa từng integration cũ khớp chính xác hay không. Với automation:

```sh
npx github:cuongnm0808/hiveboot init --non-interactive --agents copilot,claude --on-conflict error
```

Chế độ không tương tác mặc định dùng `error`: xung đột sẽ dừng cài đặt trước khi ghi file. `skip` giữ nguyên file xung đột, cài các file khác và cảnh báo cài đặt có thể chưa đầy đủ. `overwrite` chỉ thay thế các file khác nội dung trong kế hoạch trên Linux và macOS. Trên Windows, thao tác ghi đè file hiện có bị từ chối vì API filesystem portable của Node.js không thể giữ ACL hiện tại khi thay thế atomic; vẫn có thể cài file mới. File giống hệt được giữ nguyên. Integration cũ của agent chỉ bị xóa nếu nội dung byte khớp chính xác định dạng installer trước đây. Chế độ không tương tác mặc định giữ lại và cảnh báo; `--remove-legacy` cho phép xóa các file khớp, còn chế độ tương tác hỏi riêng từng file phù hợp. File đã chỉnh sửa, là symlink hoặc không được hỗ trợ sẽ được giữ lại và cảnh báo. Installer cài `.hive/`, hai bản sao độc lập của knowledge defaults và hai wrapper skill native cho mỗi agent được chọn. Installer không sao chép cấu hình dự án còn lại, không chạy onboarding, không cấp quyền cho agent và không bảo đảm agent tự phát hiện hoặc nạp wrapper. Cách cài thủ công vẫn được hỗ trợ.

Để bật onboarding knowledge, installer có thể sao chép [knowledge.schema.json](defaults/knowledge.schema.json) tới `.hive-config/knowledge/schema.json` và [knowledge-fields.yaml](defaults/knowledge-fields.yaml) tới `.hive-config/knowledge/fields.yaml`. Khi cài thủ công, có thể sao chép các file này tới cùng đích. Đây là các mặc định độc lập có thể chỉnh sửa, không phải cấu hình dự án hoàn chỉnh. Tạo cấu hình phase knowledge, delta policy, template, project descriptor và registry theo catalog trước khi sử dụng.

## Cấu hình dự án

### Context và phase quy trình dự án

`getting-started` có thể bootstrap dự án mới từ
[config.yaml](config-definitions/config.yaml) mà không cần knowledge master.
Agent đề xuất các bản sao schema, field policy và định nghĩa workflow thuộc dự
án, không trực tiếp ghi chúng. Với dự án mới, đề xuất đồng thời project
descriptor có `project.workflow`, tham chiếu và nội dung source registry,
strategy registry cùng cấu hình artifact cần thiết. Mỗi đích chưa tồn tại
dùng absent-base; file hiện có dùng revision chính xác. Installer vẫn chỉ cài các knowledge defaults đã
có. Để bật, khai báo `project.workflow` với `definition`, `schema` và `fields`
trỏ vào config root đã chọn. Dự án được tùy chỉnh schema, nguồn, policy và tiêu
chí nhưng không thể vô hiệu hóa invariant an toàn. Mỗi field cần bằng chứng
được phép hoặc một câu hỏi tập trung; không tự bịa giá trị.

Trong onboarding, `getting-started` đề xuất phase SDLC theo dự án sau khi người dùng xác nhận; ví dụ requirements, design, implementation và testing không phải danh sách bắt buộc. Không tạo master `getting-started.json`. Project workflow định nghĩa dependency, output, gate và acceptance; mỗi phase đã xác nhận có artifact config riêng.

Schema và policy cho field dùng chung được định nghĩa một lần trong `.hive-config/shared/`. `fields.yaml` của phase chứa field riêng theo phase cùng semantic tương ứng. Dùng `meaning`, `quality_criteria` và `validation.semantic_rules` khi cần; JSON Schema vẫn là chuẩn về cấu trúc, type và requiredness. TDD là hướng dẫn test-first dạng mô tả xuyên implementation/testing, không phải phase riêng mặc định. Mọi config đi qua workflow đề xuất cấu hình đã review; không ghi trực tiếp.

Layout config theo phase: mỗi phase có thành phần riêng trong `.hive-config/phases/<ten-phase>/` (`phase.yaml`, `schema.json`, `fields.yaml`, `delta-policy.yaml`, `template.md`, tùy chọn `artifacts/`). Cấu hình artifact knowledge nằm trong `.hive-config/knowledge/`, cùng cấp với `.hive-config/phases/` chứ không nằm bên trong. Context chung nằm riêng ở `.hive-config/shared/` và lưu tách biệt với context theo phase (`master/context/shared.json`, `master/context/phases/<phase>.json`). Mỗi artifact khai báo output path của chính nó trong `phase.yaml`.

Dự án chỉ dùng artifact có thể yêu cầu bật workflow một cách tường minh.
Đề xuất các file workflow độc lập cùng thay đổi `project.workflow` trong
project descriptor hiện có, giữ nguyên các field và artifact hiện tại; vẫn áp
dụng quy trình duyệt và apply có guard. Không tự động bật workflow.

Phase quy trình dự án tách biệt phase artifact, có dependency và nhiều artifact,
output, gate và acceptance ở cả hai mức. Mọi output và tiêu chí phải đạt dựa
trên bằng chứng được phép, sau đó người có thẩm quyền duyệt snapshot chính xác.
Thay đổi cấu hình, output, bằng chứng hoặc dependency liên quan làm approval
mất hiệu lực. Dự án không khai báo `project.workflow` giữ nguyên workflow
artifact hiện tại.

Thay đổi cấu hình, schema và policy dùng
[workflow đề xuất cấu hình](workflow/configuration.yaml) riêng, không dùng
CR/delta artifact. Approval gắn với nội dung, base và toàn bộ dependency đã
kiểm tra. Apply yêu cầu guard, isolation, atomic hoặc phục hồi đầy đủ, kết quả
bền vững và đối soát đã xác minh; nếu không thì dừng. Xem thêm
[workflow phase](workflow/project-phases.yaml). Hợp đồng khai báo và test tĩnh
không chứng minh agent thực thi, có quyền, isolation, atomic hay khả năng phục
hồi; tiêu chí không phải lệnh và không được chạy.

Tạo các file dự án cần thiết trong `.hive-config/`, dùng [catalog](config-definitions/catalog.yaml) làm tài liệu cấu hình chuẩn và [invariants](config-definitions/invariants.yaml) để kiểm tra ràng buộc an toàn. Tối thiểu, định nghĩa config root và boundary đầu ra, schema và phase sẽ dùng, policy giải quyết field, cùng source hoặc strategy mà phase cần. Hai knowledge defaults chỉ là đầu vào có thể chỉnh sửa cho knowledge phase, không thay thế việc định nghĩa phase hoặc policy.

Kiểm tra boundary đầu ra tách biệt, không lồng nhau; đường dẫn và đích tuân thủ catalog, chỉ dùng placeholder được tài liệu hóa. Đầu ra bên ngoài cần cấu hình tường minh và quyền thực tế của nền tảng. Giới hạn số lần thử và kiểm tra giới hạn của field và phase. Đăng ký source hay strategy không cấp quyền truy cập; MCP còn cần allowlist và quyền thực tế của nền tảng. Không đưa thông tin xác thực hoặc bí mật vào cấu hình, bằng chứng, prompt, đầu ra hay checkpoint.

## Onboarding và giải quyết field

Gọi [getting-started](skills/getting-started/SKILL.md) để thu thập knowledge từng phần, mỗi lần một câu hỏi cụ thể. Lần khởi tạo đầu không được phụ thuộc master knowledge chưa tồn tại. Dùng nguồn được phép, xác thực từng field và lưu bằng chứng an toàn. Thiếu bằng chứng hoặc xung đột làm field bị chặn và run chuyển sang `needs_human`; hỏi con người làm rõ, không tự bịa. Chỉ bỏ field tùy chọn khi con người xác nhận, không còn xung đột và schema cho phép. Không bỏ qua field bắt buộc hoặc xung đột.

Chỉ lưu tiến độ an toàn trong `~temp/<user-scope>/<run-id>/` khi đã xác minh khả năng ghi checkpoint bền vững và khôi phục. Tiếp tục từ checkpoint hợp lệ trong cùng user scope và field, giữ các field đã giải quyết không bị ảnh hưởng; hỏi con người chọn nếu có nhiều run phù hợp. Kiểm tra thay đổi config và schema, chặn field bị ảnh hưởng để xem xét; không dựng lại trạng thái thiếu từ chat hoặc chạy lại action có kết quả không chắc chắn. Chi tiết trong [lifecycle](workflow/lifecycle.yaml).

## Phê duyệt, apply và khôi phục

`master/` là trạng thái JSON hoặc YAML hiện hành duy nhất; `changes/` chứa change request (CR) và delta; `generated/` chứa Markdown sinh ra. Bản nháp hoặc delta không phải master. Khi tạo mới dùng dấu mốc master vắng mặt tường minh; khi cập nhật dùng revision hiện tại. Onboarding knowledge đã tồn tại phải đề xuất CR/delta mới, không ghi đè trực tiếp.

Đưa snapshot delta bất biến cho người có thẩm quyền phê duyệt. Kiểm tra lại phê duyệt, base và toàn bộ phụ thuộc xác thực; kiểm tra candidate đầy đủ theo schema, tham chiếu và quy tắc liên trường. Xung đột hoặc thay đổi base phải dừng apply và yêu cầu delta cùng phê duyệt mới. Trước khi ghi, xác minh quyền, isolation, guarded atomic apply hoặc khôi phục đầy đủ, bản ghi thao tác bền vững và cập nhật CR an toàn theo [publish](workflow/publish.yaml). Nếu chưa biết khả năng nào, dừng và hỏi con người hoặc tìm công cụ đã được xác minh. Khi apply thất bại hoặc bị gián đoạn, kiểm tra bằng chứng bền vững và đối soát kết quả thực tế dưới guard cần thiết; không báo thành công hay tự apply lại khi kết quả chưa chắc chắn.

Chỉ build Markdown khi có yêu cầu, từ master hiện tại đã kiểm tra và template cấu hình, không từ bản nháp. Cấu hình ignore `/generated/` và `/~temp/`; từ chối Markdown đã được Git theo dõi ngoài boundary `diagrams/` hoặc khi không xác định được trạng thái, không tự thay đổi Git index. Apply không tự build hoặc dọn dẹp. Sau apply đã xác minh, có thể ghi master provenance bên ngoài master tại `changes/provenance.json`; registry ánh xạ master path tới danh tính artifact, revision kết quả, CR/delta đã apply, digest và operation. Chỉ dọn dẹp khi được yêu cầu hoặc có policy rõ ràng, với isolation đã xác minh: giữ phase CR chưa hoàn tất, delta chưa apply, CR được record master provenance tham chiếu và run đang hoạt động hoặc bị chặn. Không suy ra điều kiện từ nội dung master hoặc record bị thiếu. Chỉ xóa change đủ điều kiện và không thay đổi master. Hive không tự tạo Git commit.

### Diagram companion

Master có thể link tới một diagram Mermaid mà không chứa inline: schema giữ một `diagramRef` {id, title, path, format, digest}, còn diagram nằm trong file Markdown companion được track dưới boundary `diagrams/` (template mặc định của phase là `diagrams/{artifact_slug}/{diagram_id}.md`). Copy [snippet diagramRef](defaults/diagram-ref.schema.json) vào `$defs` của schema dự án để bật tính năng. Thay đổi companion được soạn ở staging riêng cho từng delta trong `changes/`, review và phê duyệt cùng delta master thay đổi tham chiếu, rồi apply tất cả-hoặc-không-cùng lúc; digest trong tham chiếu là SHA-256 của đúng bytes companion, và Markdown sinh ra có thể link tới companion nhưng không bao giờ inline nội dung của nó.

## Kiểm thử và giới hạn

Runtime và test dùng TypeScript; `npm run typecheck` chạy `tsc --noEmit`, còn `npm run test:runtime` chạy kiểm thử runtime.

Các test kiểm tra file khai báo, liên kết cục bộ và runtime Node.js, không chứng minh hành vi agent, quyền công cụ hay atomicity. Agent conformance là công việc riêng; khả năng chưa có điều kiện kiểm tra vẫn chưa được xác minh.
