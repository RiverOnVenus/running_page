import asyncio
import importlib
from datetime import timedelta
from pathlib import Path

import pytest

FLOOR_CLIMBING_GPX = """<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">
  <extensions>
    <distance>0.0</distance>
    <average_hr>129.0</average_hr>
    <average_speed>0.0</average_speed>
    <start_time>2026-03-24T02:01:50+00:00</start_time>
    <end_time>2026-03-24T02:02:35.410000+00:00</end_time>
    <moving_time>0.0</moving_time>
    <elapsed_time>45.41</elapsed_time>
  </extensions>
  <metadata>
    <time>2026-03-24T02:01:50.000Z</time>
  </metadata>
  <trk>
    <name>爬楼</name>
    <type>floor_climbing</type>
    <trkseg/>
  </trk>
</gpx>
"""

HIIT_GPX = FLOOR_CLIMBING_GPX.replace(
    "<type>floor_climbing</type>", "<type>hiit</type>"
)

FLOOR_CLIMBING_GPX_WITH_FLOORS = FLOOR_CLIMBING_GPX.replace(
    "<elapsed_time>45.41</elapsed_time>",
    "<elapsed_time>45.41</elapsed_time>\n    <floors_climbed>12.0</floors_climbed>",
)


@pytest.fixture
def generator(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).parent / "run_page"))
    monkeypatch.delenv("GENERATE_INDOOR_ROUTES", raising=False)
    return importlib.import_module("generator")


def test_sync_floor_climbing_gpx_without_distance(generator, monkeypatch, tmp_path):
    gpx_dir = tmp_path / "GPX_OUT"
    gpx_dir.mkdir()
    (gpx_dir / "22278243578.gpx").write_text(FLOOR_CLIMBING_GPX, encoding="utf-8")
    (gpx_dir / "22100622272.gpx").write_text(HIIT_GPX, encoding="utf-8")
    monkeypatch.setattr(generator, "save_synced_data_file_list", lambda files: None)
    track_loader = importlib.import_module("gpxtrackposter.track_loader")
    monkeypatch.setattr(track_loader, "load_synced_file_list", list)

    app = generator.Generator(tmp_path / "activities.db")
    try:
        app.sync_from_data_dir(str(gpx_dir), file_suffix="gpx")
        activities = app.load()
    finally:
        app.session.close()
        app.session.bind.dispose()

    assert len(activities) == 1
    activity = activities[0]
    assert activity["type"] == "floor_climbing"
    assert activity["name"] == "爬楼"
    assert activity["distance"] == 0
    assert activity["average_heartrate"] == 129
    assert activity["summary_polyline"] is None
    assert timedelta(seconds=45) < _parse_moving_time(activity["moving_time"])


def test_sync_floor_climbing_gpx_reads_floors(generator, monkeypatch, tmp_path):
    gpx_dir = tmp_path / "GPX_OUT"
    gpx_dir.mkdir()
    (gpx_dir / "22278243578.gpx").write_text(
        FLOOR_CLIMBING_GPX_WITH_FLOORS, encoding="utf-8"
    )
    monkeypatch.setattr(generator, "save_synced_data_file_list", lambda files: None)
    track_loader = importlib.import_module("gpxtrackposter.track_loader")
    monkeypatch.setattr(track_loader, "load_synced_file_list", list)

    app = generator.Generator(tmp_path / "activities.db")
    try:
        app.sync_from_data_dir(str(gpx_dir), file_suffix="gpx")
        activities = app.load()
    finally:
        app.session.close()
        app.session.bind.dispose()

    assert len(activities) == 1
    assert activities[0]["floors_climbed"] == 12.0


def test_garmin_refresh_floors_backfills_existing_gpx(generator, tmp_path):
    gpx_dir = tmp_path / "GPX_OUT"
    gpx_dir.mkdir()
    gpx_path = gpx_dir / "22278243578.gpx"
    gpx_path.write_text(FLOOR_CLIMBING_GPX, encoding="utf-8")
    garmin_sync = importlib.import_module("garmin_sync")

    class FakeClient:
        async def get_activity_summary(self, activity_id):
            assert activity_id == "22278243578"
            return {"summaryDTO": {"floorsClimbed": 18}}

    updated = asyncio.run(
        garmin_sync.refresh_floor_climbing_gpx(FakeClient(), str(gpx_dir))
    )
    assert updated == ["22278243578.gpx"]
    assert "<floors_climbed>18</floors_climbed>" in gpx_path.read_text(encoding="utf-8")

    updated_again = asyncio.run(
        garmin_sync.refresh_floor_climbing_gpx(FakeClient(), str(gpx_dir))
    )
    assert updated_again == []
    assert (
        garmin_sync.get_summary_floors({"summaryDTO": {"floorsClimbed": 18.5}}) == 18.5
    )


def _streak_activities(generator, tmp_path, rows):
    app = generator.Generator(tmp_path / "activities.db")
    try:
        for run_id, activity_type, date, floors in rows:
            is_run = activity_type == "Run"
            seconds = 1500 if is_run else 45
            app.session.add(
                generator.Activity(
                    run_id=run_id,
                    name=activity_type,
                    distance=5000 if is_run else 0,
                    moving_time=timedelta(seconds=seconds),
                    elapsed_time=timedelta(seconds=seconds),
                    type=activity_type,
                    subtype="",
                    start_date=date,
                    start_date_local=date,
                    location_country="",
                    summary_polyline="",
                    average_heartrate=120,
                    average_speed=3.0 if is_run else 0.0,
                    elevation_gain=0.0,
                    floors_climbed=floors,
                )
            )
        app.session.commit()
        activities = app.load()
    finally:
        app.session.close()
        app.session.bind.dispose()
    return {activity["run_id"]: activity for activity in activities}


def test_streak_includes_floor_climbing_with_floors(generator, tmp_path):
    by_id = _streak_activities(
        generator,
        tmp_path,
        [
            (1, "Run", "2026-03-23 10:00:00", None),
            (2, "floor_climbing", "2026-03-24 10:00:00", 13.0),
            (3, "floor_climbing", "2026-03-24 18:00:00", 12.0),
            (4, "Run", "2026-03-25 10:00:00", None),
        ],
    )

    assert by_id[1]["streak"] == 1
    assert by_id[2]["streak"] == 2
    assert by_id[3]["streak"] == 2
    assert by_id[4]["streak"] == 3


def test_streak_excludes_floor_climbing_without_floors(generator, tmp_path):
    by_id = _streak_activities(
        generator,
        tmp_path,
        [
            (1, "Run", "2026-03-23 10:00:00", None),
            (2, "floor_climbing", "2026-03-24 10:00:00", None),
            (3, "Run", "2026-03-25 10:00:00", None),
        ],
    )

    assert by_id[1]["streak"] == 1
    assert by_id[2]["streak"] == 0
    assert by_id[3]["streak"] == 1


def _parse_moving_time(value):
    hours, minutes, seconds = value.split(":")
    return timedelta(hours=int(hours), minutes=int(minutes), seconds=float(seconds))
