"""3D software flight engine for the drone.

A point-mass kinematic model integrated in a local east/north/up frame (metres, origin at the launch point).
Velocity changes are limited by a maximum acceleration, climb and descent rates, ground speed and yaw rate, and the
vehicle brakes so that it can stop at a waypoint. All values in the log are computed from those dynamics; nothing
is scripted per scenario. No aircraft is involved, so the data stays labelled as software-simulated."""
import math
from dataclasses import dataclass, field


class MissionRefused(Exception):
    """The requested mission cannot be flown (maps to a failed dispatch with this reason)."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class Limits:
    max_speed: float = 15.0  # m/s ground speed
    max_accel: float = 3.0  # m/s^2
    max_climb: float = 3.0  # m/s
    max_descent: float = 2.0  # m/s
    max_yaw_rate: float = 90.0  # deg/s
    vertical_accel: float = 1.5  # m/s^2 used for braking on the vertical axis
    min_clearance_m: float = 10.0  # no horizontal travel below this altitude (unless landing at the same spot)


@dataclass(frozen=True)
class Waypoint:
    x: float
    y: float
    z: float
    speed: float
    phase: str
    stop: bool = True  # False: fly through without braking


@dataclass
class State:
    t: float = 0.0
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0
    vx: float = 0.0
    vy: float = 0.0
    vz: float = 0.0
    heading: float = 0.0  # degrees clockwise from north

    @property
    def ground_speed(self) -> float:
        return math.hypot(self.vx, self.vy)


@dataclass
class Sample:
    phase: str
    t: float
    x: float
    y: float
    z: float
    ground_speed: float
    climb_rate: float
    heading: float
    camera_yaw: float  # bearing of the camera optical axis, degrees clockwise from north
    camera_pitch: float  # degrees below the horizon


@dataclass
class FlightLog:
    telemetry: dict[str, list[Sample]] = field(default_factory=dict)  # stored/streamed points per phase
    camera: list[Sample] = field(default_factory=list)  # on-station samples used to render camera frames
    duration_s: float = 0.0
    distance_m: float = 0.0
    max_altitude_m: float = 0.0


def bearing_deg(dx: float, dy: float) -> float:
    return (math.degrees(math.atan2(dx, dy)) + 360.0) % 360.0


def _angle_diff(target: float, current: float) -> float:
    return (target - current + 180.0) % 360.0 - 180.0


def step(s: State, wp: Waypoint, lim: Limits, dt: float) -> None:
    dx, dy, dz = wp.x - s.x, wp.y - s.y, wp.z - s.z
    dist = math.hypot(dx, dy)
    # Horizontal: head for the waypoint at the commanded speed, braking to stop where required.
    cap = min(wp.speed, lim.max_speed)
    if wp.stop:
        cap = min(cap, math.sqrt(2.0 * lim.max_accel * max(dist - 0.5, 0.0)))
    if not wp.stop and dist < 3.0 and abs(dz) > 3.0:
        cap = 0.0  # over the waypoint but not yet at its altitude: hold position while the vertical axis catches up
    climbing_first = s.z < min(wp.z, lim.min_clearance_m) - 0.5 and dist > 1.0
    want_h = 0.0 if climbing_first else cap
    dvx_t = dx / dist * want_h if dist > 1e-6 else 0.0
    dvy_t = dy / dist * want_h if dist > 1e-6 else 0.0
    # Vertical: climb/descend with a braking profile.
    vz_cap = lim.max_climb if dz > 0 else lim.max_descent
    vz_t = math.copysign(min(vz_cap, math.sqrt(2.0 * lim.vertical_accel * abs(dz))), dz)
    # Limit the velocity change per step (3D acceleration bound).
    ax, ay, az = dvx_t - s.vx, dvy_t - s.vy, vz_t - s.vz
    mag = math.sqrt(ax * ax + ay * ay + az * az)
    limit = lim.max_accel * dt
    if mag > limit:
        k = limit / mag
        ax, ay, az = ax * k, ay * k, az * k
    s.vx, s.vy, s.vz = s.vx + ax, s.vy + ay, s.vz + az
    s.x += s.vx * dt
    s.y += s.vy * dt
    s.z = max(0.0, s.z + s.vz * dt)
    if s.z == 0.0 and s.vz < 0:
        s.vz = 0.0
    # Yaw towards the direction of travel, limited by the yaw rate.
    if s.ground_speed > 0.5:
        err = _angle_diff(bearing_deg(s.vx, s.vy), s.heading)
        s.heading = (s.heading + max(-lim.max_yaw_rate * dt, min(lim.max_yaw_rate * dt, err))) % 360.0
    s.t += dt


def _reached(s: State, wp: Waypoint) -> bool:
    d = math.hypot(wp.x - s.x, wp.y - s.y)
    if not wp.stop:
        return d <= 3.0 and abs(wp.z - s.z) <= 3.0
    return d <= 1.5 and abs(wp.z - s.z) <= 0.5 and s.ground_speed < 1.0 and abs(s.vz) < 0.5


def plan(target_en: tuple[float, float], cruise_alt: float, station_alt: float, orbit_r: float, orbit_speed: float = 5.0,
         orbit_points: int = 12) -> list[Waypoint]:
    """Waypoints per phase for a launch at (0, 0): climb, transit to the orbit entry point, one orbit, return, land."""
    tx, ty = target_en
    dist = math.hypot(tx, ty)
    ux, uy = (-tx / dist, -ty / dist) if dist > 1e-6 else (0.0, -1.0)  # from the target back towards home
    a0 = math.atan2(uy, ux)
    wps = [Waypoint(0.0, 0.0, cruise_alt, 3.0, "takeoff")]
    entry = (tx + orbit_r * ux, ty + orbit_r * uy)
    wps.append(Waypoint(entry[0], entry[1], station_alt, 15.0, "en_route"))
    # Counter-clockwise orbit starting at the entry point; the camera keeps the target in view.
    for i in range(1, orbit_points + 1):
        a = a0 + 2.0 * math.pi * i / orbit_points
        wps.append(Waypoint(tx + orbit_r * math.cos(a), ty + orbit_r * math.sin(a), station_alt, orbit_speed, "on_station", stop=False))
    wps.append(Waypoint(0.0, 0.0, cruise_alt, 15.0, "returning"))
    wps.append(Waypoint(0.0, 0.0, 0.0, 3.0, "returning"))
    return wps


def fly(target_en: tuple[float, float], *, limits: Limits, cruise_alt: float, station_alt: float, orbit_r: float,
        telemetry_period_s: float, max_range_m: float, camera_period_s: float = 2.0, dt: float = 0.1,
        max_time_s: float = 7200.0) -> FlightLog:
    if math.hypot(*target_en) > max_range_m:
        raise MissionRefused("target_out_of_range")
    if not (0 < station_alt <= cruise_alt) or orbit_r <= 0:
        raise MissionRefused("invalid_flight_parameters")
    wps = plan(target_en, cruise_alt, station_alt, orbit_r)
    s = State()
    log = FlightLog(telemetry={p: [] for p in ("takeoff", "en_route", "on_station", "returning", "completed")})
    last_tel = {p: -1e9 for p in log.telemetry}
    last_cam = -1e9
    prev = (s.x, s.y, s.z)

    def sample(phase: str) -> Sample:
        dist = math.hypot(target_en[0] - s.x, target_en[1] - s.y)
        yaw = bearing_deg(target_en[0] - s.x, target_en[1] - s.y) if dist > 1e-6 else s.heading
        pitch = math.degrees(math.atan2(s.z, dist)) if dist > 1e-6 else 90.0
        return Sample(phase, round(s.t, 2), s.x, s.y, s.z, s.ground_speed, s.vz, s.heading, yaw, pitch)

    for wp in wps:
        while not _reached(s, wp):
            if s.t > max_time_s:
                raise MissionRefused("flight_time_exceeded")
            step(s, wp, limits, dt)
            log.distance_m += math.dist(prev, (s.x, s.y, s.z))
            prev = (s.x, s.y, s.z)
            log.max_altitude_m = max(log.max_altitude_m, s.z)
            if s.t - last_tel[wp.phase] >= telemetry_period_s:
                log.telemetry[wp.phase].append(sample(wp.phase))
                last_tel[wp.phase] = s.t
            if wp.phase == "on_station" and s.t - last_cam >= camera_period_s:
                log.camera.append(sample("on_station"))
                last_cam = s.t
        log.telemetry[wp.phase].append(sample(wp.phase))  # waypoint reached
    s.z, s.vx, s.vy, s.vz = 0.0, 0.0, 0.0, 0.0  # touchdown: the last 0.5 m of the descent is absorbed by the landing gear
    log.telemetry["completed"].append(sample("completed"))
    log.duration_s = s.t
    return log
