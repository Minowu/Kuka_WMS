import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Card,
  Button,
  Modal,
  Form,
  Input,
  Select,
  TextArea,
  message,
  Space,
  Table,
} from '@/components/ui';
import { Tag, Switch, Tooltip, Alert } from 'antd';
import {
  ReloadOutlined,
  DeleteOutlined,
  EnvironmentOutlined,
  SearchOutlined,
  InboxOutlined,
  LockOutlined,
  CheckCircleOutlined,
  WarningOutlined,
  SwapRightOutlined,
  ExclamationCircleOutlined,
  ClockCircleOutlined,
  PlusOutlined,
  AimOutlined,
} from '@ant-design/icons';
import Hero from '@/components/shared/Hero';
import {
  getProductionRacksApi,
  removeProductionRackApi,
  syncProductionRackBypassApi,
  updateProductionRackLocationApi,
  registerProductionRackInformApi,
  placeProductionRackApi,
  type RackManagementItem,
  type RackSyncBypassMode,
  type RackExistsInactiveDetail,
} from '@/api/rackManagement';
import {
  getProductionRouteDetailApi,
  getProductionRoutesApi,
} from '@/api/productionRoute';
import { getPdaModelsApi } from '@/api/pda';
import { useAvailableNodes, useStationCatalog } from '@/hooks/useStations';
import type { AvailableMapNode, StationCatalogItem } from '@/types/station';
import type { ProductionRoute } from '@/types/productionRoute';
import NodeSelectWithMap from '@/pages/components/stationSetting/NodeSelectWithMap';
import { useMapPicker } from '@/pages/components/stationSetting/useMapPicker';
import { useStationNodes } from '@/pages/components/stationSetting/useStationNodes';
import { MapNodePickerModal } from '@/pages/components/MapNodePickerModal';

type BypassRouteContext = {
  routeId: number;
  routeCode: string;
  /** machine_code → stage_level (S) trong route_step_machine */
  machineStageByCode: Map<string, number>;
  /** stage_level của bước is_final_cnc_step */
  finalStage: number;
};

function buildBypassRouteContext(route: ProductionRoute): BypassRouteContext {
  const machineStageByCode = new Map<string, number>();
  let finalStage = 0;
  for (const step of route.steps || []) {
    if (step.is_final_cnc_step) {
      finalStage = Math.max(finalStage, step.stage_level);
    }
    for (const code of step.allowed_machines || []) {
      const prev = machineStageByCode.get(code) ?? 0;
      machineStageByCode.set(code, Math.max(prev, step.stage_level));
    }
  }
  if (!finalStage) {
    finalStage = Math.max(0, ...(route.steps || []).map((s) => s.stage_level), 0);
  }
  return {
    routeId: route.id,
    routeCode: route.route_code,
    machineStageByCode,
    finalStage,
  };
}

function deriveStageFromLocation(
  loc: StationCatalogItem,
  routeCtx: BypassRouteContext | null,
): number | null {
  if (loc.location_type === 'RAW_MATERIAL') return 0;
  if (!routeCtx) return null;
  if (loc.location_type === 'WASHING_SLOT') {
    return routeCtx.finalStage > 0 ? routeCtx.finalStage : null;
  }
  if (loc.location_type === 'CNC_SLOT') {
    if (!loc.machine_code) return null;
    // Khớp backend: Bypass CNC = đầu vào máy (S - 1), PDA ĐANG GIA CÔNG
    if (!routeCtx.machineStageByCode.has(loc.machine_code)) return null;
    const targetStage = routeCtx.machineStageByCode.get(loc.machine_code)!;
    return Math.max(0, targetStage - 1);
  }
  return null;
}

function isLocationOnRoute(
  loc: StationCatalogItem,
  routeCtx: BypassRouteContext | null,
): boolean {
  if (loc.location_type === 'RAW_MATERIAL') return true;
  if (loc.location_type === 'WASHING_SLOT') {
    return !!routeCtx && routeCtx.finalStage > 0;
  }
  if (loc.location_type === 'CNC_SLOT') {
    return !!loc.machine_code && !!routeCtx?.machineStageByCode.has(loc.machine_code);
  }
  return false;
}

/** Suy mode bypass từ vị trí đích: đang CNC + chọn ô rửa → điều AMR; còn lại → đồng bộ vật lý. */
function inferBypassMode(
  rack: RackManagementItem,
  loc: StationCatalogItem,
): RackSyncBypassMode {
  if (loc.location_type === 'WASHING_SLOT' && rack.location_type === 'CNC_SLOT') {
    return 'DISPATCH_TO_WASH';
  }
  return 'SYNC_PHYSICAL';
}

const toNodeKey = (value?: string | number | null) => String(value ?? '').toLowerCase();

function findStationByMapNode(
  node: AvailableMapNode,
  stations: Array<StationCatalogItem & { groupLabel?: string }>,
) {
  const keys = [toNodeKey(node.node_label), toNodeKey(node.node_number)];
  return stations.find((loc) => {
    const candidates = [
      toNodeKey(loc.location_label),
      toNodeKey(loc.node_label),
      toNodeKey(loc.location_code),
    ];
    return candidates.some(
      (c) =>
        c &&
        (keys.includes(c) ||
          keys.some((k) => k && (c.endsWith(`-${k}`) || c.endsWith(k)))),
    );
  });
}

const AREA_LABELS: Record<string, { label: string; color: string }> = {
  RAW_MATERIAL: { label: 'Khu Nguyên Liệu', color: 'blue' },
  CNC_SLOT: { label: 'Máy CNC', color: 'purple' },
  WASHING_SLOT: { label: 'Khu Tẩy Rửa', color: 'cyan' },
  EMPTY_CART_BUFFER: { label: 'Bãi Xe Trống', color: 'default' },
};

