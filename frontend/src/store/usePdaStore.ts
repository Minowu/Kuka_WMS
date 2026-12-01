import { create } from 'zustand';
import type {
  CncMachineStation,
  PartModel,
  PdaToastNotification,
  RawMaterialPosition,
  WashingSlot,
} from '@/types/pda';
import {
  callMaterialToCncApi,
  getPdaCncStationsApi,
  getPdaModelsApi,
  getPdaRawMaterialsApi,
  getPdaWashingSlotsApi,
  registerRawMaterialApi,
  completeMachiningStageApi,
  returnEmptyCartFromWashingApi,
} from '@/api/pda';
import { sortByName } from '@/utils/sortByName';
interface PdaState {
  positions: RawMaterialPosition[];
  models: PartModel[];
  cncStations: CncMachineStation[];
  washingSlots: WashingSlot[];
  toast: PdaToastNotification | null;
  loading: boolean;
  initialized: boolean;
  wsConnected: boolean;

  setWsConnected: (connected: boolean) => void;
  fetchFloorState: () => Promise<void>;
  showToast: (msg: string, type?: 'success' | 'info' | 'warning' | 'kuka' | 'error') => void;
  hideToast: () => void;

  // Luồng Nguyên Liệu
  supplyRawMaterial: (data: { positionId: string; modelId: string; rackId: string }) => Promise<void>;

  // Luồng CNC
  callMaterialToCnc: (stationId: string, itemId: number) => Promise<void>;
  updateCncStageLevel: (stationId: string) => Promise<void>;

  // Luồng Tẩy Rửa
  releaseWashingSlot: (slotId: number) => Promise<void>;
}

