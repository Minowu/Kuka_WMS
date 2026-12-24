# Plan thực hiện — Alarm admin

Spec đã chốt: [new_feat.md](./new_feat.md)

Phạm vi: chỉ tính năng alarm. Không đụng dispatch, PDA, notification stub.

Thuật ngữ:

- **Poll**: FE gọi API định kỳ
- **Proxy**: BE đứng giữa FE và monitor `:2040`
- **confirm_polls**: số lần poll liên tiếp phải thấy lỗi mới kêu
- **Stale**: dữ liệu cũ, nguồn KUKA không còn tươi

---

## 1. Việc đã chốt, không đổi khi code

1. Bảng `alarm_settings`: `alarm_enabled` mặc định `false`, `confirm_polls` mặc định `3`
2. FE không gọi trong product:`192.168.9.250:2040`, gọi trong dev:`192.168` //Điền vào đây
3. BE gọi monitor, FE poll API WMS mỗi 5s
4. Safe status: `IDLE`, `PARKING`, `CHARGING`, `EXECUTING`
5. `kuka == null` hoặc `status` rỗng → robot lỗi
6. Mất monitor → warning `Can't connect...`, không overlay, không loa, reset bộ đếm
7. `sources.kuka.ok == false` hoặc `age` lớn → vẫn dùng data robot, hiện warning stale
8. Đủ ngưỡng → overlay đỏ 50% phủ `AdminLayout`, xuyên click, loa lặp đến khi hết lỗi hoặc tắt alarm
9. Minimize → Notification API
10. Nhiều tab kêu chồng; bộ đếm ở FE; refresh thì đếm lại từ 0
11. Nút bật/tắt + chỉnh `confirm_polls` trên Header
12. Chỉ admin

---

## 2. Kiến trúc file

Backend theo module hiện có, giống `modules/audit`: thin router, logic ở service.

```text
backend/app/modules/alarm/
  alarm_model.py
  alarm_schema.py
  alarm_service.py
  alarm_client.py
  alarm_api.py
```

Frontend theo pattern `api / hooks / store / components` đang dùng. Mỗi file UI một component.

```text
frontend/src/api/alarm.ts
frontend/src/types/alarm.ts
frontend/src/hooks/useAlarmState.ts
frontend/src/hooks/useAlarmController.ts
frontend/src/store/useAlarmStore.ts
frontend/src/components/alarm/AlarmHeaderControls.tsx
frontend/src/components/alarm/AlarmOverlay.tsx
frontend/src/components/alarm/AlarmWarningBanner.tsx
frontend/src/components/alarm/AlarmHost.tsx
frontend/public/sounds/alarm.wav
```

`AlarmHost` gắn vào `AdminLayout`. Operator/PDA/TV không mount host này.

---

## 3. Database

Bảng `alarm_settings`:

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | int PK | luôn dùng `id = 1` |
| `alarm_enabled` | bool not null | default `false` |
| `confirm_polls` | int not null | default `3`, min `1`, max `20` |
| `updated_at` | timestamptz | lần admin sửa gần nhất |

Migration alembic mới, `down_revision = f2a3b4c5d6e7`.

Seed 1 dòng `id=1` trong migration.

Đăng ký model trong `backend/alembic/env.py`.

Không tạo bảng lịch sử alarm ở phase này.

---

## 4. Backend

### 4.1 Config

Thêm vào `backend/app/core/config.py` và `.env.example`:

```text
ALARM_MONITOR_BASE_URL=http://192.168.9.250:2040
ALARM_MONITOR_TIMEOUT_SECONDS=3
ALARM_POLL_HINT_SECONDS=5
```

### 4.2 Client monitor

`alarm_client.py` dùng `httpx`, giống Fleet client.

- `GET {ALARM_MONITOR_BASE_URL}/api/state`
- timeout ngắn hơn chu kỳ poll
- lỗi mạng / timeout / HTTP lỗi → `monitor_ok = false`
- không ném 500 cho FE; API alarm vẫn 200 kèm `monitor_ok=false`

### 4.3 Service

`GET state` làm 3 việc:

1. Đọc `alarm_settings` id=1
2. Gọi monitor, rút gọn payload
3. Trả snapshot cho FE

Robot rút gọn:

```text
id, status, connection, info
```

`status` lấy từ `kuka.status`. Nếu không có `kuka` thì `status = null`.

`kuka_source_ok` lấy từ `sources.kuka.ok`.
`kuka_source_age` lấy từ `sources.kuka.age`.

BE **không** đếm `confirm_polls`. BE **không** quyết định phát loa.

Validate `PATCH settings`:

- `alarm_enabled`: bool
- `confirm_polls`: int 1..20

Chỉ admin: `require_role(ROLE_ADMIN)`.

### 4.4 API thin router

| Method | Path | Việc |
|---|---|---|
| `GET` | `/api/v1/alarm/state` | snapshot + settings |
| `PATCH` | `/api/v1/alarm/settings` | cập nhật enabled / confirm_polls |

