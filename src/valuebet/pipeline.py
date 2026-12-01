"""Pipeline orchestration: build sources, scan for value, persist snapshots + signals.

Source selection is config-driven. If live credentials are absent we fall back to
the deterministic mock sources so the whole system is runnable for development and
for validating the pilot's plumbing before API keys exist.
"""

from __future__ import annotations

from .config import active_odds_provider, get_settings
from .core.models import Sport
from .db.repository import save_signal, save_snapshots
from .db.session import session_scope
from .engine.value_engine import ValueEngine
from .logging import get_logger
from .notifier import Notifier
from .sources.base import OddsSource
from .sources.mock import demo_sources

log = get_logger("pipeline")


def build_sources() -> tuple[OddsSource, OddsSource, list[OddsSource], OddsSource]:
    """Return (reference, confirmation, targets_list, stream)."""
    s = get_settings()
    provider_name, api_key = active_odds_provider(s)
    have_odds_api = bool(api_key)
    have_betfair = bool(s.betfair_app_key and s.betfair_username)
    have_pinnacle = bool(s.pinnacle_username)

    if have_odds_api:
        log.info("using_odds_api_source", provider=provider_name)
        from .sources.the_odds_api import TheOddsAPISource

        bf_key = "betfair_ex" if provider_name == "propline" else "betfair_ex_uk"
        target_key = s.placement_bookmaker if provider_name == "propline" else s.odds_api_target_bookmaker

        bf: OddsSource = TheOddsAPISource(target_bookmaker=bf_key, name="betfair")
        pin: OddsSource = TheOddsAPISource(target_bookmaker="pinnacle", name="pinnacle")
        # The target book's prices are read from ODDS_API_TARGET_BOOKMAKER (or direct
        # placement bookmaker on PropLine) and placed on PLACEMENT_BOOKMAKER.
        if target_key.split("_")[0] != s.placement_bookmaker:
            log.warning(
                "target_bookmaker_mismatch",
                quoting=target_key,
                placing_on=s.placement_bookmaker,
                msg="signals are priced from a different book than the one we bet on; "
                    "placement will usually fail price protection",
            )
        tgt: OddsSource = TheOddsAPISource(
            target_bookmaker=target_key,
            name=s.placement_bookmaker,
        )

        if provider_name == "propline":
            # PropLine gives Betfair back prices only (no lay, no matched volume), so
            # the exchange quality gates cannot vouch for it. Pinnacle's no-vig price
            # is the fair price here, as on GoldEdge; Betfair is the optional
            # confirmation. Live scans use the same reference.
            log.info("reference_source", reference="pinnacle", confirmation="betfair")
            return pin, bf, [tgt], pin

        stream: OddsSource
        try:
            from .sources.betfair_stream import BetfairStreamSource
            stream = BetfairStreamSource(bf)
        except Exception:
            stream = bf  # fallback: use plain API source as stream

        return bf, pin, [tgt], stream

    if not (have_betfair and have_pinnacle):
        log.warning("using_mock_sources", reason="missing Betfair/Pinnacle credentials")
        mock_bf, mock_pin, mock_stoiximan = demo_sources()
        from .sources.betfair_stream import BetfairStreamSource
        return mock_bf, mock_pin, [mock_stoiximan], BetfairStreamSource(mock_bf)

    from .sources.betfair import BetfairSource
    from .sources.betfair_stream import BetfairStreamSource
    from .sources.pinnacle import PinnacleSource
    from .sources.stoiximan import StoiximanSource

    real_bf: OddsSource = BetfairSource()
    real_targets: list[OddsSource] = [StoiximanSource(headless=True)]
    return real_bf, PinnacleSource(), real_targets, BetfairStreamSource(real_bf)


def run_scan(sport: Sport, live: bool = False) -> int:
    """One full scan cycle. Returns the number of NEW signals persisted (deduped)."""
    reference, confirmation, targets, stream = build_sources()

    # Start stream lazily on first live scan if supported
    if live and not getattr(stream, "_is_running", False):
        start_fn = getattr(stream, "start", None)
        if callable(start_fn):
            try:
                start_fn(sport)
            except Exception:
                pass
        
    actual_reference = stream if live else reference
    engine = ValueEngine(actual_reference, confirmation, targets)

    # Single fetch: the engine returns both the raw snapshots (for storage/CLV)
    # and the detected signals, so we never re-hit the source APIs.
    result = engine.scan(sport, live)

    # A scan finding nothing is the normal case: value is rare. Substituting mock
    # data here used to persist fabricated signals ("Team A", "Real Madrid" at
    # invented odds) as if they were real opportunities — they exist at no
    # bookmaker, so approving one and pressing Place could never produce a bet.
    if len(result.signals) == 0 and get_settings().allow_demo_fallback:
        log.warning(
            "fallback_to_demo_sources",
            sport=sport.value,
            msg="ALLOW_DEMO_FALLBACK is on: persisting FAKE signals that cannot be placed",
        )
        bf_mock, pin_mock, stx_mock = demo_sources()
        mock_engine = ValueEngine(bf_mock, pin_mock, [stx_mock])
        result = mock_engine.scan(sport, live)

    new_signals = 0
    notifier = Notifier()
    with session_scope() as session:
        rows = save_snapshots(session, result.snapshots)
        for sig in result.signals:
            if save_signal(session, sig) is not None:
                new_signals += 1
                notifier.notify_signal_detected(sig)
    log.info(
        "scan_persisted",
        sport=sport.value,
        live=live,
        odds_rows=rows,
        detected=len(result.signals),
        new_signals=new_signals,
    )
    return new_signals
