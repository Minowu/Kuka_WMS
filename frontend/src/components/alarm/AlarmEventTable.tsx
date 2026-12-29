import { useState } from "react";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import { Card, Table } from "@/components/ui";
import { useAlarmEvents } from "@/hooks/useAlarmEvents";
import type { AlarmEvent } from "@/types/alarm";

const PAGE_SIZE = 20;

const TABLE_CLASS =
  "[&_.ant-table-thead_th]:!bg-slate-50 [&_.ant-table-thead_th]:!text-slate-600 [&_.ant-table-thead_th]:!font-semibold [&_.ant-table-thead_th]:!text-base [&_.ant-table-tbody_td]:!text-base [&_.ant-table-thead_th]:!py-3 [&_.ant-table-tbody_td]:!py-3 [&_.ant-table-row]:hover:bg-slate-50/50 [&_.ant-table-cell]:!text-center";

const COLUMNS: ColumnsType<AlarmEvent> = [
  { title: "ID", dataIndex: "id", key: "id", width: 90 },
  { title: "Robot ID", dataIndex: "robot_id", key: "robot_id", width: 120 },
  { title: "Messages", dataIndex: "error_message", key: "error_message" },
  {
    title: "Solutions",
    dataIndex: "solution",
    key: "solution",
    render: (value: string | null) => value || "—",
  },
  {
    title: "Time",
    dataIndex: "occurred_at",
    key: "occurred_at",
    width: 200,
    render: (value: string) => dayjs(value).format("DD/MM/YYYY HH:mm:ss"),
  },
];

export default function AlarmEventTable() {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useAlarmEvents({ page, page_size: PAGE_SIZE });

  return (
    <Card>
      <Table
        rowKey="id"
        className={TABLE_CLASS}
        columns={COLUMNS}
        dataSource={data?.items ?? []}
        loading={isLoading}
        pagination={{
          current: page,
          pageSize: PAGE_SIZE,
          total: data?.total ?? 0,
          showSizeChanger: false,
          onChange: setPage,
        }}
      />
    </Card>
  );
}