Mount `alarm_router` trong `backend/app/main.py`, prefix `/api/v1`.

Response `GET /alarm/state`:

```json
{
  "alarm_enabled": false,
  "confirm_polls": 3,
  "monitor_ok": true,
  "kuka_source_ok": true,
  "kuka_source_age": 0,
  "robots": [
    {
      "id": "1009",
      "status": "ABNORMAL",
      "connection": "CONNECTED",
      "info": "[Job 1189][Manual Mode (...)]"
    }
  ]
}
```

Khi `monitor_ok=false`: `robots = []`.

---

## 5. Frontend

### 5.1 Poll

`useAlarmState`:

- `enabled` khi user là admin
- `refetchInterval = 5000`
- `refetchIntervalInBackground = true`

### 5.2 Bộ đếm FE

`useAlarmStore` giữ:

- `faultPollCount`
- `isAlarmActive`
- `audioUnlocked`

Mỗi lần có data mới:

```text
nếu !alarm_enabled hoặc !monitor_ok:
    reset count, tắt alarm
nếu có robot lỗi:
    count += 1
ngược lại:
    count = 0
isAlarmActive = alarm_enabled AND monitor_ok AND count >= confirm_polls
```

Robot lỗi: `status` null hoặc không thuộc safe set.

Đổi `confirm_polls` trên Header: không reset count; lần poll hiện tại so với ngưỡng mới.

Refresh: store về 0.

### 5.3 Audio

- File `frontend/public/sounds/alarm.wav`
- Chỉ `play()` loop khi `isAlarmActive`
- Click Bật alarm: `audio.play()` rồi `pause()` ngay để mở khóa autoplay
- Tắt alarm hoặc hết lỗi: `pause()` + `currentTime = 0`

### 5.4 Overlay + warning

`AlarmOverlay`: `fixed inset-0 bg-red-600/50 pointer-events-none z-40`

Header để `z` cao hơn overlay để vẫn bấm được.

`AlarmWarningBanner`:

- `monitor_ok=false` → `Can't connect...`
- `kuka_source_ok=false` hoặc age lớn → warning nguồn KUKA stale
- Banner không dùng overlay đỏ

Ngưỡng `age` lớn: `> 15` giây. Monitor poll 5s, 15s ≈ 3 nhịp mất nguồn.

### 5.5 Notification khi minimize

Khi admin bật alarm: `Notification.requestPermission()`.

Khi `document.hidden` và vừa chuyển `isAlarmActive` từ false → true:

- nếu permission `granted` → `new Notification(...)`
- loa custom vẫn cố phát; trình duyệt có thể chặn khi tab ẩn

Không dùng `window.open` popup.

### 5.6 Header

`AlarmHeaderControls` trong `Header.tsx`:

- Switch bật/tắt
- InputNumber `confirm_polls`
- Chỉ render khi `user.access.is_admin`

Gọi `PATCH /alarm/settings`, rồi invalidate query alarm state.

### 5.7 Gắn layout

`AdminLayout` render `AlarmHost` cạnh `Outlet`. Host gồm overlay + banner + chạy controller.

---

## 6. Thứ tự làm

1. Migration + model + seed `alarm_settings`
2. Config env + `alarm_client`
3. Service rút gọn monitor + API admin
4. FE api/hook/store
5. Header controls
6. Overlay, audio, warning, Notification
7. Gắn `AdminLayout`
8. Kiểm tra tay theo mục 7

Làm xong backend thì FE mới poll được. Không làm FE gọi thẳng `:2040` dù tạm.

---

## 7. Kiểm tra tay

1. Admin login, alarm mặc định tắt: robot `ABNORMAL` cũng không overlay, không loa
2. Bật alarm, `confirm_polls=3`: 2 poll đầu im, poll thứ 3 overlay + loa lặp
3. Robot về `IDLE`/`CHARGING`/`EXECUTING`/`PARKING`: tắt overlay + loa, count về 0
4. Đổi `confirm_polls=1`: poll lỗi kế tiếp kêu ngay
5. Tắt monitor hoặc sai URL: banner `Can't connect...`, không overlay, không loa
6. `sources.kuka.ok=false`: vẫn hiện robot, có warning stale
7. Overlay không chặn bấm Header / Sidebar
8. User operator không vào `AdminLayout`, gọi API alarm bị 403
9. Minimize khi đang alarm: có Notification nếu đã cấp quyền
10. Mở 2 tab admin: cả hai được kêu
11. Refresh khi đang đếm dở: đếm lại từ 0, cấu hình vẫn giữ

---

## 8. Ngoài phạm vi

- Lưu lịch sử lần báo động
- Đồng bộ bộ đếm giữa các tab
- Giữ bộ đếm qua refresh bằng `sessionStorage`
- App desktop / loa khi trình duyệt tắt hẳn
- Sửa hệ thống monitor `:2040`