export default function RackManagementPage() {
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useState('');
  const [areaFilter, setAreaFilter] = useState<string>('ALL');
  const [includeInactive, setIncludeInactive] = useState(false);

  // Modal Bypass (vị trí + stage + note; mode suy từ location)
  const [editingRack, setEditingRack] = useState<RackManagementItem | null>(null);
  const [updateErrorMsg, setUpdateErrorMsg] = useState<string | null>(null);
  const [locationForm] = Form.useForm<{
    location_id?: number;
    note: string;
  }>();

  const { data: activeRouteDetail } = useQuery({
    queryKey: ['production-route-for-Bypass', editingRack?.item_id],
    enabled: Boolean(editingRack?.item_id),
    queryFn: async () => {
      const itemId = editingRack!.item_id!;
      const routes = await getProductionRoutesApi({ item_id: itemId, is_active: true });
      const active = routes[0];
      if (!active) return null;
      return getProductionRouteDetailApi(active.id);
    },
  });

  const BypassRouteCtx = useMemo(
    () => (activeRouteDetail ? buildBypassRouteContext(activeRouteDetail) : null),
    [activeRouteDetail],
  );

  // Modal Đổi vị trí (containerOut cũ → containerIn mới)
  const [relocatingRack, setRelocatingRack] = useState<RackManagementItem | null>(null);
  const [relocateErrorMsg, setRelocateErrorMsg] = useState<string | null>(null);
  const [relocateForm] = Form.useForm<{ location_id: number }>();

  // Modal Xóa Rack (containerOut)
  const [deletingRack, setDeletingRack] = useState<RackManagementItem | null>(null);
  const [deleteErrorMsg, setDeleteErrorMsg] = useState<string | null>(null);

  // Modal Khai báo Rack (inform — chưa location, inactive)
  const [informOpen, setInformOpen] = useState(false);
  const [informErrorMsg, setInformErrorMsg] = useState<string | null>(null);
  const [informForm] = Form.useForm<{ container_code: string; item_id: number }>();

  // Modal Đặt vị trí (chỉ rack inactive)
  const [placingRack, setPlacingRack] = useState<RackManagementItem | null>(null);
  const [placeErrorMsg, setPlaceErrorMsg] = useState<string | null>(null);
  const [placeForm] = Form.useForm<{
    item_id: number;
    location_id?: number;
    is_active?: boolean;
    fleet_registered?: boolean;
  }>();

  const {
    data: racks = [],
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['production-racks', { includeInactive }],
    queryFn: () => getProductionRacksApi({ include_inactive: includeInactive }),
    refetchInterval: 10000,
  });

  const { data: pdaModels = [] } = useQuery({
    queryKey: ['pda-models-for-rack-inform'],
    queryFn: getPdaModelsApi,
    staleTime: 60_000,
  });

  const skuSelectOptions = useMemo(
    () =>
      pdaModels.map((m) => ({
        value: Number(m.itemId ?? m.id),
        label: `${m.code} — ${m.name}`,
      })),
    [pdaModels],
  );

  const { data: stationCatalog } = useStationCatalog();
  const { data: availableNodes = [] } = useAvailableNodes();
  const { assignedNodesMap } = useStationNodes(stationCatalog, availableNodes);
  const { mapPicker, openMapPicker, closeMapPicker } = useMapPicker();

  // Gom các vị trí trạm sản xuất (Nguyên liệu, Máy CNC, Tẩy rửa — không cho phép chuyển vào Bãi xe trống)
  const allStationLocations = useMemo(() => {
    if (!stationCatalog) return [];
    const list: Array<StationCatalogItem & { groupLabel: string }> = [];

    for (const raw of stationCatalog.raw_materials || []) {
      list.push({ ...raw, groupLabel: '1. Khu Nguyên Liệu (RAW_MATERIAL - Phôi thô Lv 0)' });
    }
    for (const machine of stationCatalog.machines || []) {
      for (const slot of machine.slots || []) {
        list.push({
          ...slot,
          machine_code: machine.machine_code,
          groupLabel: `2. Máy CNC (${machine.machine_code})`,
        });
      }
    }
    for (const wash of stationCatalog.washing_slots || []) {
      list.push({ ...wash, groupLabel: '3. Khu Tẩy Rửa (WASHING_SLOT - Đã xong CNC cuối)' });
    }
    return list;
  }, [stationCatalog]);

  // Place: mọi loại vị trí (kể cả bãi trống), không filter theo stage
  const placeStationLocations = useMemo(() => {
    if (!stationCatalog) return [];
    const list: Array<StationCatalogItem & { groupLabel: string }> = [
      ...allStationLocations,
    ];
    for (const buf of stationCatalog.empty_buffers || []) {
      list.push({ ...buf, groupLabel: '4. Bãi Xe Trống (EMPTY_CART_BUFFER)' });
    }
    return list;
  }, [stationCatalog, allStationLocations]);

  // Bản đồ vị trí đang có rack nào đỗ (để hiển thị cảnh báo trực quan trong dropdown)
  const occupiedByLocationId = useMemo(() => {
    const map = new Map<number, string>();
    for (const r of racks) {
      if (r.is_active && r.location_id != null) {
        map.set(r.location_id, r.container_code);
      }
    }
    return map;
  }, [racks]);

  // Bypass: chỉ hiện node thuộc cùng route (CNC qua route_step_machine; wash = final step).
  const BypassLocationSelectOptions = useMemo(() => {
    const groups = new Map<
      string,
      Array<{ value: string; label: string; disabled?: boolean }>
    >();

    for (const loc of allStationLocations) {
      const onRoute = isLocationOnRoute(loc, BypassRouteCtx);
      const derivedStage = deriveStageFromLocation(loc, BypassRouteCtx);
      const occupant = occupiedByLocationId.get(loc.id);
      const isOccupiedByOther =
        Boolean(occupant) && occupant !== editingRack?.container_code;
      const isSameCurrentLoc =
        Boolean(editingRack?.location_id) && loc.id === editingRack?.location_id;
      // CNC → ô rửa: DISPATCH (ưu tiên), cho phép chọn; còn lại trùng vị trí hiện tại thì khóa
      const wouldDispatch =
        Boolean(editingRack) &&
        loc.location_type === 'WASHING_SLOT' &&
        editingRack?.location_type === 'CNC_SLOT';

      const displayLabel = loc.location_name || loc.location_code;
      const nodeHint = loc.location_label || loc.node_label || loc.location_code;

      let statusText = ' [Trống]';
      if (!onRoute) {
        statusText = ' [Ngoài quy trình model]';
      } else if (wouldDispatch) {
        statusText = ' [→ Điều AMR sang rửa]';
      } else if (derivedStage != null) {
        statusText = ` [→ Sync Lv ${derivedStage}]`;
      }
      if (isSameCurrentLoc) {
        statusText += ' [Hiện tại]';
      } else if (isOccupiedByOther) {
        statusText += ` [Có rack: ${occupant}]`;
      }

      const arr = groups.get(loc.groupLabel) || [];
      arr.push({
        value: String(loc.id),
        label: `${displayLabel} (${nodeHint})${statusText}`,
        disabled: !onRoute || isOccupiedByOther || (isSameCurrentLoc && !wouldDispatch),
      });
      groups.set(loc.groupLabel, arr);
    }

    return Array.from(groups.entries()).map(([label, options]) => ({
      label,
      options,
    }));
  }, [allStationLocations, occupiedByLocationId, editingRack, BypassRouteCtx]);

  // Relocate: chỉ hiện vị trí BE đã whitelist (allowed_location_ids) theo route + stage hiện tại
  const relocateLocationSelectOptions = useMemo(() => {
    if (!relocatingRack) return [];

    const allowed = new Set(relocatingRack.allowed_location_ids || []);
    const groups = new Map<
      string,
      Array<{ value: string; label: string; disabled?: boolean }>
    >();

    for (const loc of allStationLocations) {
      if (!allowed.has(loc.id)) continue;

      const occupant = occupiedByLocationId.get(loc.id);
      const isOccupiedByOther =
        Boolean(occupant) && occupant !== relocatingRack.container_code;
      const isSameCurrentLoc =
        Boolean(relocatingRack.location_id) && loc.id === relocatingRack.location_id;

      const displayLabel = loc.location_name || loc.location_code;
      const nodeHint = loc.location_label || loc.node_label || loc.location_code;

      let statusText = ' [Trống]';
      if (isSameCurrentLoc) {
        statusText = ' [Hiện tại]';
      } else if (isOccupiedByOther) {
        statusText = ` [Có rack: ${occupant}]`;
      }

      const arr = groups.get(loc.groupLabel) || [];
      arr.push({
        value: String(loc.id),
        label: `${displayLabel} (${nodeHint})${statusText}`,
        disabled: isOccupiedByOther || isSameCurrentLoc,
      });
      groups.set(loc.groupLabel, arr);
    }

    return Array.from(groups.entries()).map(([label, options]) => ({
      label,
      options,
    }));
  }, [allStationLocations, occupiedByLocationId, relocatingRack]);

  const placeLocationSelectOptions = useMemo(() => {
    const groups = new Map<
      string,
      Array<{ value: string; label: string; disabled?: boolean }>
    >();

    for (const loc of placeStationLocations) {
      const occupant = occupiedByLocationId.get(loc.id);
      const isOccupiedByOther =
        Boolean(occupant) && occupant !== placingRack?.container_code;
      const isSameCurrentLoc =
        Boolean(placingRack?.location_id) && loc.id === placingRack?.location_id;

      const displayLabel = loc.location_name || loc.location_code;
      const nodeHint = loc.location_label || loc.node_label || loc.location_code;

      let statusText = ' [Trống]';
      if (isSameCurrentLoc) statusText = ' [Hiện tại]';
      else if (isOccupiedByOther) statusText = ` [Có rack: ${occupant}]`;

      const arr = groups.get(loc.groupLabel) || [];
      arr.push({
        value: String(loc.id),
        label: `${displayLabel} (${nodeHint})${statusText}`,
        disabled: isOccupiedByOther,
      });
      groups.set(loc.groupLabel, arr);
    }

    return Array.from(groups.entries()).map(([label, options]) => ({
      label,
      options,
    }));
  }, [placeStationLocations, occupiedByLocationId, placingRack]);

  const selectedBypassLocationId = Form.useWatch('location_id', locationForm) as
    | number
    | undefined;

  const selectedBypassNodeLabel = useMemo(() => {
    if (selectedBypassLocationId == null) return undefined;
    const loc = allStationLocations.find((l) => l.id === selectedBypassLocationId);
    return loc?.location_label || loc?.node_label || loc?.location_code || undefined;
  }, [allStationLocations, selectedBypassLocationId]);

  const openBypassMapPicker = () => {
    openMapPicker({
      title: 'Chọn vị trí Bypass trên bản đồ KUKA',
      currentSelectedNodeLabel: selectedBypassNodeLabel,
      currentLocationId: editingRack?.location_id,
      onSelect: (node) => {
        const matched = findStationByMapNode(node, allStationLocations);
        if (!matched) {
          message.error(
            `Node ${node.node_number} chưa gắn trạm sản xuất (NL/CNC/Rửa).`,
          );
          return;
        }
        if (!isLocationOnRoute(matched, BypassRouteCtx)) {
          message.error(
            `Node/vị trí '${matched.location_name || matched.location_code}' không thuộc quy trình ` +
              `${BypassRouteCtx?.routeCode || 'của model'} — không thể chọn.`,
          );
          return;
        }
        const occupant = occupiedByLocationId.get(matched.id);
        if (occupant && occupant !== editingRack?.container_code) {
          message.error(
            `Vị trí '${matched.location_name || matched.location_code}' đang có rack ${occupant}.`,
          );
          return;
        }
        locationForm.setFieldValue('location_id', matched.id);
        closeMapPicker();
      },
    });
  };

  const selectedRelocateLocationId = Form.useWatch('location_id', relocateForm) as
    | number
    | undefined;

  const selectedRelocateNodeLabel = useMemo(() => {
    if (selectedRelocateLocationId == null) return undefined;
    const loc = allStationLocations.find((l) => l.id === selectedRelocateLocationId);
    return loc?.location_label || loc?.node_label || loc?.location_code || undefined;
  }, [allStationLocations, selectedRelocateLocationId]);

  const openRelocateMapPicker = () => {
    openMapPicker({
      title: 'Chọn vị trí mới trên bản đồ KUKA',
      currentSelectedNodeLabel: selectedRelocateNodeLabel,
      currentLocationId: relocatingRack?.location_id,
      onSelect: (node) => {
        const matched = findStationByMapNode(node, allStationLocations);
        if (!matched) {
          message.error(
            `Node ${node.node_number} chưa gắn trạm sản xuất (NL/CNC/Rửa).`,
          );
          return;
        }
        const allowed = relocatingRack?.allowed_location_ids || [];
        if (allowed.length > 0 && !allowed.includes(matched.id)) {
          message.error(
            `Vị trí '${matched.location_name || matched.location_code}' không hợp lệ với công đoạn hiện tại của Rack.`,
          );
          return;
        }
        const occupant = occupiedByLocationId.get(matched.id);
        if (occupant && occupant !== relocatingRack?.container_code) {
          message.error(
            `Vị trí '${matched.location_name || matched.location_code}' đang có rack ${occupant}.`,
          );
          return;
        }
        if (matched.id === relocatingRack?.location_id) {
          message.error('Vị trí mới trùng với vị trí hiện tại.');
          return;
        }
        relocateForm.setFieldValue('location_id', matched.id);
        closeMapPicker();
      },
    });
  };

  const selectedPlaceLocationId = Form.useWatch('location_id', placeForm) as
    | number
    | undefined;

  const selectedPlaceNodeLabel = useMemo(() => {
    if (selectedPlaceLocationId == null) return undefined;
    const loc = placeStationLocations.find((l) => l.id === selectedPlaceLocationId);
    return loc?.location_label || loc?.node_label || loc?.location_code || undefined;
  }, [placeStationLocations, selectedPlaceLocationId]);

  const openPlaceMapPicker = () => {
    openMapPicker({
      title: 'Chọn vị trí đặt Rack trên bản đồ KUKA',
      currentSelectedNodeLabel: selectedPlaceNodeLabel,
      currentLocationId: placingRack?.location_id,
      onSelect: (node) => {
        const matched = findStationByMapNode(node, placeStationLocations);
        if (!matched) {
          message.error(
            `Node ${node.node_number} chưa gắn trạm sản xuất.`,
          );
          return;
        }
        const occupant = occupiedByLocationId.get(matched.id);
        if (occupant && occupant !== placingRack?.container_code) {
          message.error('Chọn lại vị trí khác');
          return;
        }
        placeForm.setFieldValue('location_id', matched.id);
        closeMapPicker();
      },
    });
  };

  const selectedBypassLocation = useMemo(() => {
    if (selectedBypassLocationId == null) return null;
    return allStationLocations.find((l) => l.id === selectedBypassLocationId) || null;
  }, [allStationLocations, selectedBypassLocationId]);

  const inferredBypassMode = useMemo((): RackSyncBypassMode | null => {
    if (!editingRack || !selectedBypassLocation) return null;
    return inferBypassMode(editingRack, selectedBypassLocation);
  }, [editingRack, selectedBypassLocation]);

  const derivedBypassStage = useMemo(() => {
    if (!selectedBypassLocation) return null;
    if (inferredBypassMode === 'DISPATCH_TO_WASH' && BypassRouteCtx) {
      return BypassRouteCtx.finalStage > 0 ? BypassRouteCtx.finalStage : null;
    }
    return deriveStageFromLocation(selectedBypassLocation, BypassRouteCtx);
  }, [selectedBypassLocation, BypassRouteCtx, inferredBypassMode]);

  const filteredRacks = useMemo(() => {
    return racks.filter((r) => {
      if (areaFilter !== 'ALL') {
        if (areaFilter === 'IN_TRANSIT') {
          if (!r.is_locked && !r.active_request_code) return false;
        } else if (r.location_type !== areaFilter) {
          return false;
        }
      }
      if (searchText.trim()) {
        const kw = searchText.trim().toLowerCase();
        const matchCode = (r.container_code || '').toLowerCase().includes(kw);
        const matchLoc =
          (r.location_name || '').toLowerCase().includes(kw) ||
          (r.location_code || '').toLowerCase().includes(kw) ||
          (r.location_label || '').toLowerCase().includes(kw);
        const matchModel =
          (r.item_sku || '').toLowerCase().includes(kw) ||
          (r.item_name || '').toLowerCase().includes(kw);
        if (!matchCode && !matchLoc && !matchModel) return false;
      }
      return true;
    });
  }, [racks, areaFilter, searchText]);

  const stats = useMemo(() => {
    const active = racks.filter((r) => r.is_active);
    return {
      totalActive: active.length,
      rawCount: active.filter((r) => r.location_type === 'RAW_MATERIAL').length,
      cncCount: active.filter((r) => r.location_type === 'CNC_SLOT').length,
      washCount: active.filter((r) => r.location_type === 'WASHING_SLOT').length,
      lockedCount: active.filter((r) => !r.can_modify).length,
    };
  }, [racks]);

  const removeMutation = useMutation({
    mutationFn: (rackId: number) => removeProductionRackApi(rackId),
    onSuccess: (res) => {
      message.success(res.message || 'Đã xóa Rack thành công');
      setDeletingRack(null);
      setDeleteErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['production-racks'] });
    },
    onError: (err: any) => {
      const detail =
        err?.response?.data?.detail ||
        err?.message ||
        'Không thể xóa Rack do KUKA Fleet từ chối hoặc mất kết nối.';
      setDeleteErrorMsg(detail);
      message.error(detail);
    },
  });

  const relocateMutation = useMutation({
    mutationFn: ({
      rackId,
      locationId,
    }: {
      rackId: number;
      locationId: number;
    }) => updateProductionRackLocationApi(rackId, { location_id: locationId }),
    onSuccess: (res) => {
      message.success(res.message || 'Đã đổi vị trí Rack thành công');
      setRelocatingRack(null);
      setRelocateErrorMsg(null);
      relocateForm.resetFields();
      queryClient.invalidateQueries({ queryKey: ['production-racks'] });
    },
    onError: (err: any) => {
      const detail =
        err?.response?.data?.detail ||
        err?.message ||
        'Không thể đổi vị trí Rack do KUKA Fleet từ chối hoặc mất kết nối.';
      setRelocateErrorMsg(detail);
      message.error(detail);
    },
  });

  const syncBypassMutation = useMutation({
    mutationFn: ({
      rackId,
      payload,
    }: {
      rackId: number;
      payload: {
        mode: RackSyncBypassMode;
        note: string;
        location_id?: number;
        current_stage_level?: number;
      };
    }) => syncProductionRackBypassApi(rackId, payload),
    onSuccess: (res) => {
      message.success(res.message || 'Đã Bypass Rack thành công');
      setEditingRack(null);
      setUpdateErrorMsg(null);
      locationForm.resetFields();
      queryClient.invalidateQueries({ queryKey: ['production-racks'] });
    },
    onError: (err: any) => {
      const detail =
        err?.response?.data?.detail ||
        err?.message ||
        'Bypass thất bại. Chọn vị trí khác hoặc thử lại.';
      setUpdateErrorMsg(detail);
      message.error(detail);
    },
  });

  const informMutation = useMutation({
    mutationFn: registerProductionRackInformApi,
    onSuccess: (res) => {
      message.success(res.message || 'Đã khai báo Rack');
      setInformOpen(false);
      setInformErrorMsg(null);
      informForm.resetFields();
      setIncludeInactive(true);
      queryClient.invalidateQueries({ queryKey: ['production-racks'] });
    },
    onError: (err: any) => {
      const status = err?.response?.status;
      const detail = err?.response?.data?.detail;
      if (status === 409 && detail && typeof detail === 'object') {
        const inactive = detail as RackExistsInactiveDetail;
        message.warning(inactive.message || 'Rack đã tồn tại (inactive)');
        setInformOpen(false);
        setInformErrorMsg(null);
        informForm.resetFields();
        setIncludeInactive(true);
        queryClient.invalidateQueries({ queryKey: ['production-racks'] });
        openPlaceModalFromConflict(inactive);
        return;
      }
      const msg =
        (typeof detail === 'string' ? detail : detail?.message) ||
        err?.message ||
        'Không thể khai báo Rack';
      setInformErrorMsg(msg);
      message.error(msg);
    },
  });

  const placeMutation = useMutation({
    mutationFn: ({
      rackId,
      payload,
    }: {
      rackId: number;
      payload: {
        item_id: number;
        location_id?: number;
        is_active?: boolean;
        fleet_registered?: boolean;
      };
    }) => placeProductionRackApi(rackId, payload),
    onSuccess: (res) => {
      message.success(res.message || 'Đã đặt vị trí Rack');
      setPlacingRack(null);
      setPlaceErrorMsg(null);
      placeForm.resetFields();
      if (res.is_active) {
        setIncludeInactive(false);
      } else {
        setIncludeInactive(true);
      }
      queryClient.invalidateQueries({ queryKey: ['production-racks'] });
    },
    onError: (err: any) => {
      const detail =
        err?.response?.data?.detail ||
        err?.message ||
        'Không thể đặt vị trí Rack';
      setPlaceErrorMsg(detail);
      message.error(detail);
    },
  });

  const openInformModal = () => {
    setInformOpen(true);
    setInformErrorMsg(null);
    informForm.resetFields();
  };

  const openPlaceModal = (rack: RackManagementItem) => {
    setPlacingRack(rack);
    setPlaceErrorMsg(null);
    placeForm.setFieldsValue({
      item_id: rack.item_id ?? undefined,
      location_id: undefined,
      is_active: true,
      fleet_registered: false,
    });
  };

  const openPlaceModalFromConflict = (detail: RackExistsInactiveDetail) => {
    setPlacingRack({
      id: detail.rack_id,
      container_code: detail.container_code,
      item_id: detail.item_id,
      item_sku: null,
      item_name: null,
      location_id: detail.location_id ?? null,
      location_code: null,
      location_label: null,
      location_name: null,
      location_type: null,
      machine_code: null,
      destination_location_id: null,
      destination_location_name: null,
      quantity: 0,
      current_stage_level: 0,
      status: 'available',
      is_active: false,
      is_locked: false,
      locked_by_mission_code: null,
      active_request_code: null,
      active_request_status: null,
      can_modify: false,
      block_reason: null,
      can_relocate: false,
      relocate_block_reason: null,
      allowed_location_ids: [],
      fleet_registered: detail.fleet_registered,
      created_at: null,
      updated_at: null,
    });
    setPlaceErrorMsg(null);
    placeForm.setFieldsValue({
      item_id: detail.item_id,
      location_id: undefined,
      is_active: true,
      fleet_registered: false,
    });
  };

  const handleConfirmInform = async () => {
    setInformErrorMsg(null);
    try {
      const values = await informForm.validateFields();
      informMutation.mutate({
        container_code: values.container_code.trim(),
        item_id: Number(values.item_id),
      });
    } catch {
      // form validation
    }
  };

  const handleConfirmPlace = async () => {
    if (!placingRack) return;
    setPlaceErrorMsg(null);
    try {
      const values = await placeForm.validateFields();
      const needsLocation = placingRack.location_id == null;
      if (needsLocation && values.location_id == null) {
        message.error('Chọn vị trí cho Rack.');
        return;
      }
      if (values.fleet_registered && needsLocation && values.location_id == null) {
        message.error('Cần vị trí để đăng ký Fleet (containerIn).');
        return;
      }
      if (
        values.fleet_registered &&
        !needsLocation &&
        placingRack.location_id == null
      ) {
        message.error('Cần vị trí để đăng ký Fleet (containerIn).');
        return;
      }
      placeMutation.mutate({
        rackId: placingRack.id,
        payload: {
          item_id: Number(values.item_id),
          location_id: needsLocation ? values.location_id : undefined,
          is_active: Boolean(values.is_active),
          fleet_registered: Boolean(values.fleet_registered),
        },
      });
    } catch {
      // form validation
    }
  };

  const openEditLocationModal = (rack: RackManagementItem) => {
    setEditingRack(rack);
    setUpdateErrorMsg(null);
    locationForm.setFieldsValue({
      note: '',
      location_id: undefined,
    });
  };

  const handleConfirmUpdateLocation = async () => {
    if (!editingRack) return;
    setUpdateErrorMsg(null);
    try {
      const values = await locationForm.validateFields();
      const note = (values.note || '').trim();

      if (values.location_id == null) {
        message.error('Chọn vị trí/node thuộc quy trình model.');
        return;
      }
      const loc = allStationLocations.find((l) => l.id === values.location_id);
      if (!loc || !isLocationOnRoute(loc, BypassRouteCtx)) {
        message.error('Vị trí chọn không thuộc quy trình của model trên rack.');
        return;
      }

      const mode = inferBypassMode(editingRack, loc);

      if (mode === 'SYNC_PHYSICAL') {
        const stage = deriveStageFromLocation(loc, BypassRouteCtx);
        if (stage == null) {
          message.error('Không suy được stage từ vị trí đã chọn.');
          return;
        }
        syncBypassMutation.mutate({
          rackId: editingRack.id,
          payload: {
            mode,
            note,
            location_id: values.location_id,
            current_stage_level: stage,
          },
        });
        return;
      }

      // DISPATCH_TO_WASH: đang CNC + chọn ô rửa → tạo MOVE_TO_WASH
      if (!BypassRouteCtx || BypassRouteCtx.finalStage <= 0) {
        message.error('Model chưa có bước CNC cuối (is_final_cnc_step) trong route.');
        return;
      }
      if (loc.location_type !== 'WASHING_SLOT') {
        message.error('Điều AMR sang rửa chỉ nhận ô WASHING_SLOT.');
        return;
      }
      syncBypassMutation.mutate({
        rackId: editingRack.id,
        payload: {
          mode,
          note,
          location_id: values.location_id,
          current_stage_level: BypassRouteCtx.finalStage,
        },
      });
    } catch {
      // form validation error
    }
  };

  const openRelocateModal = (rack: RackManagementItem) => {
    setRelocatingRack(rack);
    setRelocateErrorMsg(null);
    relocateForm.setFieldsValue({ location_id: undefined });
  };

  const handleConfirmRelocate = async () => {
    if (!relocatingRack) return;
    setRelocateErrorMsg(null);
    try {
      const values = await relocateForm.validateFields();
      if (values.location_id == null) {
        message.error('Chọn vị trí mới cho Rack.');
        return;
      }
      if (values.location_id === relocatingRack.location_id) {
        message.error('Vị trí mới trùng với vị trí hiện tại.');
        return;
      }
      const allowed = relocatingRack.allowed_location_ids || [];
      if (allowed.length > 0 && !allowed.includes(values.location_id)) {
        message.error('Vị trí chọn không hợp lệ với công đoạn hiện tại của Rack.');
        return;
      }
      relocateMutation.mutate({
        rackId: relocatingRack.id,
        locationId: values.location_id,
      });
    } catch {
      // form validation error
    }
  };

  const openDeleteModal = (rack: RackManagementItem) => {
    setDeletingRack(rack);
    setDeleteErrorMsg(null);
  };

  const columns = [
    {
      title: 'Mã Rack (Container)',
      dataIndex: 'container_code',
      key: 'container_code',
      width: 190,
      render: (code: string, record: RackManagementItem) => (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-bold text-slate-900 bg-slate-100 px-2.5 py-0.5 rounded border border-slate-300">
              {code}
            </span>
            {!record.is_active && (
              <Tag color="default" className="m-0 text-[11px]">
                {record.location_id == null ? 'Chưa kích hoạt' : 'Đã thu hồi'}
              </Tag>
            )}
          </div>
          <div className="text-[11px] text-slate-500">
            {record.fleet_registered ? (
              <span className="text-emerald-600 font-medium">
                ● Đã đăng ký trên Fleet
              </span>
            ) : (
              <span className="text-slate-400">○ Chưa đăng ký Fleet</span>
            )}
          </div>
        </div>
      ),
    },
    {
      title: 'Vị trí hiện tại',
      key: 'location',
      width: 260,
      render: (_: unknown, record: RackManagementItem) => {
        const areaInfo = record.location_type
          ? AREA_LABELS[record.location_type] || {
              label: record.location_type,
              color: 'default',
            }
          : null;

        if (!record.location_id && record.is_locked) {
          return (
            <div className="flex flex-col gap-1">
              <Tag color="processing" className="w-fit m-0">
                Đang trên lưng AMR
              </Tag>
              {record.destination_location_name && (
                <span className="text-xs text-blue-600 font-medium">
                  <SwapRightOutlined className="mr-1" />
                  Đích: {record.destination_location_name}
                </span>
              )}
            </div>
          );
        }

        if (!record.location_id) {
          return <span className="text-xs text-slate-400 italic">Không có vị trí (Bãi trống)</span>;
        }

        return (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-slate-800 text-sm">
                {record.location_name || record.location_code}
              </span>
              {areaInfo && (
                <Tag color={areaInfo.color} className="m-0 text-[11px]">
                  {areaInfo.label}
                </Tag>
              )}
            </div>
            <div className="text-xs text-slate-500 font-mono">
              Node: {record.location_label || record.location_code}
            </div>
            {record.destination_location_name && (
              <div className="text-xs text-amber-600 font-medium">
                <SwapRightOutlined className="mr-1" />
                Đang điều tới: {record.destination_location_name}
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: 'Model & Số lượng',
      key: 'model',
      width: 220,
      render: (_: unknown, record: RackManagementItem) => (
        <div className="flex flex-col gap-0.5">
          {record.item_name ? (
            <>
              <span className="font-semibold text-slate-800 text-sm">
                {record.item_name}
              </span>
              <span className="text-xs text-slate-500 font-mono">
                SKU: {record.item_sku} • SL:{' '}
                <strong className="text-slate-700">{record.quantity}</strong> phôi
              </span>
            </>
          ) : (
            <span className="text-xs text-slate-400 italic">Chưa gán Model</span>
          )}
        </div>
      ),
    },
    {
      title: 'Công đoạn',
      dataIndex: 'current_stage_level',
      key: 'current_stage_level',
      width: 140,
      render: (level: number, record: RackManagementItem) => {
        if (!record.is_active || record.status === 'empty') {
          return <Tag color="default">Xe rỗng</Tag>;
        }
        if (level === 0) {
          return <Tag color="blue">Phôi thô (Lv 0)</Tag>;
        }
        return <Tag color="geekblue">Hoàn thành Lv {level}</Tag>;
      },
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 210,
      render: (_: unknown, record: RackManagementItem) => {
        if (record.is_locked) {
          return (
            <div className="flex flex-col gap-1">
              <Tag icon={<LockOutlined />} color="warning" className="w-fit m-0">
                Đang khóa bởi AMR
              </Tag>
              {record.locked_by_mission_code && (
                <span className="text-[11px] font-mono text-amber-700">
                  {record.locked_by_mission_code}
                </span>
              )}
            </div>
          );
        }
        if (record.active_request_code) {
          return (
            <div className="flex flex-col gap-1">
              <Tag icon={<ClockCircleOutlined />} color="processing" className="w-fit m-0">
                Đang xếp hàng điều xe
              </Tag>
              <span className="text-[11px] font-mono text-blue-700">
                {record.active_request_code} ({record.active_request_status})
              </span>
            </div>
          );
        }
        if (record.status === 'out_failed') {
          return (
            <Tooltip title="AMR đã hạ xe tại bãi đệm nhưng lệnh xóa xe (containerOut) trên KUKA Fleet bị lỗi. Bạn có thể bấm Xóa Rack tại đây để gửi lại lệnh xóa.">
              <Tag icon={<WarningOutlined />} color="error" className="w-fit m-0">
                Lỗi xóa trên Fleet
              </Tag>
            </Tooltip>
          );
        }
        if (!record.is_active || record.status === 'empty') {
          return (
            <Tag color="default" className="w-fit m-0">
              Đã thu hồi (Trống)
            </Tag>
          );
        }
        return (
          <Tag icon={<CheckCircleOutlined />} color="success" className="w-fit m-0">
            Sẵn sàng ({record.status})
          </Tag>
        );
      },
    },
    {
      title: 'Cập nhật lúc',
      dataIndex: 'updated_at',
      key: 'updated_at',
      width: 155,
      render: (val: string | null) =>
        val ? (
          <span className="text-xs text-slate-600">
            {new Date(val).toLocaleString('vi-VN', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              day: '2-digit',
              month: '2-digit',
            })}
          </span>
        ) : (
          <span className="text-xs text-slate-400">--</span>
        ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 340,
      fixed: 'right' as const,
      render: (_: unknown, record: RackManagementItem) => {
        const deleteDisabled = !record.can_modify;
        const deleteTooltip = record.block_reason || undefined;
        const relocateDisabled = !(record.can_relocate ?? record.can_modify);
        const relocateTooltip =
          record.relocate_block_reason || record.block_reason || undefined;

        return (
          <Space size="small" wrap>
            {!record.is_active && (
              <Button
                size="small"
                type="primary"
                icon={<AimOutlined />}
                onClick={() => openPlaceModal(record)}
              >
                Đặt vị trí
              </Button>
            )}
            {record.is_active && (
              <>
                <Tooltip title={relocateTooltip}>
                  <span>
                    <Button
                      size="small"
                      icon={<SwapRightOutlined />}
                      disabled={relocateDisabled}
                      onClick={() => openRelocateModal(record)}
                    >
                      Đổi vị trí
                    </Button>
                  </span>
                </Tooltip>
                <Tooltip title={relocateTooltip}>
                  <span>
                    <Button
                      size="small"
                      icon={<EnvironmentOutlined />}
                      disabled={relocateDisabled}
                      onClick={() => openEditLocationModal(record)}
                    >
                      Bypass
                    </Button>
                  </span>
                </Tooltip>
              </>
            )}
            <Tooltip title={deleteTooltip}>
              <span>
                <Button
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  disabled={deleteDisabled}
                  onClick={() => openDeleteModal(record)}
                >
                  Xóa Rack
                </Button>
              </span>
            </Tooltip>
          </Space>
        );
      },
    },
  ];

  return (
    <div className="space-y-6 p-4 md:p-6">
      <Hero
        title="Quản lý Container / Rack"
        subtitle="Khai báo Rack + Model (inactive), đặt vị trí/kích hoạt, đổi vị trí (containerOut → containerIn), Bypass, và thu hồi với KUKA Fleet."
      />

      {/* Thống kê nhanh */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Card className="p-3.5 border border-slate-200/80 shadow-xs">
          <div className="text-xs text-slate-500 font-medium">Tổng Rack đang hoạt động</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{stats.totalActive}</div>
        </Card>
        <Card className="p-3.5 border border-blue-200/80 bg-blue-50/30 shadow-xs">
          <div className="text-xs text-blue-600 font-medium">Tại Khu Nguyên Liệu</div>
          <div className="mt-1 text-2xl font-bold text-blue-700">{stats.rawCount}</div>
        </Card>
        <Card className="p-3.5 border border-purple-200/80 bg-purple-50/30 shadow-xs">
          <div className="text-xs text-purple-600 font-medium">Tại Máy CNC</div>
          <div className="mt-1 text-2xl font-bold text-purple-700">{stats.cncCount}</div>
        </Card>
        <Card className="p-3.5 border border-cyan-200/80 bg-cyan-50/30 shadow-xs">
          <div className="text-xs text-cyan-600 font-medium">Tại Khu Tẩy Rửa</div>
          <div className="mt-1 text-2xl font-bold text-cyan-700">{stats.washCount}</div>
        </Card>
        <Card className="p-3.5 border border-amber-200/80 bg-amber-50/30 shadow-xs">
          <div className="text-xs text-amber-600 font-medium">Đang khóa / Chờ điều xe</div>
          <div className="mt-1 text-2xl font-bold text-amber-700">{stats.lockedCount}</div>
        </Card>
      </div>

      {/* Bộ lọc & Thanh công cụ */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between mb-4">
          <div className="flex flex-wrap items-center gap-3">
            <Input
              placeholder="Tìm theo mã Rack, vị trí, Model..."
              prefix={<SearchOutlined className="text-slate-400" />}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              allowClear
              className="w-full sm:w-72"
            />
            <Select
              value={areaFilter}
              onChange={(val) => setAreaFilter(val)}
              className="w-full sm:w-52"
              options={[
                { value: 'ALL', label: 'Tất cả khu vực' },
                { value: 'RAW_MATERIAL', label: 'Khu Nguyên Liệu' },
                { value: 'CNC_SLOT', label: 'Trạm Máy CNC' },
                { value: 'WASHING_SLOT', label: 'Khu Tẩy Rửa' },
                { value: 'EMPTY_CART_BUFFER', label: 'Bãi Xe Trống' },
                { value: 'IN_TRANSIT', label: 'Đang khóa / Hàng đợi' },
              ]}
            />
            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
              <Switch
                size="small"
                checked={includeInactive}
                onChange={(checked) => setIncludeInactive(checked)}
              />
              <span>Hiển thị cả Rack đã thu hồi / rỗng</span>
            </label>
          </div>

          <Space wrap>
            <Button type="primary" icon={<PlusOutlined />} onClick={openInformModal}>
              Khai báo Rack
            </Button>
            <Button
              icon={<ReloadOutlined spin={isFetching} />}
              onClick={() => refetch()}
            >
              Làm mới
            </Button>
          </Space>
        </div>

        <Table
          rowKey="id"
          loading={isLoading}
          columns={columns}
          dataSource={filteredRacks}
          scroll={{ x: 1150 }}
          pagination={{
            pageSize: 15,
            showSizeChanger: true,
            showTotal: (total) => `Tổng ${total} Rack`,
          }}
          locale={{
            emptyText: (
              <div className="py-8 text-center text-slate-400">
                <InboxOutlined className="text-3xl mb-2 block mx-auto" />
                <span>Không có Container / Rack nào đang hoạt động</span>
              </div>
            ),
          }}
        />
      </Card>

      {/* Modal 1: Bypass (vị trí + stage + note) */}
      <Modal
        title={
          <div className="flex items-center gap-2">
            <EnvironmentOutlined className="text-brand-primary" />
            <span>
              Bypass Rack:{' '}
              <strong className="font-mono text-brand-primary">
                {editingRack?.container_code}
              </strong>
            </span>
          </div>
        }
        open={Boolean(editingRack)}
        onCancel={() => {
          setEditingRack(null);
          setUpdateErrorMsg(null);
          locationForm.resetFields();
        }}
        onOk={handleConfirmUpdateLocation}
        confirmLoading={syncBypassMutation.isPending}
        okText="Xác nhận Bypass"
        cancelText="Hủy"
        destroyOnClose
        width={640}
      >
        {editingRack && (
          <div className="space-y-4 pt-2">
            <Alert
              type="info"
              showIcon
              message="Bypass (admin)"
              description="Chọn vị trí đích thuộc route — CNC + ô rửa → điều AMR (DISPATCH_TO_WASH); còn lại → SYNC_PHYSICAL: đưa xe tới máy để gia công (stage = đầu vào S-1) + Fleet + production_record. Công nhân Báo xong theo thực tế."
            />

            {updateErrorMsg && (
              <Alert
                type="error"
                showIcon
                message="Không thể Bypass"
                description={updateErrorMsg}
              />
            )}

            <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1 border border-slate-200">
              <div>
                <span className="text-slate-500">Mã Rack:</span>{' '}
                <strong className="font-mono text-slate-900">
                  {editingRack.container_code}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Vị trí hiện tại:</span>{' '}
                <strong className="text-slate-800">
                  {editingRack.location_name ||
                    editingRack.location_code ||
                    'Chưa có vị trí (Bãi trống)'}
                </strong>
              </div>
              {editingRack.item_name && (
                <div>
                  <span className="text-slate-500">Model đang chứa:</span>{' '}
                  <strong className="text-slate-800">
                    {editingRack.item_name} ({editingRack.item_sku}) — Lv{' '}
                    {editingRack.current_stage_level}
                  </strong>
                </div>
              )}
            </div>

            <Form form={locationForm} layout="vertical">
              {!editingRack.item_id && (
                <Alert
                  type="warning"
                  showIcon
                  message="Rack chưa gắn Model — không suy được stage từ route."
                />
              )}
              {editingRack.item_id && !BypassRouteCtx && (
                <Alert
                  type="warning"
                  showIcon
                  message="Model chưa có quy trình active — chỉ có thể chọn được sau khi cấu hình route."
                />
              )}

              <Form.Item
                name="location_id"
                label="Vị trí/node đích (suy mode + stage theo route)"
                rules={[
                  { required: true, message: 'Chọn vị trí/node thuộc quy trình model' },
                ]}
                getValueProps={(value) => ({
                  value: value != null ? String(value) : undefined,
                })}
                normalize={(value) =>
                  value == null || value === '' ? undefined : Number(value)
                }
              >
                <NodeSelectWithMap
                  placeholder="Chọn node trong route hoặc mở Bản đồ..."
                  options={BypassLocationSelectOptions}
                  onOpenMap={openBypassMapPicker}
                />
              </Form.Item>

              {inferredBypassMode && (
                <div className="text-xs text-slate-500 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 -mt-2 mb-4">
                  Mode suy ra:{' '}
                  <strong className="text-brand-primary font-mono">
                    {inferredBypassMode}
                  </strong>
                  {BypassRouteCtx && (
                    <>
                      {' · '}
                      Route <strong className="font-mono">{BypassRouteCtx.routeCode}</strong>
                      {' · '}
                      CNC cuối = <strong>Lv {BypassRouteCtx.finalStage}</strong>
                    </>
                  )}
                  {derivedBypassStage != null && (
                    <>
                      {' · '}
                      Stage sẽ ghi:{' '}
                      <strong className="text-brand-primary">Lv {derivedBypassStage}</strong>
                    </>
                  )}
                  {inferredBypassMode === 'DISPATCH_TO_WASH' && (
                    <div className="mt-1 text-amber-700">
                      Rack đang ở CNC — sẽ tạo lệnh AMR sang ô rửa đã chọn (không sync Fleet tay).
                    </div>
                  )}
                </div>
              )}

              <Form.Item
                name="note"
                label="Ghi chú Bypass (bắt buộc → production_record)"
                rules={[
                  { required: true, message: 'Nhập lý do Bypass' },
                  { whitespace: true, message: 'Ghi chú không được để trống' },
                  { max: 1000, message: 'Tối đa 1000 ký tự' },
                ]}
              >
                <TextArea
                  rows={3}
                  placeholder="VD: Op quên bấm hoàn thành, đã đẩy tay từ CNC01 sang CNC02"
                  maxLength={1000}
                  showCount
                />
              </Form.Item>
            </Form>
          </div>
        )}
      </Modal>

      {/* Modal 2: Đổi vị trí Rack (containerOut cũ → containerIn mới) */}
      <Modal
        title={
          <div className="flex items-center gap-2">
            <SwapRightOutlined className="text-brand-primary" />
            <span>
              Đổi vị trí Rack:{' '}
              <strong className="font-mono">{relocatingRack?.container_code}</strong>
            </span>
          </div>
        }
        open={Boolean(relocatingRack)}
        onCancel={() => {
          setRelocatingRack(null);
          setRelocateErrorMsg(null);
          relocateForm.resetFields();
        }}
        onOk={handleConfirmRelocate}
        confirmLoading={relocateMutation.isPending}
        okText="Xác nhận đổi vị trí"
        cancelText="Hủy"
        destroyOnClose
        width={640}
      >
        {relocatingRack && (
          <div className="space-y-4 pt-2">
            <Alert
              type="info"
              showIcon
              message="Đồng bộ vị trí với KUKA Fleet (containerOut → containerIn)"
              description={
                <span>
                  Hệ thống gỡ Rack khỏi vị trí cũ bằng{' '}
                  <code className="font-mono font-semibold">/amr/containerOut</code>, rồi đặt
                  vào vị trí mới bằng{' '}
                  <code className="font-mono font-semibold">/amr/containerIn</code>. Không đổi
                  công đoạn (stage) — nếu cần sửa stage hãy dùng <strong>Bypass</strong>.
                </span>
              }
            />

            {relocateErrorMsg && (
              <Alert
                type="error"
                showIcon
                message="Không thể đổi vị trí — KUKA Fleet hoặc WMS báo lỗi"
                description={relocateErrorMsg}
              />
            )}

            <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1.5 border border-slate-200">
              <div>
                <span className="text-slate-500">Mã Rack:</span>{' '}
                <strong className="font-mono text-slate-900">
                  {relocatingRack.container_code}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Vị trí hiện tại:</span>{' '}
                <strong className="text-slate-800">
                  {relocatingRack.location_name ||
                    relocatingRack.location_code ||
                    'Không có'}
                </strong>
                {relocatingRack.location_label && (
                  <span className="text-slate-500 font-mono">
                    {' '}
                    ({relocatingRack.location_label})
                  </span>
                )}
              </div>
              {relocatingRack.item_name && (
                <div>
                  <span className="text-slate-500">Model &amp; Công đoạn:</span>{' '}
                  <strong className="text-slate-800">
                    {relocatingRack.item_name} ({relocatingRack.item_sku}) — Lv{' '}
                    {relocatingRack.current_stage_level}
                  </strong>
                </div>
              )}
            </div>

            <Form form={relocateForm} layout="vertical">
              <Form.Item
                name="location_id"
                label="Vị trí mới (theo quy trình &amp; stage hiện tại)"
                rules={[{ required: true, message: 'Chọn vị trí mới' }]}
                getValueProps={(value) => ({
                  value: value != null ? String(value) : undefined,
                })}
                normalize={(value) =>
                  value == null || value === '' ? undefined : Number(value)
                }
              >
                <NodeSelectWithMap
                  placeholder="Chọn vị trí hợp lệ hoặc mở Bản đồ..."
                  options={relocateLocationSelectOptions}
                  onOpenMap={openRelocateMapPicker}
                />
              </Form.Item>
            </Form>

            {(relocatingRack.allowed_location_ids || []).length === 0 && (
              <Alert
                type="warning"
                showIcon
                message="Không có vị trí hợp lệ"
                description="BE không trả allowed_location_ids — kiểm tra route của model và stage hiện tại của Rack."
              />
            )}
          </div>
        )}
      </Modal>

      {/* Modal: Khai báo Rack (inform) */}
      <Modal
        title={
          <div className="flex items-center gap-2">
            <PlusOutlined className="text-brand-primary" />
            <span>Khai báo Rack + Model (chưa gắn vị trí)</span>
          </div>
        }
        open={informOpen}
        onCancel={() => {
          setInformOpen(false);
          setInformErrorMsg(null);
          informForm.resetFields();
        }}
        onOk={handleConfirmInform}
        confirmLoading={informMutation.isPending}
        okText="Khai báo"
        cancelText="Hủy"
        destroyOnClose
        width={520}
      >
        <div className="space-y-4 pt-2">
          <Alert
            type="info"
            showIcon
            message="Khai báo trên WMS"
            description="Tạo Rack inactive, location_id = null, chưa đăng ký Fleet. Quantity lấy mặc định theo Model. Bật 'Hiển thị Rack đã thu hồi' để thấy rack vừa tạo."
          />
          {informErrorMsg && (
            <Alert type="error" showIcon message="Không thể khai báo" description={informErrorMsg} />
          )}
          <Form form={informForm} layout="vertical">
            <Form.Item
              name="container_code"
              label="Mã Rack (QR / container_code)"
              rules={[{ required: true, message: 'Nhập mã Rack' }]}
            >
              <Input placeholder="VD: RACK-001" allowClear />
            </Form.Item>
            <Form.Item
              name="item_id"
              label="SKU / Model"
              rules={[{ required: true, message: 'Chọn Model (SKU)' }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="Chọn SKU"
                options={skuSelectOptions}
              />
            </Form.Item>
          </Form>
        </div>
      </Modal>

      {/* Modal: Đặt vị trí (inactive only) */}
      <Modal
        title={
          <div className="flex items-center gap-2">
            <AimOutlined className="text-brand-primary" />
            <span>
              Đặt vị trí Rack:{' '}
              <strong className="font-mono text-brand-primary">
                {placingRack?.container_code}
              </strong>
            </span>
          </div>
        }
        open={Boolean(placingRack)}
        onCancel={() => {
          setPlacingRack(null);
          setPlaceErrorMsg(null);
          placeForm.resetFields();
        }}
        onOk={handleConfirmPlace}
        confirmLoading={placeMutation.isPending}
        okText="Xác nhận đặt vị trí"
        cancelText="Hủy"
        destroyOnClose
        width={640}
      >
        {placingRack && (
          <div className="space-y-4 pt-2">
            <Alert
              type="info"
              showIcon
              message="Đặt vị trí / kích hoạt Rack inactive"
              description="Không kiểm tra stage/route. Tick Fleet chỉ khi đã có (hoặc vừa chọn) vị trí — hệ thống gọi containerIn."
            />
            {placeErrorMsg && (
              <Alert type="error" showIcon message="Không thể đặt vị trí" description={placeErrorMsg} />
            )}
            <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1.5 border border-slate-200">
              <div>
                <span className="text-slate-500">Mã Rack:</span>{' '}
                <strong className="font-mono">{placingRack.container_code}</strong>
              </div>
              <div>
                <span className="text-slate-500">Vị trí hiện có:</span>{' '}
                <strong>
                  {placingRack.location_name ||
                    placingRack.location_code ||
                    (placingRack.location_id
                      ? `ID=${placingRack.location_id}`
                      : 'Chưa có')}
                </strong>
              </div>
            </div>
            <Form form={placeForm} layout="vertical">
              <Form.Item
                name="item_id"
                label="SKU / Model"
                rules={[{ required: true, message: 'Chọn Model (SKU)' }]}
              >
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="Chọn SKU"
                  options={skuSelectOptions}
                />
              </Form.Item>
              {placingRack.location_id == null ? (
                <Form.Item
                  name="location_id"
                  label="Vị trí đặt Rack (mọi khu vực)"
                  rules={[{ required: true, message: 'Chọn vị trí' }]}
                  getValueProps={(value) => ({
                    value: value != null ? String(value) : undefined,
                  })}
                  normalize={(value) =>
                    value == null || value === '' ? undefined : Number(value)
                  }
                >
                  <NodeSelectWithMap
                    placeholder="Chọn vị trí hoặc mở Bản đồ..."
                    options={placeLocationSelectOptions}
                    onOpenMap={openPlaceMapPicker}
                  />
                </Form.Item>
              ) : (
                <Alert
                  type="warning"
                  showIcon
                  message="Rack inactive đã có vị trí — ẩn chọn location_id"
                  description="Chỉ cập nhật Model / is_active / fleet_registered."
                />
              )}
              <Form.Item
                name="is_active"
                label="Kích hoạt (is_active)"
                valuePropName="checked"
              >
                <Switch checkedChildren="Active" unCheckedChildren="Inactive" />
              </Form.Item>
              <Form.Item
                name="fleet_registered"
                label="Đăng ký Fleet (containerIn)"
                valuePropName="checked"
              >
                <Switch checkedChildren="Fleet ON" unCheckedChildren="Fleet OFF" />
              </Form.Item>
            </Form>
          </div>
        )}
      </Modal>

      {/* Modal 3: Xóa / Thu hồi Rack (giống API xóa ở bãi xe trống containerOut) */}
      <Modal
        title={
          <div className="flex items-center gap-2 text-red-600">
            <ExclamationCircleOutlined />
            <span>
              Xác nhận xóa / thu hồi Rack:{' '}
              <strong className="font-mono">{deletingRack?.container_code}</strong>
            </span>
          </div>
        }
        open={Boolean(deletingRack)}
        onCancel={() => {
          setDeletingRack(null);
          setDeleteErrorMsg(null);
        }}
        onOk={() => {
          if (!deletingRack) return;
          setDeleteErrorMsg(null);
          removeMutation.mutate(deletingRack.id);
        }}
        confirmLoading={removeMutation.isPending}
        okText="Xác nhận xóa Rack"
        okButtonProps={{ danger: true }}
        cancelText="Hủy"
        destroyOnClose
      >
        {deletingRack && (
          <div className="space-y-4 pt-2">
            <Alert
              type="warning"
              showIcon
              message="Đồng bộ xóa với KUKA Fleet (containerQuery → containerOut)"
              description={
                <span>
                  Hệ thống sẽ truy vấn{' '}
                  <code className="font-mono font-semibold">/amr/containerQuery</code> theo mã
                  Rack. Nếu Fleet không còn container → thu hồi ngay trên WMS. Nếu còn và không
                  đang được AMR mang → gọi{' '}
                  <code className="font-mono font-semibold">/amr/containerOut</code> rồi mới giải
                  phóng vị trí{' '}
                  <strong>
                    {deletingRack.location_name ||
                      deletingRack.location_code ||
                      'hiện tại'}
                  </strong>
                  . Query/Out lỗi hoặc xe đang trên AMR → WMS giữ nguyên.
                </span>
              }
            />

            {deleteErrorMsg && (
              <Alert
                type="error"
                showIcon
                message="Không thể xóa Rack — KUKA Fleet báo lỗi"
                description={deleteErrorMsg}
              />
            )}

            <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1.5 border border-slate-200">
              <div>
                <span className="text-slate-500">Mã Rack:</span>{' '}
                <strong className="font-mono text-slate-900">
                  {deletingRack.container_code}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Vị trí đang đỗ:</span>{' '}
                <strong className="text-slate-800">
                  {deletingRack.location_name ||
                    deletingRack.location_code ||
                    'Không có'}
                </strong>
                {deletingRack.location_label && (
                  <span className="text-slate-500 font-mono">
                    {' '}
                    ({deletingRack.location_label})
                  </span>
                )}
              </div>
              {deletingRack.item_name && (
                <div>
                  <span className="text-slate-500">Model &amp; Công đoạn:</span>{' '}
                  <strong className="text-slate-800">
                    {deletingRack.item_name} ({deletingRack.item_sku}) — Lv{' '}
                    {deletingRack.current_stage_level}
                  </strong>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <MapNodePickerModal
        open={mapPicker.open}
        onClose={closeMapPicker}
        title={mapPicker.title}
        isOverview={mapPicker.isOverview}
        currentSelectedNodeLabel={mapPicker.currentSelectedNodeLabel}
        availableNodes={availableNodes}
        assignedNodesMap={assignedNodesMap}
        currentLocationId={mapPicker.currentLocationId}
        selectedInForm={mapPicker.selectedInForm}
        onSelectNode={mapPicker.onSelect}
      />
    </div>
  );
}
