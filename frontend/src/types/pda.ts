export type PdaArea = 'raw_material' | 'cnc_line' | 'washing_station';

export interface RawMaterialPosition {
  id: string; // 'RAW-01' -> 'RAW-07' hoặc 'VT-01'
  locationId?: number;
  name: string;
  hasRack: boolean;
  currentRackId?: string;
  currentModel?: string;
  lastError?: string | null;
}

export interface PartModel {
  id: string | number; // 'MDL-01' hoặc ID 42
  itemId?: number;
  code: string;
  name: string;
  description: string;
  standardQuantityPerCart?: number;
}

export interface CncSupportedModel {
  itemId: number;
  modelCode: string;
  modelName: string;
  stageLevel: number;
  stageName: string;
  inputStageLevel: number;
}

export interface CncMachineStation {
  id: string; // 'CNC-01-POS1' -> 'CNC-04-POS2'
  locationId?: number;
  machineCode?: string; // 'CNC-01' -> 'CNC-04'
  positionIndex?: number; // 1 hoặc 2
  name: string;
  assignedStageLevel: number; // Cấp độ công đoạn ĐƯỢC CHỈ ĐỊNH cho máy này
  stageName: string; // Tên công đoạn từ quy trình công nghệ
  isFinalStep?: boolean; // True nếu đây là công đoạn CNC cuối cùng chuyển Tẩy Rửa
  status: 'EMPTY' | 'QUEUED' | 'CALLING' | 'OCCUPIED';
  callingModel?: string;
  callingTaskCode?: string;
  supportedModels?: CncSupportedModel[];
  lastError?: string | null;
  currentRack?: {
    rackId: string;
    model: string;
    level: number; // Cấp độ hiện tại của phôi trên xe
    startedAt?: string;
    isCompleted?: boolean;
    isLocked?: boolean;
    lockedByMission?: string | null;
  } | null;
}

export interface WashingSlot {
  id: number; // = location.id (unique)
  locationId: number;
  positionIndex?: number | null; // thứ tự hiển thị / sort
  code?: string; // 'WASH-01' -> 'WASH-04'
  name: string; // 'Slot 1' -> 'Slot 4'
  status: 'EMPTY' | 'OCCUPIED';
  lastError?: string | null;
  currentRack?: {
    rackId: string;
    model: string;
    fromStation: string;
    arrivedAt: string;
  } | null;
}

export interface PdaToastNotification {
  id: string;
  message: string;
  type: 'success' | 'info' | 'warning' | 'kuka' | 'error';
  timestamp: number;
}
