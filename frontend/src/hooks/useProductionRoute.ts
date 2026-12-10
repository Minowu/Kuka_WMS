import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  activateProductionRouteApi,
  createProductionRouteApi,
  deleteProductionRouteApi,
  getAvailableMachinesApi,
  getProductionRouteDetailApi,
  getProductionRoutesApi,
  updateProductionRouteApi,
} from '@/api/productionRoute';
import type {
  ProductionRoute,
  ProductionRouteCreate,
  ProductionRouteUpdate,
} from '@/types/productionRoute';
import {
  buildCloneLabel,
  formatCloneDate,
  nextCloneVersion,
} from '@/utils/cloneProductionRouteLabel';

export const useProductionRoutes = (params?: {
  item_id?: number;
  is_active?: boolean;
}) => {
  return useQuery({
    queryKey: ['production_routes', params?.item_id, params?.is_active],
    queryFn: () => getProductionRoutesApi(params),
  });
};

export const useProductionRouteDetail = (routeId?: number) => {
  return useQuery({
    queryKey: ['production_route_detail', routeId],
    queryFn: () => getProductionRouteDetailApi(routeId!),
    enabled: !!routeId,
  });
};

export const useAvailableMachines = () => {
  return useQuery({
    queryKey: ['production_machines'],
    queryFn: () => getAvailableMachinesApi(),
    staleTime: 60 * 1000,
  });
};

export const useCreateProductionRoute = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: ProductionRouteCreate) =>
      createProductionRouteApi(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['production_routes'] });
    },
  });
};

export const useCloneProductionRoute = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      routeId,
      existingRouteCodes,
    }: {
      routeId: number;
      existingRouteCodes: string[];
    }): Promise<ProductionRoute> => {
      const source = await getProductionRouteDetailApi(routeId);
      if (!source.steps?.length) {
        throw new Error('Quy trình nguồn không có bước công đoạn để clone.');
      }

      const dateLabel = formatCloneDate();
      const idx = nextCloneVersion(
        source.version,
        existingRouteCodes,
        source.route_code,
        dateLabel,
      );

      const payload: ProductionRouteCreate = {
        route_code: buildCloneLabel(source.route_code, idx, dateLabel, 50).toUpperCase(),
        route_name: buildCloneLabel(source.route_name, idx, dateLabel, 100),
        item_id: source.item_id,
        version: idx,
        is_active: false,
        steps: source.steps.map((step, stepIndex) => ({
          step_number: step.step_number || stepIndex + 1,
          stage_level: step.stage_level || step.step_number || stepIndex + 1,
          step_name: step.step_name,
          allowed_machines: step.allowed_machines || [],
          is_final_cnc_step: step.is_final_cnc_step,
        })),
      };

      return createProductionRouteApi(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['production_routes'] });
    },
  });
};

export const useUpdateProductionRoute = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      routeId,
      payload,
    }: {
      routeId: number;
      payload: ProductionRouteUpdate;
    }) => updateProductionRouteApi(routeId, payload),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['production_routes'] });
      queryClient.invalidateQueries({
        queryKey: ['production_route_detail', variables.routeId],
      });
    },
  });
};

export const useActivateProductionRoute = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (routeId: number) => activateProductionRouteApi(routeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['production_routes'] });
    },
  });
};

export const useDeleteProductionRoute = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (routeId: number) => deleteProductionRouteApi(routeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['production_routes'] });
    },
  });
};
