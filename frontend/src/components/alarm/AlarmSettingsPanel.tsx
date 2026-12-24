import { useEffect, useState } from "react";
import { Switch } from "antd";
import { useMutation } from "@tanstack/react-query";
import { Button, Card, InputNumber, message } from "@/components/ui";
import { patchAlarmSettingsApi } from "@/api/alarm";
import {
  requestAlarmNotificationPermission,
  unlockAlarmAudio,
} from "@/hooks/useAlarmController";
import { useAlarmState } from "@/hooks/useAlarmState";
import { useAlarmStore } from "@/store/useAlarmStore";
import { useAuthStore } from "@/store/useAuthStore";
import type { AlarmSettingsUpdate } from "@/types/alarm";

function clampConfirmPolls(value: number): number {
  return Math.min(20, Math.max(1, Math.round(value)));
}

export default function AlarmSettingsPanel() {
  const isAdmin = !!useAuthStore((s) => s.user?.access?.is_admin);
  const { data } = useAlarmState();
  const applySettings = useAlarmStore((s) => s.applySettings);
  const [confirmPolls, setConfirmPolls] = useState(3);

  const mutation = useMutation({
    mutationFn: (payload: AlarmSettingsUpdate) => patchAlarmSettingsApi(payload),
    onSuccess: (settings) => {
      applySettings({
        alarm_enabled: settings.alarm_enabled,
        confirm_polls: settings.confirm_polls,
        monitor_ok: data?.monitor_ok ?? true,
      });
    },
  });

  useEffect(() => {
    if (data) setConfirmPolls(data.confirm_polls);
  }, [data?.confirm_polls]);

  if (!isAdmin) return null;

  const handleToggle = async (checked: boolean) => {
    if (checked) {
      await unlockAlarmAudio();
      await requestAlarmNotificationPermission();
    }
    mutation.mutate(
      { alarm_enabled: checked },
      {
        onError: () => message.error("Không lưu được trạng thái alarm"),
      },
    );
  };

  const handleSavePolls = () => {
    const next = clampConfirmPolls(confirmPolls);
    setConfirmPolls(next);
    if (!data || next === data.confirm_polls) return;
    mutation.mutate(
      { confirm_polls: next },
      {
        onSuccess: () => message.success("Đã lưu số lần poll"),
        onError: () => message.error("Không lưu được số lần poll"),
      },
    );
  };

  const pollsDirty = !!data && clampConfirmPolls(confirmPolls) !== data.confirm_polls;

  return (
    <Card>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-800">Alarm robot</h2>
          <p className="mt-1 text-sm text-slate-500">
            Bật cảnh báo khi robot lỗi. Số poll là số lần kiểm tra liên tiếp trước khi kêu.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            Bật alarm
            <Switch
              checked={!!data?.alarm_enabled}
              loading={mutation.isPending}
              disabled={!data}
              onChange={handleToggle}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Số lần poll
            <InputNumber
              min={1}
              max={20}
              precision={0}
              value={confirmPolls}
              disabled={!data || mutation.isPending}
              className="!w-28"
              onChange={(value) => {
                if (typeof value === "number") setConfirmPolls(value);
              }}
            />
          </label>
          <Button
            variant="primary"
            disabled={!pollsDirty || mutation.isPending}
            loading={mutation.isPending}
            onClick={handleSavePolls}
          >
            Save
          </Button>
        </div>
      </div>
    </Card>
  );
}
