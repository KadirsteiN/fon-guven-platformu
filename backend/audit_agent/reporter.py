"""
TEFAS Audit Agent — UTF-8 JSON ve Markdown Rapor Üreticisi
Dosya: backend/audit_agent/reporter.py
"""

from __future__ import annotations

from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

DEFAULT_REPORT_DIR = Path(__file__).resolve().parent.parent / "reports" / "audit"


def _format_pct_display(raw_pct: Any) -> str:
    """Oran olarak tutulan pct_diff değerini açık yüzde formatına çevirir (ör: 0.04 -> %4.0000)."""
    if raw_pct is None or str(raw_pct).strip() == "":
        return "-"
    try:
        ratio = Decimal(str(raw_pct))
        pct_val = (ratio * Decimal("100")).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
        return f"%{pct_val}"
    except (InvalidOperation, ValueError):
        return str(raw_pct)


def render_markdown_report(report_data: Dict[str, Any]) -> str:
    run = report_data["run"]
    findings: List[Dict[str, Any]] = report_data["findings"]
    canary = run.get("canary_summary") or {}
    counts = run.get("summary") or {}

    lines: List[str] = [
        f"# TEFAS Bağımsız Denetim Raporu — `{run['report_id']}`",
        "",
        f"- **Durum:** `{run['status']}`",
        f"- **Pencere (Window):** `{run['window_label']}`",
        f"- **Hedef Tarih:** `{run.get('target_date') or 'Otomatik'}`",
        f"- **Başlangıç (UTC):** `{run['started_at']}`",
        f"- **Bitiş (UTC):** `{run.get('finished_at') or '-'}`",
        f"- **Taranan / Toplam Fon:** `{run['processed_funds']} / {run['total_funds']}`",
        "",
        "## Özet Sayaçlar",
        "",
        "| Metrik | Adet |",
        "| --- | ---: |",
        f"| OK (Tam Uyumlu) | {run.get('ok_count', 0)} |",
        f"| Sorunlu / Uyarılı | {run.get('issue_count', 0)} |",
        f"| CRITICAL | {run.get('critical_count', 0)} |",
        f"| HIGH | {run.get('high_count', 0)} |",
        f"| MEDIUM | {run.get('medium_count', 0)} |",
        f"| LOW | {run.get('low_count', 0)} |",
        f"| INFO | {run.get('info_count', 0)} |",
        "",
    ]

    if canary:
        lines.extend(
            [
                "## Kanarya Kontrolü",
                "",
                f"- **Sonuç:** `{canary.get('status', '-')}`",
                f"- **Başarılı / Toplam:** `{canary.get('ok_count', 0)} / {canary.get('total', 0)}`",
                f"- **Bloklu:** `{canary.get('blocked_count', 0)}`",
                "",
            ]
        )

    cls_counts = counts.get("classifications") or {}
    if cls_counts:
        lines.extend(["## Hata Sınıfı Dağılımı", "", "| Sınıf | Adet |", "| --- | ---: |"])
        for tag, cnt in sorted(cls_counts.items(), key=lambda kv: (-kv[1], kv[0])):
            lines.append(f"| `{tag}` | {cnt} |")
        lines.append("")

    lines.extend(
        [
            "## Bulgular (Önem Sırasına Göre)",
            "",
            "> **Not:** `Abs Fark (TL)` mutlak fiyat farkını, `Yüzde Fark (%)` ise `(|fark| / tefas_fiyat) × 100` yüzdesini gösterir. (JSON içinde `pct_diff` oran olarak, `pct_diff_percent` ise `%` formatında yer alır.)",
            "",
            "| Fon | Önem | Etiketler | TEFAS Fiyat (Tarih) | DB Fiyat (Tarih) | API Fiyat (Tarih) | Abs Fark (TL) | Yüzde Fark (%) |",
            "| --- | --- | --- | --- | --- | --- | ---: | ---: |",
        ]
    )

    if not findings:
        lines.append("| - | - | - | - | - | - | - | - |")
    else:
        for f in findings:
            tags_str = ", ".join(f.get("classifications") or [f.get("primary_classification", "")])
            tefas_str = f"{f.get('tefas_price') or '-'} ({f.get('tefas_date') or '-'})"
            db_str = f"{f.get('db_price') or '-'} ({f.get('db_date') or '-'})"
            api_str = f"{f.get('api_price') or '-'} ({f.get('api_date') or '-'})"
            lines.append(
                f"| `{f['fund_code']}` | **{f['severity']}** | `{tags_str}` | {tefas_str} | {db_str} | {api_str} | "
                f"{f.get('abs_diff') or '-'} | {_format_pct_display(f.get('pct_diff'))} |"
            )

    issues = [f for f in findings if (f.get("classifications") or []) != ["OK"]]
    if issues:
        lines.extend(["", "## Sorunlu Fon Detayları ve Nedenler", ""])
        for f in issues:
            lines.append(f"### `{f['fund_code']}` — {f['severity']} (`{f.get('primary_classification')}`)")
            for reason in f.get("reasons") or []:
                lines.append(f"- {reason}")
            lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def write_audit_reports(
    report_data: Dict[str, Any],
    *,
    output_dir: Optional[Path] = None,
) -> Tuple[Path, Path]:
    """
    UTF-8 kodlamalı JSON ve Markdown rapor dosyalarını yazar.
    Dönüş: (json_path, md_path)
    """
    target_dir = Path(output_dir) if output_dir else DEFAULT_REPORT_DIR
    target_dir.mkdir(parents=True, exist_ok=True)
    report_id = report_data["run"]["report_id"]

    json_path = target_dir / f"audit_{report_id}.json"
    md_path = target_dir / f"audit_{report_id}.md"

    json_path.write_text(
        json.dumps(report_data, ensure_ascii=False, indent=2, default=str),
        encoding="utf-8",
    )
    md_path.write_text(render_markdown_report(report_data), encoding="utf-8")
    return json_path, md_path