export const usePdaStore = create<PdaState>((set, get) => ({
  positions: [],
  models: [],
  cncStations: [],
  washingSlots: [],
  toast: null,
  loading: false,
  initialized: false,
  wsConnected: false,

  setWsConnected: (connected) => set({ wsConnected: connected }),

  fetchFloorState: async () => {
    set({ loading: true });
    try {
      const [models, rawMaterials, cncStations, washingSlots] = await Promise.all([
        getPdaModelsApi(),
        getPdaRawMaterialsApi(),
        getPdaCncStationsApi(),
        getPdaWashingSlotsApi(),
      ]);

      set({
        models,
        positions: sortByName(rawMaterials),
        cncStations,
        washingSlots: sortByName(washingSlots),
        loading: false,
        initialized: true,
      });
    } catch (error) {
      console.warn('PDA API connection unavailable:', error);
      set({ loading: false, initialized: true });
    }
  },

  showToast: (message, type = 'kuka') => {
    set({
      toast: {
        id: `toast-${Date.now()}`,
        message,
        type,
        timestamp: Date.now(),
      },
    });
  },

  hideToast: () => set({ toast: null }),

  // 1. Cấp phôi tại vị trí nguyên liệu (Quét QR Rack thật)
  supplyRawMaterial: async ({ positionId, modelId, rackId }) => {
    const { positions, models, showToast, fetchFloorState } = get();
    const pos = positions.find((p) => p.id === positionId);
    const model = models.find((m) => String(m.id) === String(modelId) || m.code === modelId);

    if (!pos || !pos.locationId) {
      showToast('Vị trí cấp phôi không hợp lệ hoặc chưa liên kết tọa độ!', 'warning');
      return;
    }

    if (!model || !model.id) {
      showToast('Model phôi không hợp lệ!', 'warning');
      return;
    }

    if (!rackId || !rackId.trim()) {
      showToast('Vui lòng quét hoặc nhập mã khay phôi!', 'warning');
      return;
    }

    try {
      const res = await registerRawMaterialApi({
        location_id: pos.locationId,
        item_id: Number(model.id),
        container_code: rackId.trim(),
      });
      showToast(
        `Đã nạp rack [${res.container_code}] tại [${res.location_code}] thành công!`,
        'kuka'
      );
      await fetchFloorState();
    } catch (err: any) {
      const errorMsg = err?.response?.data?.detail || err?.message || 'Lỗi cấp phôi';
      showToast(`Lỗi cấp phôi: ${errorMsg}`, 'error');
    }
  },

  // 2. Gọi phôi đến trạm CNC (ADR-002: Gọi phôi kèm Model ID đã chọn)
  callMaterialToCnc: async (stationId, itemId) => {
    const { cncStations, models, showToast, fetchFloorState } = get();
    const station = cncStations.find((s) => s.id === stationId);

    if (!station || !station.locationId) {
      showToast('Trạm CNC không hợp lệ hoặc chưa liên kết tọa độ!', 'warning');
      return;
    }

    if (!itemId) {
      showToast('Vui lòng chọn Model sản phẩm cần gọi!', 'warning');
      return;
    }

    const supported = station.supportedModels?.find((m) => m.itemId === itemId);
    const model = models.find((m) => Number(m.id) === itemId || Number(m.itemId) === itemId);
    const modelLabel = supported ? `${supported.modelCode} (${supported.modelName})` : (model?.name || `Model #${itemId}`);

    // Optimistic UI update
    set((state) => ({
      cncStations: state.cncStations.map((st) =>
        st.id === stationId
          ? {
            ...st,
            status: 'CALLING',
            callingModel: modelLabel,
          }
          : st
      ),
    }));

    try {
      await callMaterialToCncApi({
        destination_location_id: station.locationId,
        item_id: itemId,
      });
      showToast(`Đã điều AMR chở [${modelLabel}] tới [${station.name}]`, 'kuka');
      await fetchFloorState();
    } catch (err: any) {
      const errorMsg = err?.response?.data?.detail || err?.message || 'Lỗi gọi phôi';
      showToast(`Lỗi gọi phôi: ${errorMsg}`, 'error');
      await fetchFloorState();
    }
  },

  // 3. Hoàn tất công đoạn CNC -> Kích hoạt điều phối AMR tự động
  updateCncStageLevel: async (stationId) => {
    const { cncStations, showToast, fetchFloorState } = get();
    const station = cncStations.find((s) => s.id === stationId);

    if (!station || !station.locationId) {
      showToast('Trạm CNC không hợp lệ hoặc chưa liên kết tọa độ!', 'warning');
      return;
    }

    const currentLevel = station.currentRack?.level ?? 0;
    const targetLevel = currentLevel + 1;
    const isFinalStage = Boolean(station.isFinalStep);
    const rackCode = station.currentRack?.rackId;

    if (!rackCode) {
      showToast('Không tìm thấy khay phôi tại trạm để báo hoàn tất!', 'warning');
      return;
    }

    try {
      await completeMachiningStageApi({
        container_code: rackCode,
        location_id: station.locationId,
      });
      if (isFinalStage) {
        showToast(
          `Hoàn tất Level ${targetLevel} tại [${stationId}] -> AMR đã nhận lệnh chuyển sang Khu Tẩy Rửa!`,
          'kuka'
        );
      } else {
        showToast(
          `Đã hoàn tất Level ${targetLevel} (${station.stageName}) tại [${stationId}]! Xe [${rackCode}] sẵn sàng cho bước sau.`,
          'success'
        );
      }
      await fetchFloorState();
    } catch (err: any) {
      const errorMsg = err?.response?.data?.detail || err?.message || 'Lỗi cập nhật công đoạn';
      showToast(`Lỗi: ${errorMsg}`, 'error');
      await fetchFloorState();
    }
  },

  // 4. Khu Tẩy Rửa: Giải phóng slot
  releaseWashingSlot: async (slotId) => {
    console.log('[PDA][Washing] 3. releaseWashingSlot start', { slotId });
    const { washingSlots, showToast, fetchFloorState } = get();
    const slot = washingSlots.find((s) => s.id === slotId);
    console.log('[PDA][Washing] 3b. Slot trong store', {
      found: !!slot,
      slot,
      rackId: slot?.currentRack?.rackId,
    });

    if (!slot || !slot.currentRack?.rackId) {
      console.warn('[PDA][Washing] 3c. Stop — slot/rackId không hợp lệ, không gửi request', {
        slotId,
        slot,
      });
      showToast('Slot này không có khay phôi để giải phóng!', 'warning');
      return;
    }

    try {
      const containerCode = slot.currentRack.rackId;
      console.log('[PDA][Washing] 4. Gọi API return-empty-cart-from-washing', {
        container_code: containerCode,
        slotName: slot.name,
      });
      await returnEmptyCartFromWashingApi({ container_code: containerCode });
      console.log('[PDA][Washing] 4b. API thành công', { container_code: containerCode });
      showToast(`Đã giải phóng ${slot.name} (${containerCode}) -> AMR đang đưa xe rỗng về bãi đệm!`, 'success');
      await fetchFloorState();
    } catch (err: any) {
      const errorMsg = err?.response?.data?.detail || err?.message || 'Lỗi giải phóng slot';
      console.error('[PDA][Washing] 4c. API lỗi', {
        errorMsg,
        status: err?.response?.status,
        data: err?.response?.data,
        err,
      });
      showToast(`Lỗi: ${errorMsg}`, 'error');
      await fetchFloorState();
    }
  },
}));
