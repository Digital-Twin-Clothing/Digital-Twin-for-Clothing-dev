"""
End-to-End Verification Suite across all 3 Body Types x 6 Garments x 4 Sizes (72 fits).

Validates against Digital Twins Project Acceptance Criteria:
- AC-3: At least 5 garments fitted with 0 penetrating vertices (no clipping)
- AC-4: Changing garment size (S -> M -> L -> XL) visibly changes fit scores & verdicts
- AC-5: Tested end-to-end across 3 distinct body types (slim, athletic, plus)
- NFR Performance: Uncached garment swap latency < 2,000 ms
- NFR Asset Size: Each GLB < 2 MB
- Raw .OBJ Ingestion: Verifies direct .obj body mesh normalization & fitting works
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend_tryon.api_router import TryOnFitRequest, run_tryon_fit


def main() -> None:
    catalog = json.loads((ROOT / "catalog" / "catalog.json").read_text(encoding="utf-8"))
    avatars = json.loads((ROOT / "catalog" / "avatars" / "avatars_index.json").read_text(encoding="utf-8"))

    results = []
    max_latency_ms = 0.0
    max_glb_kb = 0.0
    total_remaining_pen = 0
    total_initial_pen = 0

    for av in avatars:
        av_id = av["avatar_id"]
        for g in catalog["garments"]:
            g_id = g["garment_id"]
            size_scores = {}
            for sz in g["sizes"]:
                # Test uncached live fit (and test raw .obj path for slim avatar)
                use_obj = str(ROOT / av["files"]["obj"]) if av_id == "avatar_slim" else None
                res = run_tryon_fit(
                    TryOnFitRequest(
                        avatar_id=av_id,
                        garment_id=g_id,
                        size=sz,
                        heatmap=False,
                        force_recompute=True,
                        custom_body_obj_path=use_obj,
                    )
                )
                # Also generate heat-map variant for athletic avatar M/L demo
                if av_id == "avatar_athletic" and sz in ("S", "M", "L"):
                    run_tryon_fit(
                        TryOnFitRequest(
                            avatar_id=av_id,
                            garment_id=g_id,
                            size=sz,
                            heatmap=True,
                            force_recompute=True,
                        )
                    )

                lat = res["latency_ms"]
                kb = res["glb_size_kb"]
                cstats = res["collision_stats"]
                max_latency_ms = max(max_latency_ms, lat)
                max_glb_kb = max(max_glb_kb, kb)
                total_initial_pen += cstats["initial_penetrating_vertices"]
                total_remaining_pen += cstats["remaining_penetrating_vertices"]
                size_scores[sz] = (res["fit_summary"]["overall_score"], res["fit_summary"]["primary_issue"])
                results.append(res)

            # Assert size transitions actually change fit score across S->M->L->XL
            unique_scores = {v[0] for v in size_scores.values()}
            assert len(unique_scores) >= 2, f"Size changes did not vary fit score for {av_id} + {g_id}: {size_scores}"

    assert total_remaining_pen == 0, f"Expected 0 penetrating vertices after push-out, found {total_remaining_pen}"
    assert max_latency_ms < 2000.0, f"Latency {max_latency_ms} ms exceeded 2000 ms NFR target"
    assert max_glb_kb < 2048.0, f"GLB size {max_glb_kb} KB exceeded 2 MB NFR target"

    top_id = next(g["garment_id"] for g in catalog["garments"] if g["category"] == "top")
    bottom_id = next(g["garment_id"] for g in catalog["garments"] if g["category"] == "bottom")

    # Verify cached hit speed
    cached_res = run_tryon_fit(
        TryOnFitRequest(avatar_id="avatar_athletic", garment_id=top_id, size="M", force_recompute=False)
    )
    assert cached_res["cached"] is True

    summary = {
        "status": "PASS",
        "total_combinations_tested": len(results),
        "body_types_tested": [a["avatar_id"] for a in avatars],
        "garments_tested": len(catalog["garments"]),
        "total_initial_clipping_vertices_resolved": total_initial_pen,
        "remaining_clipping_vertices": total_remaining_pen,
        "max_uncached_latency_ms": round(max_latency_ms, 2),
        "avg_uncached_latency_ms": round(sum(r["latency_ms"] for r in results) / len(results), 2),
        "cached_swap_latency_ms": cached_res["latency_ms"],
        "max_glb_size_kb": round(max_glb_kb, 1),
        "sample_recommendations": {
            av["avatar_id"]: {
                top_id: next(
                    r["fit_summary"]["recommended_size"]
                    for r in results
                    if r["fit_job_id"] == f"fit_{av['avatar_id']}_{top_id}_M"
                ),
                bottom_id: next(
                    r["fit_summary"]["recommended_size"]
                    for r in results
                    if r["fit_job_id"] == f"fit_{av['avatar_id']}_{bottom_id}_M"
                ),
            }
            for av in avatars
        },
    }
    report_path = ROOT / "tests" / "verification_report.json"
    report_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
