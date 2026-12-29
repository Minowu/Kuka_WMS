from app.modules.alarm.alarm_schema import AlarmRobot, AlarmStateResponse

NON_FAULT_STATUSES = frozenset({"IDLE", "PARKING", "CHARGING", "EXECUTING", "OFFLINE"})


def is_robot_fault(robot: AlarmRobot) -> bool:
    return robot.status not in NON_FAULT_STATUSES


class AlarmTracker:
    def __init__(self) -> None:
        self._fault_counts: dict[str, int] = {}
        self._recorded_ids: set[str] = set()

    def reset(self) -> None:
        self._fault_counts.clear()
        self._recorded_ids.clear()

    def count_poll(self, state: AlarmStateResponse) -> None:
        if not state.alarm_enabled or not state.monitor_ok:
            self.reset()
            return
        self._fault_counts = {
            robot.id: self._fault_counts.get(robot.id, 0) + 1
            for robot in state.robots
            if is_robot_fault(robot)
        }
        self._recorded_ids &= self._fault_counts.keys()

    def confirmed_robots(self, state: AlarmStateResponse) -> list[AlarmRobot]:
        return [
            robot
            for robot in state.robots
            if self._fault_counts.get(robot.id, 0) >= state.confirm_polls
        ]

    def unrecorded_robots(self, robots: list[AlarmRobot]) -> list[AlarmRobot]:
        return [robot for robot in robots if robot.id not in self._recorded_ids]

    def mark_recorded(self, robots: list[AlarmRobot]) -> None:
        self._recorded_ids.update(robot.id for robot in robots)
