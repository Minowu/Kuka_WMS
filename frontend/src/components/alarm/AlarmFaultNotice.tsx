import { CloseOutlined } from "@ant-design/icons";
import { Alert } from "@/components/ui";
import { useAlarmFaultNotice } from "@/hooks/useAlarmFaultNotice";

export default function AlarmFaultNotice() {
  const { robots, isVisible, dismiss } = useAlarmFaultNotice();
  if (!isVisible) return null;

  return (
    <Alert variant="error" className="pointer-events-auto shadow-stripe-1">
      <div className="flex items-start justify-between gap-4" data-testid="alarm-fault-notice">
        <ul className="max-h-40 flex-1 space-y-1 overflow-y-auto">
          {robots.map((robot) => (
            <li key={robot.id}>
              Robot {robot.id} lỗi{robot.message ? `: ${robot.message}` : ""}
            </li>
          ))}
        </ul>
        <button type="button" aria-label="Đóng thông báo" className="cursor-pointer" onClick={dismiss}>
          <CloseOutlined />
        </button>
      </div>
    </Alert>
  );
}
