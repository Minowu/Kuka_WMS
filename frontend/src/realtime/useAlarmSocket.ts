import { useEffect, useRef } from "react";
import { refreshAccessTokenApi } from "@/api/authRefresh";
import { useAlarmStore } from "@/store/useAlarmStore";
import { useAuthStore } from "@/store/useAuthStore";
import type { AlarmState } from "@/types/alarm";

function getAlarmSocketUrl(): string {
  const envUrl = import.meta.env.VITE_API_URL;
  if (envUrl && typeof envUrl === "string" && envUrl.trim().length > 0) {
    const wsProto = envUrl.startsWith("https:") ? "wss:" : "ws:";
    const host = envUrl.replace(/^https?:\/\//, "").replace(/\/$/, "");
    return `${wsProto}//${host}/api/v1/alarm/ws`;
  }
  const isHttps = window.location.protocol === "https:";
  return `${isHttps ? "wss:" : "ws:"}//${window.location.host}/api/v1/alarm/ws`;
}

function isAlarmStateMessage(msg: unknown): msg is AlarmState & { type: string } {
  if (!msg || typeof msg !== "object") return false;
  const payload = msg as Record<string, unknown>;
  return payload.type === "alarm_state" && Array.isArray(payload.robots);
}

export function useAlarmSocket(): void {
  const accessToken = useAuthStore((s) => s.access_token);
  const isAdmin = !!useAuthStore((s) => s.user?.access?.is_admin);
  const setToken = useAuthStore((s) => s.setToken);
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const applySnapshot = useAlarmStore((s) => s.applySnapshot);
  const setSocketError = useAlarmStore((s) => s.setSocketError);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);
  const pingIntervalRef = useRef<number | null>(null);
  const backoffAttemptRef = useRef(0);

  useEffect(() => {
    if (!accessToken || !isAdmin) {
      setSocketError(false);
      return;
    }

    let isUnmounted = false;

    const scheduleReconnect = () => {
      if (reconnectTimeoutRef.current) {
        window.clearTimeout(reconnectTimeoutRef.current);
      }
      const attempt = backoffAttemptRef.current;
      const baseDelay = Math.min(1000 * Math.pow(2, attempt), 15000);
      const delay = baseDelay + Math.floor(Math.random() * 1000);
      backoffAttemptRef.current += 1;
      reconnectTimeoutRef.current = window.setTimeout(() => {
        if (!isUnmounted) connect();
      }, delay);
    };

    const connect = () => {
      if (isUnmounted) return;

      let ws: WebSocket;
      try {
        ws = new WebSocket(getAlarmSocketUrl());
      } catch {
        setSocketError(true);
        scheduleReconnect();
        return;
      }

      wsRef.current = ws;

      ws.onopen = () => {
        const currentToken = useAuthStore.getState().access_token;
        if (currentToken && ws.readyState === WebSocket.OPEN) {
          const cleanToken = currentToken.replace(/^Bearer\s+/i, "").trim();
          ws.send(JSON.stringify({ type: "auth", token: cleanToken }));
        }

        if (pingIntervalRef.current) {
          window.clearInterval(pingIntervalRef.current);
        }
        pingIntervalRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "auth_ok") {
            backoffAttemptRef.current = 0;
            return;
          }
          if (msg.type === "pong") return;
          if (isAlarmStateMessage(msg)) {
            applySnapshot({
              alarm_enabled: !!msg.alarm_enabled,
              confirm_polls: Number(msg.confirm_polls) || 3,
              monitor_ok: !!msg.monitor_ok,
              kuka_source_ok: !!msg.kuka_source_ok,
              kuka_source_age:
                typeof msg.kuka_source_age === "number" ? msg.kuka_source_age : null,
              robots: msg.robots,
              fault_robot_ids: msg.fault_robot_ids ?? [],
              polled_at: Number(msg.polled_at) || Date.now() / 1000,
            });
          }
        } catch {
          return;
        }
      };

      ws.onclose = async (event) => {
        if (pingIntervalRef.current) {
          window.clearInterval(pingIntervalRef.current);
          pingIntervalRef.current = null;
        }
        if (isUnmounted) return;

        setSocketError(true);

        if (event.code === 4403) {
          return;
        }

        if (event.code === 4401) {
          const currentRefresh = useAuthStore.getState().refresh_token;
          if (!currentRefresh) {
            clearAuth();
            return;
          }
          try {
            const res = await refreshAccessTokenApi(currentRefresh);
            setToken(res.access_token, res.refresh_token);
            connect();
          } catch {
            clearAuth();
          }
          return;
        }

        scheduleReconnect();
      };
    };

    connect();

    return () => {
      isUnmounted = true;
      if (reconnectTimeoutRef.current) {
        window.clearTimeout(reconnectTimeoutRef.current);
      }
      if (pingIntervalRef.current) {
        window.clearInterval(pingIntervalRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [
    accessToken,
    isAdmin,
    applySnapshot,
    setSocketError,
    setToken,
    clearAuth,
  ]);
}
