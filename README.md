# YANZVNEDU v1.0.2 — vnEdu LMS Auto-Solver & Video Skip

Tool hỗ trợ học tập và giải bài toàn diện trên hệ thống **VNPT vnEdu LMS (`*.lms.vnedu.vn`)**, thiết kế theo kiến trúc modular của YANZKHAN:

## Tính năng chính
- **SCORM Articulate Storyline Tier 0 (100% chính xác, 0ms, không cần API Key)** — chạy trực tiếp trên các khóa `[BÀI HỌC SỐ]` Toán, Tiếng Anh và mọi môn dùng `edu-lms.lms.vnedu.vn`:
  - Phần I: Trắc nghiệm A B C D (`_player.pic*`)
  - Phần II: Câu hỏi Đúng - Sai 4 ý CTGDPT 2018 (`_player.tf_a..d`)
  - Phần III: Trả lời ngắn (`_player.dien_*`, tự đọc chuẩn đáp án thập phân dấu phẩy từ slide chấm điểm)
  - Hoàn thành 100% bài giảng SCORM lý thuyết / video qua `API_1484_11` + `autoSaveInteractive`
- **Đề thi & Bài tập COC Exam (Tất cả 9 dạng câu hỏi trên `QuestionDisplay`)**:
  - `single_choice`, `true_false`, `multiple_choice`, `table` (Đúng-Sai 4 ý CTGDPT 2018), `free_text` (Trả lời ngắn), `select_missing_word` (Điền khuyết / chọn từ), `matching` (Nối cột), `drag_drop` (Kéo thả), `essay` (Tự luận CKEditor), `rating_star`, cộng nhóm câu chùm `group_desc`.
  - Bắt nguyên gốc LaTeX từ API `startBaiThi` + phục hồi LaTeX từ thẻ MathJax `<script type="math/tex">` + tự đính kèm ảnh đồ thị/hình học cho AI Vision.
- **Local Math CAS (0ms)** + **Multi-AI 2-Pass Self-Verification**:
  - Hỗ trợ 6 nhà cung cấp AI: **Gemini (`AIza...`, thinkingBudget=2048 + Vision)**, **Groq (`gsk_...`, `gpt-oss-120b`)**, **OpenRouter (`sk-or-...`)**, **DeepSeek (`sk-...`)**, **Cerebras (`csk-...`)**, **NVIDIA NIM (`nvapi-...`)**.
- **Bỏ qua Video / Audio / Slide / PDF / Tài liệu (100%)**:
  - Hỗ trợ Module 3 (Slide/PDF), Module 5 (SCORM), Module 6 (Video gốc + xử lý an toàn chống tua `is_abnormal`), Module 7 (Tài liệu), Module 12 (Video Embed / YouTube / PhET), Module 23 (Audio), chống tạm dừng khi chuyển tab và tự chuyển sang bài chưa học tiếp theo.

## Cài đặt nhanh
### Cách 1: Chrome / Edge / Cốc Cốc Extension (Khuyên dùng)
1. Mở `chrome://extensions/` và bật **Developer mode**.
2. Chọn **Load unpacked** -> trỏ vào thư mục `YANZVNEDU_Extension/`.
3. Vào `https://thptduongdong.lms.vnedu.vn/` -> bấm nút **YANZVNEDU** góc phải (hoặc `Alt + H` / `Insert`).

### Cách 2: Tampermonkey / Violentmonkey
Cài file `YANZVNEDU.user.js`.

## Build & E2E Test
```bash
python build.py
python test_yanzvnedu.py
```
