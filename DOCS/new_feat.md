# Spec đã chốt — Alarm admin (hình + âm thanh)

Plan thực hiện: [alarm_plan.md](./alarm_plan.md)

## 1. Mục tiêu

Thêm alarm hình ảnh + âm thanh cho **admin** trên website WMS.

- Bật/tắt trên Header của `AdminLayout`, chỉ `admin`
- Chỉnh `confirm_polls`: số lần poll **liên tiếp** phải thấy robot lỗi thì mới phát loa, tránh spam do lỗi thoáng qua
- Khi đang ở website: overlay đỏ opacity 50% + phát âm thanh lặp
- Khi minimize: xin quyền Notification API để hiện popup hệ thống

## 2. Quyết định lưu trữ

Tạo bảng mới `alarm_settings` (1 dòng cấu hình toàn hệ thống).

| Cột | Ý nghĩa | Mặc định |
|---|---|---|
| `alarm_enabled` | Admin bật/tắt alarm | `false` |
| `confirm_polls` | Số poll liên tiếp để xác nhận lỗi | `3` |

Không lưu trạng thái robot / bộ đếm poll vào DB.

- Cấu hình: giá trị admin đặt, nằm DB
- Runtime: overlay, audio, bộ đếm — nằm FE từng tab

Lý do không gắn cột vào `users`: công tắc dùng chung cho website admin, không phải preference từng tài khoản.

Lý do không tái sử dụng `notification`: bảng đó đã drop, API hiện chỉ còn stub.

## 3. Nguồn dữ liệu và luồng

FE **không** gọi `http://192.168.9.250:2040`. BE gọi monitor, tạo API alarm mới, FE poll API WMS mỗi **5 giây**.

```text
Admin FE --5s--> GET /api/v1/alarm/state
                    |
                    +--> BE GET monitor :2040/api/state
                    +--> rút gọn robots: id, status, connection, info
                    +--> kèm alarm_enabled, confirm_polls, monitor_ok, kuka_source_ok
```

URL monitor để trong `.env`, không hardcode trên FE.

Điều kiện robot lấy từ `robots[].kuka.status`. Không so `kuka.info == "IDLE"` vì `info` là chuỗi dạng `[Job 452][Idle (...)]`.

## 4. Điều kiện báo động

Tập trạng thái an toàn:

```text
SAFE_STATUSES = {IDLE, PARKING, CHARGING, EXECUTING}
```

Robot bị coi là lỗi khi:

- `kuka` là `null`, hoặc
- `kuka.status` rỗng / không thuộc `SAFE_STATUSES`

Đếm poll khi `alarm_enabled == true`, monitor kết nối được, và có ít nhất 1 robot lỗi. Overlay + loa chỉ bật khi số poll liên tiếp đạt `confirm_polls`.

Pseudo code, không nested-if:

```text
isRobotFault(robot):
    status = robot.kuka.status nếu có, ngược lại rỗng
    return status không thuộc SAFE_STATUSES

hasFault = bất kỳ robot nào isRobotFault
shouldCount = alarm_enabled AND monitor_ok AND hasFault
```

## 5. Hành vi UI / âm thanh

| Tình huống | Hình | Âm thanh |
|---|---|---|
| Đủ `confirm_polls` lần poll liên tiếp có robot lỗi | Overlay đỏ 50%, phủ `AdminLayout`, không chặn click | Lặp đến khi hết robot lỗi hoặc admin tắt alarm |
| BE không kết nối được monitor | Warning `Can't connect...` | Không kêu, không overlay đỏ; reset bộ đếm, tắt overlay/loa nếu đang báo |
| `sources.kuka.ok == false` hoặc `age` lớn | Vẫn dùng dữ liệu robot; hiện warning nguồn KUKA stale | Vẫn xét alarm theo `status` đang có |

Nhiều tab admin: chấp nhận kêu chồng. Mỗi tab tự đếm.

Bộ đếm nằm FE. Refresh tab thì bộ đếm về 0. `alarm_enabled` và `confirm_polls` không mất vì nằm DB.

Admin bấm Bật alarm: vừa lưu cấu hình, vừa mở khóa audio, vừa xin quyền Notification.

## 6. Kỹ thuật đã chốt

- Poll FE: 5 giây, khớp `"poll": 5` của monitor
- Không thêm header keep-alive từ trình duyệt
- API alarm chỉ admin
- Overlay `pointer-events: none` để Header vẫn bấm được nút tắt

## 7. Response mẫu monitor

