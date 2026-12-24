import { useEffect, useRef, useState } from "react";
import {
  isAudioUnlocked,
  startWarningSound,
  stopWarningSound,
  unlockAudio,
} from "./audioManager.js";
import { connectWarningSocket } from "./warningSocket.js";
import {
  API_URL,
  faultRobotIds,
  hasFault,
} from "./alarmRules.js";

export default function App() {
  const [status, setStatus] = useState("disconnected");
  const [soundReady, setSoundReady] = useState(false);
  const [alarmEnabled, setAlarmEnabled] = useState(false);
  const [confirmPolls, setConfirmPolls] = useState(3);
  const [faultPollCount, setFaultPollCount] = useState(0);
  const [monitorOk, setMonitorOk] = useState(true);
  const [faultIds, setFaultIds] = useState([]);
  const [active, setActive] = useState(false);
  const [lastEvent, setLastEvent] = useState("Chưa nhận sự kiện");
  const lastPollAtRef = useRef(0);
  const countRef = useRef(0);

  useEffect(() => {
    fetch(`${API_URL}/api/alarm/settings`)
      .then((response) => response.json())
      .then((settings) => {
        setAlarmEnabled(Boolean(settings.alarm_enabled));
        setConfirmPolls(Number(settings.confirm_polls) || 3);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const disconnect = connectWarningSocket({
      onStatus: setStatus,
      onMessage: (data) => {
        if (data.type !== "alarm_state") {
          return;
        }

        const polledAt = Number(data.polled_at) || 0;
        const nextEnabled = Boolean(data.alarm_enabled);
        const nextConfirm = Number(data.confirm_polls) || 3;
        const nextMonitorOk = Boolean(data.monitor_ok);
        const robots = data.robots || [];
        const nextFaultIds = faultRobotIds(robots);

        setAlarmEnabled(nextEnabled);
        setConfirmPolls(nextConfirm);
        setMonitorOk(nextMonitorOk);
        setFaultIds(nextFaultIds);

        if (polledAt <= 0) {
          return;
        }
        if (polledAt === lastPollAtRef.current) {
          return;
        }
        lastPollAtRef.current = polledAt;

        if (!nextEnabled || !nextMonitorOk) {
          countRef.current = 0;
          setFaultPollCount(0);
          setActive(false);
          setLastEvent(!nextEnabled ? "Alarm đang tắt" : "Mất monitor");
          stopWarningSound();
          return;
        }

        const nextCount = hasFault(robots) ? countRef.current + 1 : 0;
        countRef.current = nextCount;
        setFaultPollCount(nextCount);

        const nextActive = nextCount >= nextConfirm;
        setActive(nextActive);
        setLastEvent(
          nextActive
            ? `Cảnh báo: robot ${nextFaultIds.join(", ")}`
            : nextFaultIds.length
              ? `Đang đếm lỗi ${nextCount}/${nextConfirm}`
              : "Hệ thống đang yên"
        );

        if (nextActive) {
          startWarningSound();
        } else {
          stopWarningSound();
        }
      },
    });

    return () => {
      disconnect();
      stopWarningSound();
    };
  }, []);

  async function handleEnableSound() {
    await unlockAudio();
    setSoundReady(isAudioUnlocked());
    if (active) {
      startWarningSound();
    }
  }

  async function handleToggleAlarm() {
    const nextEnabled = !alarmEnabled;
    if (nextEnabled) {
      await unlockAudio();
      setSoundReady(isAudioUnlocked());
    }

    try {
      const response = await fetch(`${API_URL}/api/alarm/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alarm_enabled: nextEnabled }),
      });
      const settings = await response.json();
      const enabled = Boolean(settings.alarm_enabled);
      setAlarmEnabled(enabled);
      if (!enabled) {
        countRef.current = 0;
        setFaultPollCount(0);
        setActive(false);
        setLastEvent("Alarm đang tắt");
        stopWarningSound();
      } else {
        setLastEvent("Alarm đã bật, chờ đủ confirm_polls");
      }
    } catch {
      setLastEvent("Không lưu được công tắc alarm");
    }
  }

  return (
    <main className={`page ${active ? "page-alert" : ""}`}>
      <section className="panel">
        <p className="eyebrow">Warning POC</p>
        <h1>{active ? "CẢNH BÁO ĐANG BẬT" : "Hệ thống đang yên"}</h1>
        <p className="lead">
          Backend poll /api/state mỗi 5 giây, đẩy snapshot sang FE qua WebSocket.
        </p>

        <dl className="meta">
          <div>
            <dt>Kết nối</dt>
            <dd>{status}</dd>
          </div>
          <div>
            <dt>Alarm</dt>
            <dd>{alarmEnabled ? "bật" : "tắt"}</dd>
          </div>
          <div>
            <dt>Monitor</dt>
            <dd>{monitorOk ? "ok" : "mất kết nối"}</dd>
          </div>
          <div>
            <dt>confirm_polls</dt>
            <dd>
              {faultPollCount}/{confirmPolls}
            </dd>
          </div>
          <div>
            <dt>Robot lỗi</dt>
            <dd>{faultIds.length ? faultIds.join(", ") : "không"}</dd>
          </div>
          <div>
            <dt>Sự kiện gần nhất</dt>
            <dd>{lastEvent}</dd>
          </div>
        </dl>

        <button className="alarm-btn" onClick={handleToggleAlarm}>
          {alarmEnabled ? "Tắt alarm" : "Bật alarm"}
        </button>
        <button className="sound-btn" onClick={handleEnableSound}>
          {soundReady ? "Âm thanh đã bật" : "Bật âm thanh cảnh báo"}
        </button>
      </section>
    </main>
  );
}
