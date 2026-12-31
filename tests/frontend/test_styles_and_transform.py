from __future__ import annotations

from src.web.weather_report_transform import (
    reports_to_rain_rows,
    reports_to_snow_rows,
    reports_to_sun_rows,
    reports_to_temp_rows,
)
from src.web.weather_table_styles import rain_color, render_measure_cell, snow_color, temp_color, to_float


def test_to_float_and_color_functions():
    assert to_float(" 2.5 ") == 2.5
    assert to_float("") is None
    assert to_float("bad") is None

    assert snow_color(None) == ""
    assert snow_color(0) == "background:var(--heat-surface);"
    assert snow_color(20) == "background:var(--heat-snow-heavy);"
    assert snow_color(5) == "background:color-mix(in srgb, var(--heat-surface), var(--heat-snow) 33.3333%);"

    assert temp_color(None) == ""
    assert temp_color(-20) == "background:var(--heat-cold);"
    assert temp_color(-5) == "background:color-mix(in srgb, var(--heat-cold), var(--heat-freezing) 50%);"
    assert temp_color(4) == "background:var(--heat-surface);"
    assert temp_color(5) == "background:color-mix(in srgb, var(--heat-surface), var(--heat-warm) 6.25%);"
    assert temp_color(20) == "background:var(--heat-warm);"
    assert temp_color(21) == "background:var(--heat-hot);"

    assert rain_color(None) == ""
    assert rain_color(0) == "background:var(--heat-surface);"
    assert rain_color(1.5) == "background:color-mix(in srgb, var(--heat-surface), var(--heat-rain) 19.7368%);"
    assert rain_color(7.6) == "background:var(--heat-rain);"
    assert rain_color(20) == "background:var(--heat-rain);"


def test_render_measure_cell():
    td = render_measure_cell("1.5", kind="snow", style="background:#fff;", klass="x")
    assert "data-kind='snow'" in td
    assert "data-metric-value='1.500000'" in td
    assert "class='x'" in td
    assert "style='background:#fff;'" in td

    td2 = render_measure_cell("<x>", kind="rain")
    assert "&lt;x&gt;" in td2
    assert "data-kind" not in td2


def test_report_transforms():
    reports = [
        {
            "query": "Snowbird, UT",
            "display_name": "Snowbird, Utah",
            "matched_name": "Snowbird",
            "country": "US",
            "region": "west",
            "admin1": "UT",
            "pass_types": ["ikon", "indy"],
            "resort_id": "snowbird-ut",
            "default_resort": True,
            "ljcc_favorite": True,
            "week1_total_snowfall_cm": 12.34,
            "week2_total_snowfall_cm": 3.21,
            "week1_total_rain_mm": 2.2,
            "week2_total_rain_mm": 1.1,
            "daily": [
                {
                    "date": "2026-03-04",
                    "snowfall_cm": 1.0,
                    "rain_mm": 0.0,
                    "temperature_max_c": -1,
                    "temperature_min_c": -5,
                },
                {
                    "date": "2026-03-05",
                    "snowfall_cm": None,
                    "rain_mm": 0.5,
                    "temperature_max_c": 2,
                    "temperature_min_c": -2,
                    "sunrise_local_hhmm": "07:00",
                    "sunset_local_hhmm": "18:23",
                },
            ],
        }
    ]
    snow_rows = reports_to_snow_rows(reports)
    rain_rows = reports_to_rain_rows(reports)
    sun_rows = reports_to_sun_rows(reports)
    temp_rows = reports_to_temp_rows(reports)

    assert snow_rows[0]["query"] == "Snowbird, Utah"
    assert snow_rows[0]["week1_total_cm"] == "12.3"
    assert snow_rows[0]["day_1_cm"] == "1.0"
    assert snow_rows[0]["day_2_cm"] == ""
    assert snow_rows[0]["label_day_1"] == "03-04 Wed"
    assert snow_rows[0]["label_day_2"] == "03-05 Thu"
    assert snow_rows[0]["filter_pass_types"] == "ikon,indy"
    assert snow_rows[0]["filter_region"] == "west"
    assert snow_rows[0]["filter_country"] == "US"
    assert snow_rows[0]["filter_state"] == "UT"
    assert snow_rows[0]["resort_id"] == "snowbird-ut"
    assert snow_rows[0]["default_resort"] == "1"
    assert snow_rows[0]["ljcc_favorite"] == "1"

    assert rain_rows[0]["week1_total_rain_mm"] == "2.2"
    assert rain_rows[0]["day_1_rain_mm"] == "0.0"
    assert rain_rows[0]["day_2_rain_mm"] == "0.5"
    assert rain_rows[0]["label_day_1"] == "03-04 Wed"

    assert sun_rows[0]["day_1_sunrise"] == ""
    assert sun_rows[0]["day_1_sunset"] == ""
    assert sun_rows[0]["day_2_sunrise"] == "07:00"
    assert sun_rows[0]["day_2_sunset"] == "18:23"
    assert sun_rows[0]["label_day_2"] == "03-05 Thu"

    assert temp_rows[0]["matched_name"] == "Snowbird"
    assert temp_rows[0]["query"] == "Snowbird, Utah"
    assert temp_rows[0]["day_1_max_c"] == "-1"
    assert temp_rows[0]["day_2_above_0"] == "1"
    assert temp_rows[0]["label_day_2"] == "03-05 Thu"


def test_report_transforms_date_label_fallback_when_date_missing():
    reports = [{"query": "A", "daily": [{"snowfall_cm": 1.0}, {"snowfall_cm": 2.0}]}]
    snow_rows = reports_to_snow_rows(reports, display_days=2)
    assert snow_rows[0]["label_day_1"] == ""
    assert snow_rows[0]["label_day_2"] == ""


def test_sun_rows_fallback_to_iso_strings_when_hhmm_missing():
    reports = [
        {
            "query": "A",
            "daily": [
                {"date": "2026-03-04", "sunrise_iso": "2026-03-04T06:45", "sunset_iso": "2026-03-04T17:55"},
                {"date": "2026-03-05", "sunrise_iso": "bad", "sunset_iso": None},
            ],
        }
    ]
    sun_rows = reports_to_sun_rows(reports, display_days=2)
    assert sun_rows[0]["day_1_sunrise"] == "06:45"
    assert sun_rows[0]["day_1_sunset"] == "17:55"
    assert sun_rows[0]["day_2_sunrise"] == ""
    assert sun_rows[0]["day_2_sunset"] == ""


def test_unknown_highs_have_no_thaw_flag():
    rows = reports_to_temp_rows([{"daily": [{"temperature_max_c": None}, {"temperature_max_c": 0}]}], 3)
    assert [rows[0][f"day_{i}_above_0"] for i in (1, 2, 3)] == ["", "0", ""]
