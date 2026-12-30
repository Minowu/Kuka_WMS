import { useMutation, useQueryClient } from '@tanstack/react-query';
import { message } from '@/components/ui';
import { cancelProductionRequestApi } from '@/api/requestManagement';

export function useCancelTransportRequest(onSuccess?: () => void) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (requestId: number) => cancelProductionRequestApi(requestId),
    onSuccess: (res) => {
      message.success(res.message || 'Đã gửi yêu cầu hủy');
      queryClient.invalidateQueries({ queryKey: ['production-requests'] });
      queryClient.invalidateQueries({ queryKey: ['production-racks'] });
      onSuccess?.();
    },
    onError: (err: any) => {
      const detail =
        err?.response?.data?.detail ||
        err?.message ||
        'Không thể hủy yêu cầu vận chuyển.';
      message.error(detail);
    },
  });
}
