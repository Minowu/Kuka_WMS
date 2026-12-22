import { useEffect, useState } from "react";
import { Switch } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Card, InputNumber, message } from "@/components/ui";
import { patchAlarmSettingsApi } from "@/api/alarm";
import {
  requestAlarmNotificationPermission,
  unlockAlarmAudio,
} from "@/hooks/useAlarmController";
import { ALARM_STATE_QUERY_KEY, useAlarmState } from "@/hooks/useAlarmState";
import { useAuthStore } from "@/store/useAuthStore";
import type { AlarmSettingsUpdate, AlarmState } from "@/types/alarm";

function clampConfirmPolls(value: number): number {
  return Math.min(20, Math.max(1, Math.round(value)));
}

export default function AlarmSettingsPanel() {
  const isAdmin = !!useAuthStore((s) => s.user?.access?.is_admin);
  const queryClient = useQueryClient();
  const { data } = useAlarmState();
  const [confirmPolls, setConfirmPolls] = useState(3);

  const mutation = useMutation({
    mutationFn: (payload: AlarmSettingsUpdate) => patchAlarmSettingsApi(payload),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ALARM_STATE_QUERY_KEY });
    },
    onSuccess: (settings) => {
      queryClient.setQueryData<AlarmState>(ALARM_STATE_QUERY_KEY, (old) =>
        old ? { ...old, ...settings } : old,
      );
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
