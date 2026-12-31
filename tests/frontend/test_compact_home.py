import json

from scripts.build_theme_preview import CASES, report_for
from src.web.pipelines.static_site import _home_payload


def test_compact_home_is_smaller_and_preserves_all_daily_readings():
    source = {"reports": [report_for(case, index) for index, case in enumerate(CASES)]}
    packed = _home_payload(source)
    assert len(json.dumps(packed)) < 0.6 * len(json.dumps(source))
    for original, report in zip(source["reports"], packed["reports"]):
        assert original["nearby_airports"]
        assert "nearby_airports" not in report
        for name in ("daily", "past_14d_daily"):
            assert [dict(zip(packed["home_day_fields"], row)) for row in report[name]] == original[name]