###P/S###:
- Đoạn response mẫu 
`
{
    "now": 1797910669.1459663,
    "ssid": "AMR ALK",
    "poll": 5,
    "thresholds": {
        "weak": -70,
        "bad": -75,
        "drop": -70,
        "late": -58
    },
    "map": {
        "available": true,
        "w": 3990,
        "h": 1914,
        "res": 0.05,
        "ox": 0.0,
        "oy": 0.0,
        "v": 1796700919
    },
    "sources": {
        "unifi": {
            "ok": false,
            "err": "URLError: <urlopen error _ssl.c:1063: The handshake operation timed out>",
            "ts": 1797908891.247597,
            "age": 1778
        },
        "kuka": {
            "ok": true,
            "err": "",
            "ts": 1797910669.130086,
            "age": 0
        }
    },
    "ntp": {
        "ok": true,
        "server": ""
    },
    "kpi": {
        "robots": 12,
        "online": 11,
        "avg_signal": -39,
        "worst_signal": -47,
        "drops_today": 59,
        "unreliable_today": 351,
        "weak_today": 4,
        "late_today": 19,
        "obstacle_today": 277,
        "disconnected_today": 139,
        "roams_today": 715,
        "ntp_err": [],
        "ntp_ok": [
            "1001",
            "1002",
            "1003",
            "1004",
            "1005",
            "1006",
            "1007",
            "1008",
            "1010",
            "1011",
            "1012"
        ],
        "pdas": 42,
        "pdas_online": 22
    },
    "robots": [
        {
            "id": "1001",
            "ip": "192.168.9.40",
            "key": "78:be:81:79:ad:1d",
            "wifi": {
                "mac": "78:be:81:79:ad:1d",
                "ip": "192.168.9.40",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_18",
                "ap_mac": "1c:6a:1b:76:f4:de",
                "ch": 6,
                "signal": -35,
                "tx": 144,
                "rx": 104,
                "retry_pct": 47.2,
                "satisfaction": 100,
                "uptime": 3315,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797908540.0107136,
                "last_roam": 1797908540.0107136,
                "offline_since": null
            },
            "kuka": {
                "ts": 1797910652.565,
                "robot": "1001",
                "x": 171.707,
                "y": 77.495,
                "theta": 90.39,
                "status": "IDLE",
                "connection": "CONNECTED",
                "info": "[Job 452][Idle (小车空闲)]",
                "node": "41",
                "speed": 0.0,
                "mileage": 128886.0,
                "battery": null,
                "commandable": "COMMANDABLE",
                "alerts": [],
                "conn_since": 1797908916.309
            },
            "ntp_last": 3826,
            "kdb": {
                "battery": 88.0,
                "mission": "",
                "warning": "noError-idle",
                "map": "CNC001"
            },
            "plan": null,
            "plan_dest": null,
            "today": {
                "alert": 32,
                "alert_clear": 31,
                "connected": 31,
                "disconnect": 3,
                "disconnected": 13,
                "reconnect": 3,
                "roam": 90,
                "unifi_gap": 4,
                "unreliable": 31,
                "cls_ok": 31,
                "cls_power": 13
            }
        },
        {
            "id": "1002",
            "ip": "192.168.9.41",
            "key": "78:be:81:78:9b:d3",
            "wifi": {
                "mac": "78:be:81:78:9b:d3",
                "ip": "192.168.9.41",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_7",
                "ap_mac": "1c:6a:1b:76:ea:3a",
                "ch": 11,
                "signal": -47,
                "tx": 144,
                "rx": 6,
                "retry_pct": 88.2,
                "satisfaction": 100,
                "uptime": 4651,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797908834.1994002,
                "last_roam": 1797908834.1994002,
                "offline_since": null
            },
            "kuka": {
                "ts": 1797910645.844,
                "robot": "1002",
                "x": 169.186,
                "y": 9.321,
                "theta": -179.86,
                "status": "CHARGING",
                "connection": "CONNECTED",
                "info": "[Job 19192][Charging (充电中)]",
                "node": "190",
                "speed": 0.0,
                "mileage": 114342.0,
                "battery": null,
                "commandable": "COMMANDABLE",
                "alerts": [],
                "conn_since": 1797909766.629
            },
            "ntp_last": 440234,
            "kdb": {
                "battery": 85.0,
                "mission": "986f6be9-54e5-4b77-b156-d8aa05846fe9",
                "warning": "noError-charging",
                "map": "CNC001"
            },
            "plan": null,
            "plan_dest": null,
            "today": {
                "alert": 25,
                "alert_clear": 23,
                "connected": 28,
                "disconnect": 5,
                "disconnected": 9,
                "reconnect": 6,
                "roam": 64,
                "robot_off": 1,
                "unreliable": 28,
                "cls_late": 1,
                "cls_power": 9,
                "cls_ok": 26,
                "cls_weak": 1
            }
        },
        {
            "id": "1003",
            "ip": "192.168.9.42",
            "key": "c0:09:25:80:ed:5b",
            "wifi": {
                "mac": "c0:09:25:80:ed:5b",
                "ip": "192.168.9.42",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_6",
                "ap_mac": "1c:6a:1b:76:e6:78",
                "ch": 6,
                "signal": -36,
                "tx": 144,
                "rx": 78,
                "retry_pct": 36.3,
                "satisfaction": 100,
                "uptime": 1482,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797908316.2286363,
                "last_roam": 1797908316.2286363,
                "offline_since": null
            },
            "kuka": {
                "ts": 1797909026.576,
                "robot": "1003",
                "x": 169.395,
                "y": 11.603,
                "theta": -179.44,
                "status": "OFFLINE",
                "connection": "DISCONNECTED",
                "info": "[Job 18944][Manual Mode (设备处于手动状态)]",
                "node": "192",
                "speed": 0.0,
                "mileage": 108014.0,
                "battery": null,
                "commandable": "NOT_COMMANDABLE",
                "alerts": [],
                "conn_since": 1797909026.576
            },
            "ntp_last": 1462,
            "kdb": {
                "battery": 81.0,
                "mission": "",
                "warning": "noError-manualMode",
                "map": "CNC001"
            },
            "plan": null,
            "plan_dest": null,
            "today": {
                "alert": 23,
                "alert_clear": 22,
                "connected": 17,
                "disconnect": 2,
                "disconnected": 7,
                "reconnect": 2,
                "roam": 51,
                "unifi_gap": 1,
                "unreliable": 18,
                "cls_ok": 15,
                "cls_late": 3,
                "cls_power": 7
            }
        },
        {
            "id": "1004",
            "ip": "192.168.9.43",
            "key": "c0:09:25:80:dc:0d",
            "wifi": {
                "mac": "c0:09:25:80:dc:0d",
                "ip": "192.168.9.43",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_1F_23",
                "ap_mac": "1c:6a:1b:76:e3:72",
                "ch": 1,
                "signal": -38,
                "tx": 104,
                "rx": 144,
                "retry_pct": 40.9,
                "satisfaction": 100,
                "uptime": 497,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797908540.0107136,
                "last_roam": 1797908540.0107136,
                "offline_since": null
            },
            "kuka": {
                "ts": 1797910638.268,
                "robot": "1004",
                "x": 169.396,
                "y": 14.604,
                "theta": -179.49,
                "status": "IDLE",
                "connection": "CONNECTED",
                "info": "[Job 21406][Idle (小车空闲)]",
                "node": "195",
                "speed": 0.0,
                "mileage": 96003.0,
                "battery": null,
                "commandable": "COMMANDABLE",
                "alerts": [],
                "conn_since": 1797908442.542
            },
            "ntp_last": 486317,
            "kdb": {
                "battery": 77.0,
                "mission": "",
                "warning": "",
                "map": "CNC001"
            },
            "plan": null,
            "plan_dest": null,
            "today": {
                "alert": 29,
                "alert_clear": 28,
                "connected": 39,
                "disconnect": 5,
                "disconnected": 12,
                "reconnect": 5,
                "roam": 102,
                "unreliable": 39,
                "cls_ok": 39,
                "cls_power": 12
            }
        },
        {
            "id": "1005",
            "ip": "192.168.9.44",
            "key": "b0:8c:b3:b1:43:5a",
            "wifi": {
                "mac": "b0:8c:b3:b1:43:5a",
                "ip": "192.168.9.44",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_1F_23",
                "ap_mac": "1c:6a:1b:76:e3:72",
                "ch": 1,
                "signal": -39,
                "tx": 144,
                "rx": 144,
                "retry_pct": 81.1,
                "satisfaction": 100,
                "uptime": 29,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797908881.2473266,
                "last_roam": null,
                "offline_since": null
            },
            "kuka": {
                "ts": 1797910595.964,
                "robot": "1005",
                "x": 169.167,
                "y": 8.114,
                "theta": 178.21,
                "status": "CHARGING",
                "connection": "CONNECTED",
                "info": "[Job 3909][Charging (充电中)]",
                "node": "188",
                "speed": 0.0,
                "mileage": 104394.0,
                "battery": null,
                "commandable": "COMMANDABLE",
                "alerts": [],
                "conn_since": 1797909415.124
            },
            "ntp_last": 576990,
            "kdb": {
                "battery": 79.0,
                "mission": "c68c3718-9e74-448a-a546-1661e0917a45",
                "warning": "noError-charging",
                "map": "CNC001"
            },
            "plan": null,
            "plan_dest": null,
            "today": {
                "alert": 21,
                "alert_clear": 19,
                "connected": 24,
                "disconnect": 6,
                "disconnected": 8,
                "reconnect": 7,
                "roam": 57,
                "robot_off": 1,
                "unreliable": 24,
                "cls_ok": 23,
                "cls_late": 1,
                "cls_power": 8
            }
        },
        {
            "id": "1006",
            "ip": "192.168.9.45",
            "key": "c0:09:25:81:00:ed",
            "wifi": {
                "mac": "c0:09:25:81:00:ed",
                "ip": "192.168.9.45",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_1F_23",
                "ap_mac": "1c:6a:1b:76:e3:72",
                "ch": 1,
                "signal": -39,
                "tx": 144,
                "rx": 144,
                "retry_pct": 56.3,
                "satisfaction": 100,
                "uptime": 1897,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797908540.0107136,
                "last_roam": 1797908540.0107136,
                "offline_since": null
            },
            "kuka": {
                "ts": 1797910668.648,
                "robot": "1006",
                "x": 169.403,
                "y": 15.59,
                "theta": 179.48,
                "status": "IDLE",
                "connection": "CONNECTED",
                "info": "[Job 10117][Idle (小车空闲)]",
                "node": "196",
                "speed": 0.0,
                "mileage": 110230.0,
                "battery": null,
                "commandable": "COMMANDABLE",
                "alerts": [],
                "conn_since": 1797910047.478
            },
            "ntp_last": 183634,
            "kdb": {
                "battery": 80.0,
                "mission": "",
                "warning": "",
                "map": "CNC001"
            },
            "plan": null,
            "plan_dest": null,
            "today": {
                "alert": 12,
                "alert_clear": 10,
                "connected": 19,
                "disconnect": 1,
                "disconnected": 4,
                "reconnect": 1,
                "roam": 56,
                "unifi_gap": 1,
                "unreliable": 19,
                "cls_ok": 16,
                "cls_power": 4,
                "cls_late": 1,
                "cls_weak": 2
            }
        },
        {
            "id": "1007",
            "ip": "192.168.9.46",
            "key": "78:be:81:79:a6:cf",
            "wifi": {
                "mac": "78:be:81:79:a6:cf",
                "ip": "192.168.9.46",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_9",
                "ap_mac": "1c:6a:1b:76:ea:98",
                "ch": 6,
                "signal": -43,
                "tx": 52,
                "rx": 78,
                "retry_pct": 38.3,
                "satisfaction": 100,
                "uptime": 1334,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797908812.8946364,
                "last_roam": 1797908812.8946364,
                "offline_since": null
            },
            "kuka": {
                "ts": 1797910630.803,
                "robot": "1007",
                "x": 169.407,
                "y": 12.598,
                "theta": 179.51,
                "status": "IDLE",
                "connection": "CONNECTED",
                "info": "[Job 15610][Idle (小车空闲)]",
                "node": "193",
                "speed": 0.0,
                "mileage": 103431.0,
                "battery": null,
                "commandable": "COMMANDABLE",
                "alerts": [],
                "conn_since": 1797908893.705
            },
            "ntp_last": 264652,
            "kdb": {
                "battery": 86.0,
                "mission": "",
                "warning": "noError-idle",
                "map": "CNC001"
            },
            "plan": null,
            "plan_dest": null,
            "today": {
                "alert": 15,
                "alert_clear": 14,
                "connected": 15,
                "disconnect": 1,
                "disconnected": 5,
                "reconnect": 2,
                "roam": 59,
                "robot_off": 1,
                "unreliable": 15,
                "cls_ok": 15,
                "cls_power": 5
            }
        },
        {
            "id": "1008",
            "ip": "192.168.9.47",
            "key": "78:be:81:79:ad:0f",
            "wifi": {
                "mac": "78:be:81:79:ad:0f",
                "ip": "192.168.9.47",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_1F_23",
                "ap_mac": "1c:6a:1b:76:e3:72",
                "ch": 1,
                "signal": -38,
                "tx": 130,
                "rx": 144,
                "retry_pct": 47.8,
                "satisfaction": 100,
                "uptime": 17036,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797908540.0107136,
                "last_roam": 1797908540.0107136,
                "offline_since": null
            },
            "kuka": {
                "ts": 1797910669.129,
                "robot": "1008",
                "x": 166.399,
                "y": 13.763,
                "theta": 89.74,
                "status": "EXECUTING",
                "connection": "CONNECTED",
                "info": "[Job 3997][Executing (小车指令执行中)]",
                "node": "902",
                "speed": 0.81,
                "mileage": 97746.0,
                "battery": null,
                "commandable": "COMMANDABLE",
                "alerts": [],
                "conn_since": 1797910614.614
            },
            "ntp_last": 68711,
            "kdb": {
                "battery": 85.0,
                "mission": "",
                "warning": "noError-idle",
                "map": "CNC001"
            },
            "plan": [
                [
                    166.4,
                    14.6
                ],
                [
                    166.4,
                    15.6
                ],
                [
                    166.4,
                    16.68
                ],
                [
                    166.4,
                    18.18
                ],
                [
                    166.4,
                    19.6
                ],
                [
                    168.75,
                    19.6
                ],
                [
                    171.0,
                    21.4
                ],
                [
                    172.5,
                    21.4
                ],
                [
                    174.0,
                    21.4
                ],
                [
                    175.5,
                    21.4
                ],
                [
                    177.0,
                    21.4
                ],
                [
                    178.5,
                    21.4
                ],
                [
                    180.0,
                    21.4
                ],
                [
                    181.5,
                    23.12
                ],
                [
                    181.5,
                    24.62
                ],
                [
                    181.5,
                    26.12
                ],
                [
                    180.07,
                    27.64
                ],
                [
                    180.07,
                    29.14
                ],
                [
                    180.07,
                    30.2
                ],
                [
                    180.07,
                    30.9
                ],
                [
                    180.07,
                    32.12
                ],
                [
                    180.07,
                    33.12
                ],
                [
                    180.07,
                    34.12
                ],
                [
                    180.07,
                    35.12
                ],
                [
                    180.07,
                    36.12
                ],
                [
                    180.07,
                    37.12
                ],
                [
                    180.07,
                    38.5
                ],
                [
                    180.07,
                    39.9
                ],
                [
                    180.07,
                    41.12
                ],
                [
                    180.07,
                    42.2
                ],
                [
                    180.07,
                    43.12
                ],
                [
                    180.07,
                    44.12
                ],
                [
                    180.07,
                    45.12
                ],
                [
                    180.07,
                    46.12
                ],
                [
                    180.07,
                    47.12
                ],
                [
                    180.07,
                    48.12
                ],
                [
                    180.07,
                    49.12
                ],
                [
                    180.07,
                    50.12
                ],
                [
                    180.07,
                    51.12
                ],
                [
                    180.07,
                    52.12
                ],
                [
                    180.07,
                    53.12
                ],
                [
                    180.07,
                    54.5
                ],
                [
                    180.07,
                    55.12
                ],
                [
                    180.07,
                    56.12
                ],
                [
                    180.07,
                    57.12
                ],
                [
                    180.07,
                    58.12
                ],
                [
                    180.07,
                    59.12
                ],
                [
                    180.07,
                    60.12
                ],
                [
                    180.07,
                    61.12
                ],
                [
                    180.07,
                    62.12
                ],
                [
                    180.07,
                    62.74
                ],
                [
                    180.07,
                    64.12
                ],
                [
                    180.07,
                    65.12
                ],
                [
                    180.07,
                    66.12
                ],
                [
                    180.07,
                    67.12
                ],
                [
                    180.07,
                    68.12
                ],
                [
                    180.07,
                    69.12
                ],
                [
                    180.07,
                    70.12
                ],
                [
                    180.07,
                    71.12
                ],
                [
                    180.07,
                    72.12
                ],
                [
                    180.07,
                    73.12
                ],
                [
                    180.07,
                    74.45
                ],
                [
                    178.57,
                    74.45
                ],
                [
                    177.07,
                    74.45
                ],
                [
                    175.57,
                    74.45
                ],
                [
                    174.07,
                    74.45
                ],
                [
                    172.57,
                    74.45
                ],
                [
                    171.07,
                    74.45
                ],
                [
                    169.4,
                    74.45
                ],
                [
                    169.4,
                    76.6
                ],
                [
                    169.4,
                    78.1
                ],
                [
                    169.4,
                    79.6
                ],
                [
                    169.4,
                    80.75
                ],
                [
                    170.7,
                    80.75
                ],
                [
                    171.7,
                    80.75
                ],
                [
                    172.7,
                    80.75
                ],
                [
                    172.7,
                    78.87
                ],
                [
                    172.7,
                    77.5
                ]
            ],
            "plan_dest": "42",
            "today": {
                "alert": 142,
                "alert_clear": 130,
                "connected": 22,
                "disconnect": 5,
                "disconnected": 12,
                "reconnect": 5,
                "roam": 64,
                "unifi_gap": 2,
                "unreliable": 22,
                "cls_ok": 22,
                "cls_power": 12
            }
        },
        {
            "id": "1009",
            "ip": null,
            "key": "78:be:81:78:9b:b3",
            "wifi": null,
            "kuka": {
                "ts": 1797910655.411,
                "robot": "1009",
                "x": 169.41,
                "y": 13.608,
                "theta": -178.47,
                "status": "ABNORMAL",
                "connection": "CONNECTED",
                "info": "[Job 1189][Manual Mode (设备处于手动状态)]",
                "node": "194",
                "speed": 0.0,
                "mileage": 73323.0,
                "battery": null,
                "commandable": "NOT_COMMANDABLE",
                "alerts": [],
                "conn_since": 1797908359.126
            },
            "ntp_last": null,
            "kdb": {
                "battery": 79.0,
                "mission": "",
                "warning": "noError-manualMode",
                "map": "CNC001"
            },
            "plan": null,
            "plan_dest": null,
            "today": {
                "alert": 44,
                "alert_clear": 40,
                "connected": 51,
                "disconnected": 23,
                "unreliable": 51,
                "cls_unknown": 51,
                "cls_power": 23
            }
        },
        {
            "id": "1010",
            "ip": "192.168.9.49",
            "key": "c0:09:25:81:00:f7",
            "wifi": {
                "mac": "c0:09:25:81:00:f7",
                "ip": "192.168.9.49",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_6",
                "ap_mac": "1c:6a:1b:76:e6:78",
                "ch": 6,
                "signal": -34,
                "tx": 144,
                "rx": 52,
                "retry_pct": 27.2,
                "satisfaction": 98,
                "uptime": 643,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797908228.309181,
                "last_roam": 1797908228.309181,
                "offline_since": null
            },
            "kuka": {
                "ts": 1797908846.337,
                "robot": "1010",
                "x": 169.395,
                "y": 10.58,
                "theta": 179.32,
                "status": "OFFLINE",
                "connection": "DISCONNECTED",
                "info": "[Job 12951][Manual Mode (设备处于手动状态)]",
                "node": "191",
                "speed": 0.0,
                "mileage": 105730.0,
                "battery": null,
                "commandable": "NOT_COMMANDABLE",
                "alerts": [],
                "conn_since": 1797908846.337
            },
            "ntp_last": 618,
            "kdb": {
                "battery": 92.0,
                "mission": "",
                "warning": "noError-manualMode",
                "map": "CNC001"
            },
            "plan": null,
            "plan_dest": null,
            "today": {
                "alert": 20,
                "alert_clear": 18,
                "connected": 43,
                "disconnect": 12,
                "disconnected": 23,
                "reconnect": 12,
                "roam": 42,
                "unifi_gap": 2,
                "unreliable": 44,
                "cls_ok": 40,
                "cls_late": 4,
                "cls_power": 23
            }
        },
        {
            "id": "1011",
            "ip": "192.168.9.50",
            "key": "b0:8c:b3:b1:46:1e",
            "wifi": {
                "mac": "b0:8c:b3:b1:46:1e",
                "ip": "192.168.9.50",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_1F_23",
                "ap_mac": "1c:6a:1b:76:e3:72",
                "ch": 1,
                "signal": -38,
                "tx": 144,
                "rx": 130,
                "retry_pct": 18.0,
                "satisfaction": 100,
                "uptime": 3055,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797908540.0107136,
                "last_roam": 1797908540.0107136,
                "offline_since": null
            },
            "kuka": {
                "ts": 1797910660.445,
                "robot": "1011",
                "x": 173.877,
                "y": 77.462,
                "theta": 90.97,
                "status": "CHARGING",
                "connection": "CONNECTED",
                "info": "[Job 4026][Charging (充电中)]",
                "node": "1",
                "speed": 0.0,
                "mileage": 102664.0,
                "battery": null,
                "commandable": "COMMANDABLE",
                "alerts": [],
                "conn_since": 1797909864.277
            },
            "ntp_last": 68114,
            "kdb": {
                "battery": 88.0,
                "mission": "63491047-1564-495e-8a88-ef3665cd50f9",
                "warning": "noError-charging",
                "map": "CNC001"
            },
            "plan": null,
            "plan_dest": null,
            "today": {
                "alert": 37,
                "alert_clear": 29,
                "connected": 36,
                "disconnect": 9,
                "disconnected": 13,
                "reconnect": 11,
                "roam": 65,
                "robot_off": 2,
                "unreliable": 36,
                "cls_ok": 28,
                "cls_power": 13,
                "cls_late": 8
            }
        },
        {
            "id": "1012",
            "ip": "192.168.9.51",
            "key": "c0:09:25:81:00:eb",
            "wifi": {
                "mac": "c0:09:25:81:00:eb",
                "ip": "192.168.9.51",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_6",
                "ap_mac": "1c:6a:1b:76:e6:78",
                "ch": 6,
                "signal": -38,
                "tx": 144,
                "rx": 104,
                "retry_pct": 37.2,
                "satisfaction": 100,
                "uptime": 12948,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797908530.010556,
                "last_roam": 1797908530.010556,
                "offline_since": null
            },
            "kuka": {
                "ts": 1797910587.594,
                "robot": "1012",
                "x": 170.7,
                "y": 77.498,
                "theta": 89.45,
                "status": "IDLE",
                "connection": "CONNECTED",
                "info": "[Job 14826][Idle (小车空闲)]",
                "node": "40",
                "speed": 0.0,
                "mileage": 111257.0,
                "battery": null,
                "commandable": "COMMANDABLE",
                "alerts": [],
                "conn_since": 1797909977.891
            },
            "ntp_last": 289003,
            "kdb": {
                "battery": 88.0,
                "mission": "",
                "warning": "noError-idle",
                "map": "CNC001"
            },
            "plan": null,
            "plan_dest": null,
            "today": {
                "alert": 11,
                "alert_clear": 9,
                "connected": 24,
                "disconnect": 4,
                "disconnected": 10,
                "reconnect": 4,
                "roam": 47,
                "unreliable": 24,
                "cls_weak": 1,
                "cls_ok": 22,
                "cls_power": 10,
                "cls_late": 1
            }
        }
    ],
    "pdas": [
        {
            "name": "PDA 03",
            "mac": "38:05:25:65:0a:5d",
            "wifi": {
                "mac": "38:05:25:65:0a:5d",
                "ip": "192.168.10.203",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_8",
                "ap_mac": "1c:6a:1b:76:ea:59",
                "ch": 1,
                "signal": -59,
                "tx": 72,
                "rx": 6,
                "retry_pct": 30.4,
                "satisfaction": 100,
                "uptime": 110831,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797798045.364762,
                "last_roam": null,
                "offline_since": null
            },
            "today": {}
        },
        {
            "name": "PDA 04",
            "mac": "38:05:25:65:08:c6",
            "wifi": {
                "mac": "38:05:25:65:08:c6",
                "ip": "192.168.10.204",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_8",
                "ap_mac": "1c:6a:1b:76:ea:59",
                "ch": 1,
                "signal": -66,
                "tx": 39,
                "rx": 6,
                "retry_pct": 64.4,
                "satisfaction": 100,
                "uptime": 131778,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797903875.1102338,
                "last_roam": 1797903875.1102338,
                "offline_since": null
            },
            "today": {
                "roam": 2
            }
        },
        {
            "name": "PDA 05",
            "mac": "38:05:25:65:0a:6b",
            "wifi": {
                "mac": "38:05:25:65:0a:6b",
                "ip": "192.168.10.205",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_7",
                "ap_mac": "1c:6a:1b:76:ea:3a",
                "ch": 11,
                "signal": -37,
                "tx": 72,
                "rx": 24,
                "retry_pct": 41.0,
                "satisfaction": 100,
                "uptime": 16342,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797892509.9296632,
                "last_roam": null,
                "offline_since": null
            },
            "today": {
                "disconnect": 2,
                "reconnect": 2
            }
        },
        {
            "name": "PDA 06",
            "mac": "38:05:25:65:08:c4",
            "wifi": {
                "mac": "38:05:25:65:08:c4",
                "ip": "192.168.10.206",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_1F_24",
                "ap_mac": "1c:6a:1b:76:df:ed",
                "ch": 11,
                "signal": -45,
                "tx": 72,
                "rx": 24,
                "retry_pct": 33.8,
                "satisfaction": 99,
                "uptime": 6431,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797903740.1082618,
                "last_roam": 1797903740.1082618,
                "offline_since": null
            },
            "today": {
                "reconnect": 1,
                "roam": 2
            }
        },
        {
            "name": "PDA 07",
            "mac": "38:05:25:65:08:cf",
            "wifi": {
                "mac": "38:05:25:65:08:cf",
                "ip": "192.168.10.207",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "f4:92:bf:c3:ae:9b",
                "ap_mac": "f4:92:bf:c3:ae:9b",
                "ch": 6,
                "signal": -48,
                "tx": 72,
                "rx": 24,
                "retry_pct": 52.9,
                "satisfaction": 100,
                "uptime": 646,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797908378.4178567,
                "last_roam": 1797908378.4178567,
                "offline_since": null
            },
            "today": {
                "disconnect": 1,
                "reconnect": 1,
                "roam": 1
            }
        },
        {
            "name": "PDA 08",
            "mac": "38:05:25:65:0a:54",
            "wifi": {
                "mac": "38:05:25:65:0a:54",
                "ip": "192.168.10.208",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_T1_2",
                "ap_mac": "f4:92:bf:c3:ae:d4",
                "ch": 6,
                "signal": -55,
                "tx": 65,
                "rx": 6,
                "retry_pct": 37.7,
                "satisfaction": 99,
                "uptime": 73958,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797904295.1167593,
                "last_roam": 1797904295.1167593,
                "offline_since": null
            },
            "today": {
                "roam": 1
            }
        },
        {
            "name": "PDA 09",
            "mac": "38:05:25:65:09:24",
            "wifi": {
                "mac": "38:05:25:65:09:24",
                "ip": "192.168.10.209",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_T1_2",
                "ap_mac": "f4:92:bf:c3:ae:d4",
                "ch": 6,
                "signal": -41,
                "tx": 72,
                "rx": 6,
                "retry_pct": 33.0,
                "satisfaction": 99,
                "uptime": 395218,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797728468.9787846,
                "last_roam": 1797728468.9787846,
                "offline_since": null
            },
            "today": {}
        },
        {
            "name": "PDA 10",
            "mac": "38:05:25:65:0a:71",
            "wifi": {
                "mac": "38:05:25:65:0a:71",
                "ip": "192.168.10.210",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_10",
                "ap_mac": "1c:6a:1b:76:ea:a0",
                "ch": 11,
                "signal": -65,
                "tx": 52,
                "rx": 6,
                "retry_pct": 66.7,
                "satisfaction": 100,
                "uptime": 224385,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797904105.1138928,
                "last_roam": 1797904105.1138928,
                "offline_since": null
            },
            "today": {
                "roam": 3
            }
        },
        {
            "name": "PDA 11",
            "mac": "38:05:25:65:0a:6a",
            "wifi": {
                "mac": "38:05:25:65:0a:6a",
                "ip": "192.168.10.211",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_12",
                "ap_mac": "1c:6a:1b:76:f0:77",
                "ch": 1,
                "signal": -47,
                "tx": 72,
                "rx": 6,
                "retry_pct": 12.2,
                "satisfaction": 100,
                "uptime": 92532,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797863323.8394709,
                "last_roam": 1797863323.8394709,
                "offline_since": null
            },
            "today": {}
        },
        {
            "name": "PDA 12",
            "mac": "38:05:25:65:0a:5f",
            "wifi": {
                "mac": "38:05:25:65:0a:5f",
                "ip": "192.168.10.212",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_13",
                "ap_mac": "1c:6a:1b:76:f0:7f",
                "ch": 6,
                "signal": -60,
                "tx": 13,
                "rx": 6,
                "retry_pct": 80.7,
                "satisfaction": 96,
                "uptime": 4453,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797904430.1189673,
                "last_roam": null,
                "offline_since": null
            },
            "today": {
                "reconnect": 1
            }
        },
        {
            "name": "PDA 13",
            "mac": "38:05:25:65:09:6b",
            "wifi": {
                "mac": "38:05:25:65:09:6b",
                "ip": "192.168.10.213",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_1F_23",
                "ap_mac": "1c:6a:1b:76:e3:72",
                "ch": 1,
                "signal": -35,
                "tx": 72,
                "rx": 1,
                "retry_pct": 22.5,
                "satisfaction": 100,
                "uptime": 178295,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797817885.6710653,
                "last_roam": 1797817885.6710653,
                "offline_since": null
            },
            "today": {}
        },
        {
            "name": "PDA 14",
            "mac": "38:05:25:65:0a:44",
            "wifi": {
                "mac": "38:05:25:65:0a:44",
                "ip": "192.168.10.214",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_9",
                "ap_mac": "1c:6a:1b:76:ea:98",
                "ch": 6,
                "signal": -45,
                "tx": 39,
                "rx": 6,
                "retry_pct": 52.2,
                "satisfaction": 100,
                "uptime": 12613,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797896259.9882925,
                "last_roam": null,
                "offline_since": null
            },
            "today": {
                "disconnect": 1,
                "reconnect": 1
            }
        },
        {
            "name": "PDA 15",
            "mac": "38:05:25:65:0a:58",
            "wifi": {
                "mac": "38:05:25:65:0a:58",
                "ip": "192.168.10.215",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "f4:92:bf:c3:ae:9b",
                "ap_mac": "f4:92:bf:c3:ae:9b",
                "ch": 6,
                "signal": -47,
                "tx": 72,
                "rx": 6,
                "retry_pct": 47.0,
                "satisfaction": 100,
                "uptime": 119042,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797878919.7167811,
                "last_roam": 1797878919.7167811,
                "offline_since": null
            },
            "today": {
                "roam": 3
            }
        },
        {
            "name": "PDA 16",
            "mac": "38:05:25:65:0a:6f",
            "wifi": {
                "mac": "38:05:25:65:0a:6f",
                "ip": "192.168.10.216",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_T1_2",
                "ap_mac": "f4:92:bf:c3:ae:d4",
                "ch": 6,
                "signal": -45,
                "tx": 72,
                "rx": 24,
                "retry_pct": 36.2,
                "satisfaction": 99,
                "uptime": 11313,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797897590.008196,
                "last_roam": null,
                "offline_since": null
            },
            "today": {
                "disconnect": 1,
                "reconnect": 1
            }
        },
        {
            "name": "PDA 17",
            "mac": "38:05:25:65:08:d2",
            "wifi": {
                "mac": "38:05:25:65:08:d2",
                "ip": "192.168.10.217",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "f4:92:bf:c3:ae:9b",
                "ap_mac": "f4:92:bf:c3:ae:9b",
                "ch": 6,
                "signal": -49,
                "tx": 72,
                "rx": 65,
                "retry_pct": 50.6,
                "satisfaction": 100,
                "uptime": 282459,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797843467.0389154,
                "last_roam": 1797843467.0389154,
                "offline_since": null
            },
            "today": {}
        },
        {
            "name": "PDA 19",
            "mac": "38:05:25:65:0a:57",
            "wifi": {
                "mac": "38:05:25:65:0a:57",
                "ip": "192.168.10.219",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_1F_24",
                "ap_mac": "1c:6a:1b:76:df:ed",
                "ch": 11,
                "signal": -59,
                "tx": 65,
                "rx": 6,
                "retry_pct": 70.9,
                "satisfaction": 100,
                "uptime": 157453,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797901310.0708447,
                "last_roam": 1797901310.0708447,
                "offline_since": null
            },
            "today": {
                "roam": 2
            }
        },
        {
            "name": "PDA 20",
            "mac": "38:05:25:65:09:1b",
            "wifi": {
                "mac": "38:05:25:65:09:1b",
                "ip": "192.168.10.220",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_8",
                "ap_mac": "1c:6a:1b:76:ea:59",
                "ch": 1,
                "signal": -51,
                "tx": 72,
                "rx": 6,
                "retry_pct": 26.2,
                "satisfaction": 99,
                "uptime": 157354,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797884944.812016,
                "last_roam": 1797884944.812016,
                "offline_since": null
            },
            "today": {
                "roam": 1
            }
        },
        {
            "name": "PDA 21",
            "mac": "38:05:25:65:0a:14",
            "wifi": {
                "mac": "38:05:25:65:0a:14",
                "ip": "192.168.10.221",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_T1_2",
                "ap_mac": "f4:92:bf:c3:ae:d4",
                "ch": 6,
                "signal": -72,
                "tx": 26,
                "rx": 6,
                "retry_pct": 85.3,
                "satisfaction": 100,
                "uptime": 16795,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797907111.7236025,
                "last_roam": 1797907111.7236025,
                "offline_since": null
            },
            "today": {
                "reconnect": 1,
                "roam": 1
            }
        },
        {
            "name": "PDA 32",
            "mac": "38:05:25:65:0a:5a",
            "wifi": {
                "mac": "38:05:25:65:0a:5a",
                "ip": "192.168.10.232",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_10",
                "ap_mac": "1c:6a:1b:76:ea:a0",
                "ch": 11,
                "signal": -45,
                "tx": 72,
                "rx": 6,
                "retry_pct": 40.9,
                "satisfaction": 100,
                "uptime": 157543,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797839616.9795816,
                "last_roam": 1797839616.9795816,
                "offline_since": null
            },
            "today": {}
        },
        {
            "name": "PDA 40",
            "mac": "38:05:25:65:08:f6",
            "wifi": {
                "mac": "38:05:25:65:08:f6",
                "ip": "192.168.10.240",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_T1_2",
                "ap_mac": "f4:92:bf:c3:ae:d4",
                "ch": 6,
                "signal": -68,
                "tx": 20,
                "rx": 6,
                "retry_pct": 70.0,
                "satisfaction": 100,
                "uptime": 308869,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797816265.6465101,
                "last_roam": 1797816265.6465101,
                "offline_since": null
            },
            "today": {}
        },
        {
            "name": "PDA 41",
            "mac": "38:05:25:65:0a:60",
            "wifi": {
                "mac": "38:05:25:65:0a:60",
                "ip": "192.168.10.241",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_10",
                "ap_mac": "1c:6a:1b:76:ea:a0",
                "ch": 11,
                "signal": -65,
                "tx": 52,
                "rx": 6,
                "retry_pct": 76.4,
                "satisfaction": 100,
                "uptime": 92577,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797903840.1097465,
                "last_roam": 1797903840.1097465,
                "offline_since": null
            },
            "today": {
                "roam": 2
            }
        },
        {
            "name": "PDA 42",
            "mac": "38:05:25:65:0a:5e",
            "wifi": {
                "mac": "38:05:25:65:0a:5e",
                "ip": "192.168.10.242",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_13",
                "ap_mac": "1c:6a:1b:76:f0:7f",
                "ch": 6,
                "signal": -38,
                "tx": 72,
                "rx": 6,
                "retry_pct": 38.6,
                "satisfaction": 100,
                "uptime": 65519,
                "online": true,
                "last_seen": 1797908891.247597,
                "ap_since": 1797843667.0426145,
                "last_roam": 1797843667.0426145,
                "offline_since": null
            },
            "today": {}
        },
        {
            "name": "PDA 01",
            "mac": "38:05:25:65:0a:42",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 02",
            "mac": "38:05:25:65:09:48",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 18",
            "mac": "38:05:25:65:09:5c",
            "wifi": {
                "mac": "38:05:25:65:09:5c",
                "ip": "192.168.10.218",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC_T1_2",
                "ap_mac": "f4:92:bf:c3:ae:d4",
                "ch": 6,
                "signal": -45,
                "tx": 72,
                "rx": 6,
                "retry_pct": 85.7,
                "satisfaction": 100,
                "uptime": 1784,
                "online": false,
                "last_seen": 1797837245.9838011,
                "ap_since": 1797835465.9563878,
                "last_roam": null,
                "offline_since": 1797837250.9838758
            },
            "today": {}
        },
        {
            "name": "PDA 22",
            "mac": "38:05:25:65:0a:68",
            "wifi": {
                "mac": "38:05:25:65:0a:68",
                "ip": "192.168.10.222",
                "ssid": "AMR ALK",
                "hostname": "",
                "ap": "CNC 1F_8",
                "ap_mac": "1c:6a:1b:76:ea:59",
                "ch": 1,
                "signal": -56,
                "tx": 72,
                "rx": 24,
                "retry_pct": 51.1,
                "satisfaction": 100,
                "uptime": 83847,
                "online": false,
                "last_seen": 1797900480.0529974,
                "ap_since": 1797859883.78302,
                "last_roam": 1797859883.78302,
                "offline_since": 1797900485.0530643
            },
            "today": {
                "disconnect": 1
            }
        },
        {
            "name": "PDA 23",
            "mac": "38:05:25:65:09:04",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 24",
            "mac": "38:05:25:65:0a:56",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 25",
            "mac": "38:05:25:65:0a:5b",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 26",
            "mac": "38:05:25:65:09:46",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 27",
            "mac": "38:05:25:65:08:e4",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 28",
            "mac": "38:05:25:65:08:e3",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 29",
            "mac": "38:05:25:65:09:4d",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 30",
            "mac": "38:05:25:65:0a:64",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 31",
            "mac": "38:05:25:65:09:82",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 33",
            "mac": "38:05:25:65:09:45",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 34",
            "mac": "38:05:25:65:09:88",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 35",
            "mac": "38:05:25:65:0a:67",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 36",
            "mac": "38:05:25:65:09:4e",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 37",
            "mac": "38:05:25:65:0a:6e",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 38",
            "mac": "38:05:25:65:0a:2f",
            "wifi": null,
            "today": {}
        },
        {
            "name": "PDA 39",
            "mac": "38:05:25:65:08:f5",
            "wifi": null,
            "today": {}
        }
    ],
    "others": [],
    "ap_drops": [
        {
            "ap": "CNC_1F_23",
            "weak": 2,
            "power": 18,
            "total": 20
        },
        {
            "ap": "CNC 1F_6",
            "weak": 0,
            "power": 12,
            "total": 12
        },
        {
            "ap": "CNC_1F_22",
            "weak": 0,
            "power": 12,
            "total": 12
        },
        {
            "ap": "CNC_1F_24",
            "weak": 0,
            "power": 11,
            "total": 11
        },
        {
            "ap": "CNC 1F MOBILE",
            "weak": 0,
            "power": 9,
            "total": 9
        },
        {
            "ap": "CNC 1F_18",
            "weak": 2,
            "power": 7,
            "total": 9
        },
        {
            "ap": "CNC 1F_9",
            "weak": 0,
            "power": 9,
            "total": 9
        },
        {
            "ap": "CNC 1F_7",
            "weak": 0,
            "power": 7,
            "total": 7
        },
        {
            "ap": "CNC_T1_3",
            "weak": 0,
            "power": 5,
            "total": 5
        },
        {
            "ap": "CNC 1F_11",
            "weak": 0,
            "power": 4,
            "total": 4
        },
        {
            "ap": "CNC_T1_2",
            "weak": 0,
            "power": 4,
            "total": 4
        },
        {
            "ap": "CNC 1F_10",
            "weak": 0,
            "power": 3,
            "total": 3
        },
        {
            "ap": "CNC 1F_12",
            "weak": 0,
            "power": 3,
            "total": 3
        },
        {
            "ap": "CNC 1F_13",
            "weak": 0,
            "power": 3,
            "total": 3
        },
        {
            "ap": "CNC 1F_20",
            "weak": 0,
            "power": 3,
            "total": 3
        }
    ]
}
`

        