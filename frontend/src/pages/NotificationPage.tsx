import AlarmEventTable from "@/components/alarm/AlarmEventTable";
import AlarmSettingsPanel from "@/components/alarm/AlarmSettingsPanel";
import { Card } from "@/components/ui";
import { useAuthStore } from "@/store/useAuthStore";

export default function NotificationPage() {
  const isAdmin = !!useAuthStore((s) => s.user?.access?.is_admin);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-800">Thông báo</h1>
        <p className="text-slate-500 mt-1">Lịch sử lỗi robot trong 7 ngày gần nhất</p>
      </div>

      <AlarmSettingsPanel />

      {isAdmin ? (
        <AlarmEventTable />
      ) : (
        <Card className="p-6 text-center text-slate-500">
          Chỉ admin được xem lịch sử lỗi robot
        </Card>
      )}
    </div>
  );
}
