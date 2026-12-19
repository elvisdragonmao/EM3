# EM3 功能使用統計

從 v0.5.3 開始，Umami 的 Pages 顯示固定頁面分類，Events 顯示操作及結果。舊版只在部分初次載入時送出 /，不適合拿來比較改版前後的總瀏覽量。更新前已開啟的分頁可能仍在送舊格式。

## 建議看法

- **功能使用率**。用同一時間範圍內使用某功能的訪客數除以開啟登入後頁面的訪客數。事件總數反映使用頻率，同一人可以操作很多次。同一個人使用兩台裝置或不同瀏覽器也可能被分開計算。
- **登入**。從 /welcome → welcome_login → /login → login_start → login_success 看密碼登入流程。SSO 另看 sso_start、sso_success 和 sso_error。直接開啟深層連結的人可能跳過介紹頁，SSO 回呼可能開到另一個瀏覽器。
- **課程**。/course 代表開啟一門課，包含切換到另一門課。分頁事件包含預設顯示的分頁，換搜尋詞不會增加瀏覽量。教材和課程搜尋只計輸入從空白變成有字的一次。
- **檔案**。pdf_loaded 表示取得並驗證 PDF 資料，無法確認閱讀完成。zip_ready 表示打包完成，zip_incomplete 表示有檔案失敗。file_download 和 zip_download 只代表啟動操作。分享事件代表瀏覽器分享 API 的結果。
- **操作失敗率**。用 assignment_save_error 除以 assignment_saved 與 assignment_save_error 的總和。可同樣分析伺服器連線和 PDF 載入。另看開始次數和結果次數的差距，關閉分頁、取消和網路中斷都可能沒有結果。
- **同步**。依瀏覽器分組看 prefs_sync_unauthorized（HTTP 401）與 prefs_sync_error（其他錯誤）。背景重試會增加次數。未記錄每次背景同步成功，精確的請求失敗率請另查伺服器統計。
- **安裝**。pwa_installed 僅限發出安裝事件的瀏覽器。pwa_launch 表示以獨立視窗模式載入，含重新整理。瀏覽器支援程度不同，不能把安裝事件當作所有已安裝裝置。
- **前端錯誤**。client_error 與 unhandled_rejection 在每次載入各最多回報一次，沒有錯誤文字、堆疊或網址。已被應用程式處理的錯誤要看各功能事件。

## 資料邊界

本機版與伺服器版使用相同規則。EM3 僅將固定分類、固定標題與事件名交給隔離框架，不傳入實際頁面網址、查詢參數、SSO 回呼內容、課程或人員識別碼、檔名、成績、作業內容、搜尋詞、Webhook 或錯誤訊息。Umami 仍會處理瀏覽器、裝置等一般流量資訊。未設定供應商、開發模式、主機不符或開啟 Do Not Track 時不載入追蹤框架。瀏覽器阻擋與離線會使數據低估。

## 頁面對照

| 路由模板                                      | Pages                   |
| --------------------------------------------- | ----------------------- |
| `/welcome`                                    | `/welcome`              |
| `/login`                                      | `/login`                |
| `/sso`                                        | `/sso`                  |
| `/update`                                     | `/updates`              |
| `/`                                           | `/dashboard`            |
| `/courses`                                    | `/courses`              |
| `/courses/$courseId`                          | `/course`               |
| `/courses/$courseId/assign/$cmid`             | `/assignment`           |
| `/courses/$courseId/quiz/$cmid`               | `/quiz`                 |
| `/courses/$courseId/quiz/$cmid/attempt`       | `/quiz-attempt`         |
| `/courses/$courseId/assign/$cmid/grade`       | `/grading`              |
| `/courses/$courseId/announce`                 | `/compose-announcement` |
| `/courses/$courseId/quiz-builder`             | `/quiz-builder`         |
| `/courses/$courseId/write`                    | `/editor`               |
| `/courses/$courseId/discussion/$discussionId` | `/discussion`           |
| `/tasks`                                      | `/tasks`                |
| `/announcements`                              | `/announcements`        |
| `/mail`                                       | `/mail`                 |
| `/calendar`                                   | `/calendar`             |
| `/timetable`                                  | `/timetable`            |
| `/settings`                                   | `/settings`             |

## 事件索引

### 介紹、登入與版本選擇

`login_error`、`login_start`、`login_success`、`logout`、`mode_later`、`mode_local`、`mode_server`、`server_link_error`、`server_link_success`、`session_lost`、`sso_error`、`sso_start`、`sso_success`、`welcome_dashboard`、`welcome_login`

### 課程與搜尋

`appearance_reset`、`course_announcements`、`course_assignments`、`course_color`、`course_grades`、`course_hide`、`course_icon`、`course_materials`、`course_pin`、`course_teach`、`course_unhide`、`course_unpin`、`courses_search`、`materials_search`、`materials_sort`、`recent_file_open`、`search_open`、`search_select`、`semester_jump`、`syllabus_open`

### 檔案

`file_download`、`file_download_error`、`media_open`、`pdf_load_error`、`pdf_loaded`、`pdf_open`、`pdf_share`、`pdf_share_error`、`zip_download`、`zip_error`、`zip_incomplete`、`zip_ready`

### 作業與待辦

`assignment_file_added`、`assignment_file_rejected`、`assignment_save_error`、`assignment_save_start`、`assignment_saved`、`task_restore`、`task_skip`、`tasks_hide_done`、`tasks_show_done`

### 行事曆與課表

`calendar_day`、`calendar_month`、`calendar_today`、`calendar_two_weeks`、`calendar_week`、`timetable_add_slot`、`timetable_edit_code`、`timetable_import_empty`、`timetable_import_error`、`timetable_import_filled`、`timetable_import_start`、`timetable_remove_slot`、`timetable_reset`

### 公告與信件

`announcements_filter`、`announcements_mark_all`、`e3_continue`、`e3_prompt`、`mail_folder`、`mail_open`、`mail_read_toggle`、`mail_reply_external`、`mail_search`、`mail_thread`、`unread_filter`

### 測驗

`quiz_finish_error`、`quiz_finished`、`quiz_paste_open`、`quiz_practice_ai`、`quiz_practice_copy`、`quiz_review_copy`、`quiz_review_select`、`quiz_start_error`、`quiz_started`、`quiz_xml_export`

### 教學與評分

`allocation_saved`、`announcement_post_error`、`announcement_posted`、`editor_copy`、`feedback_upload`、`feedback_upload_error`、`grade_release_error`、`grades_export`、`grades_import`、`grades_import_error`、`grades_released`、`grades_schedule_cancelled`、`grades_scheduled`、`grading_error`、`grading_saved`、`submissions_export`

### 通知

`discord_connected`、`discord_removed`、`notification_test_error`、`notification_test_ok`、`push_blocked`、`push_disabled`、`push_enabled`、`push_error`、`reminder_save_error`、`reminder_settings_saved`、`reminders_disabled`、`reminders_enabled`

### 設定與同步

`cache_refresh`、`language_change`、`prefs_sync_error`、`prefs_sync_unauthorized`、`settings_export`、`settings_import`、`settings_import_error`、`settings_reset`、`settings_reset_undo`、`shortcuts_open`、`sync_retry`、`theme_change`

### 安裝與更新

`changelog_open`、`pwa_accepted`、`pwa_dismissed`、`pwa_installed`、`pwa_launch`、`pwa_prompt`、`release_notes_shown`

### 前端錯誤

`client_error`、`unhandled_rejection`
