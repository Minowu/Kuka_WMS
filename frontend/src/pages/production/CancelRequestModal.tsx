import { Modal } from '@/components/ui';
import { Alert } from 'antd';
import { ExclamationCircleOutlined, SwapRightOutlined } from '@ant-design/icons';
import type { TransportRequestManagementItem } from '@/api/requestManagement';

interface CancelRequestModalProps {
  request: TransportRequestManagementItem | null;
  errorMsg: string | null;
  loading: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export default function CancelRequestModal({
  request,
  errorMsg,
  loading,
  onClose,
  onConfirm,
}: CancelRequestModalProps) {
  const waitingFleet = Boolean(request?.status === 'in_progress' && request.mission_code);
  const carried = Boolean(request?.picked_up_at);

  return (
    <Modal
      title={
        <div className="flex items-center gap-2 text-red-600">
          <ExclamationCircleOutlined />
          <span>
            Xác nhận hủy yêu cầu:{' '}
            <strong className="font-mono">{request?.request_code}</strong>
          </span>
        </div>
      }
      open={Boolean(request)}
      onCancel={onClose}
      onOk={onConfirm}
      confirmLoading={loading}
      okText="Xác nhận Hủy lệnh"
      okButtonProps={{ danger: true }}
      cancelText="Đóng"
      destroyOnClose
    >
      {request && (
        <div className="space-y-4 pt-2">
          {waitingFleet ? (
            <Alert
              type="warning"
              showIcon
              message="Hủy lệnh AMR đang chạy bằng chế độ FORCE"
              description={
                carried
                  ? 'WMS sẽ hỏi Fleet vị trí rack. Nếu rack đã ở điểm đích và không còn được mang, yêu cầu được chốt hoàn thành. Nếu chưa, hệ thống gửi FORCE hủy. Sau CANCELED, WMS tắt rack khỏi bản đồ nếu AMR đã nâng.'
                  : 'WMS sẽ hỏi Fleet vị trí rack. Nếu rack đã ở điểm đích và không còn được mang, yêu cầu được chốt hoàn thành. Nếu rack còn ở điểm đầu, hệ thống gửi FORCE hủy và chờ CANCELED.'
              }
            />
          ) : (
            <Alert
              type="warning"
              showIcon
              message="Đồng bộ tức thì tới màn hình PDA của Operator"
              description="Khi hủy lệnh đang chờ, hệ thống sẽ xóa yêu cầu khỏi hàng đợi, mở khóa xe phôi nếu có và làm mới màn hình PDA."
            />
          )}

          {errorMsg && (
            <Alert
              type="error"
              showIcon
              message="Không thể hủy yêu cầu"
              description={errorMsg}
            />
          )}

          <div className="rounded-lg bg-slate-50 p-3.5 text-xs space-y-2 border border-slate-200">
            <div>
              <span className="text-slate-500">Mã yêu cầu:</span>{' '}
              <strong className="font-mono text-slate-900">{request.request_code}</strong>
            </div>
            <div>
              <span className="text-slate-500">Trạm nguồn ➔ Trạm đích:</span>{' '}
              <strong className="text-slate-800">
                {request.source_machine_code ? `[${request.source_machine_code}] ` : ''}
                {request.source_location_name || request.source_location_code || 'Đang chờ tìm xe'}{' '}
                <SwapRightOutlined className="mx-1 text-brand-primary" />{' '}
                {request.destination_machine_code ? `[${request.destination_machine_code}] ` : ''}
                {request.destination_location_name ||
                  request.destination_location_code ||
                  'Đang chờ ô trống'}
              </strong>
            </div>
            {request.container_code && (
              <div>
                <span className="text-slate-500">Rack đang gán:</span>{' '}
                <strong className="font-mono text-emerald-700">{request.container_code}</strong>
              </div>
            )}
            {request.mission_code && (
              <div>
                <span className="text-slate-500">Nhiệm vụ AMR:</span>{' '}
                <strong className="font-mono text-blue-700">
                  {request.mission_code} ({request.fleet_task_status})
                </strong>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
