"""Cut a paper's first figure out of its PDF, for papers whose arXiv HTML version has no usable image.

That happens when arXiv's HTML converter could not convert the paper's images, when the figure is
drawn in TikZ, or when the paper has no HTML version at all.

The figure is found by its caption ("Fig. 1:", "Figure 2." ...) on the first pages: the graphics
right above the caption, grown upwards for as long as they touch, plus the labels drawn among them.
If no captioned figure is found, the largest image on the first pages is taken. The region is
rendered as a JPEG.

Needs PyMuPDF (pip install pymupdf).
"""
from __future__ import annotations

import re

CAPTION_RX = re.compile(r"^\s*fig(?:ure|\.)?\s*\d+\s*[:.|]", re.I)
MAX_PAGES = 6       # look for the figure on the first pages only
GAP = 28.0          # pt: graphics closer than this to the figure belong to it
BELOW_GAP = 70.0    # pt: the figure ends at most this far above its caption
MAX_PX = (800, 600)  # largest size of the JPEG
JPEG_QUALITY = 80


def cut(pdf: bytes) -> bytes | None:
    """Return the first figure of the PDF as JPEG bytes, or None if none is found."""
    import pymupdf

    doc = pymupdf.open(stream=pdf, filetype="pdf")
    try:
        pages = list(doc.pages(0, min(MAX_PAGES, doc.page_count)))
        for finder in (_captioned_figure, _largest_image):
            for page in pages:
                r = finder(page)
                if r is not None:
                    zoom = min(MAX_PX[0] / r.width, MAX_PX[1] / r.height, 3.0)
                    pix = page.get_pixmap(clip=r, dpi=int(72 * zoom))
                    return pix.tobytes(output="jpg", jpg_quality=JPEG_QUALITY)
        return None
    finally:
        doc.close()


def _column(cap, page_rect) -> tuple[float, float]:
    """The horizontal span a caption's figure lives in: the full page or one column."""
    w = page_rect.width
    if cap.width > 0.55 * w:
        return 0.0, w
    return (0.0, w / 2 + 6) if (cap.x0 + cap.x1) / 2 < w / 2 else (w / 2 - 6, w)


def _captioned_figure(page):
    import pymupdf

    blocks = [b for b in page.get_text("blocks") if b[6] == 0]
    caps = [pymupdf.Rect(b[:4]) for b in blocks if CAPTION_RX.match(b[4])]
    if not caps:
        return None
    w, h = page.rect.width, page.rect.height
    images = [pymupdf.Rect(i["bbox"]) & page.rect for i in page.get_image_info()]
    drawings = [pymupdf.Rect(d["rect"]) & page.rect for d in page.get_drawings()
                if not (d["rect"].width > 0.9 * w and d["rect"].height < 3)]  # not page rules
    gfx = [g for g in images + drawings if not g.is_empty]
    text = [(pymupdf.Rect(b[:4]), b[4].strip()) for b in blocks if not CAPTION_RX.match(b[4])]
    labels = [r for r, s in text if len(s) < 120]
    prose = [r for r, s in text if len(s) >= 120]
    # Text that belongs to the page, not to a figure: a paragraph, an author list, an affiliation
    # block. Vector figures draw boxes around their own text; this text has no drawing on it.
    outside = [r for r, s in text if (len(s) >= 100 or s.count("\n") >= 2)
               and not any(d.intersects(r) for d in drawings)]
    for cap in caps:
        x0, x1 = _column(cap, page.rect)

        def inside(r, cap=cap, x0=x0, x1=x1):
            return r.x1 > x0 + 2 and r.x0 < x1 - 2 and r.y1 <= cap.y0 + 3

        # An image can reach past what it shows: one that runs into page text is left out.
        cand = [g for g in gfx if inside(g) and not any(t.intersects(g) for t in outside)]
        # The figure ends above its caption, maybe with a row of labels in between, never with prose.
        first = [g for g in cand if g.y1 >= cap.y0 - BELOW_GAP
                 and not any(inside(p) and p.y0 >= g.y1 - 2 for p in prose)]
        if not first:
            continue
        region = pymupdf.Rect(max(first, key=lambda g: g.y1))
        grown = True
        while grown:  # grow upwards through graphics that touch the region
            grown = False
            for g in cand:
                if (g.y1 >= region.y0 - GAP and g.y0 < region.y0 - 0.5) or (
                        g.intersects(region) and not region.contains(g)):
                    region |= g
                    grown = True
        for t in labels:  # labels among the graphics, and short headings right above them
            if not inside(t) or (t.y0 < region.y0 and any(t.intersects(o) for o in outside)):
                continue
            if t.y0 >= region.y0 - 1 or (t.y0 >= region.y0 - 14 and t.width < 0.3 * region.width):
                region |= t
        clip = pymupdf.Rect(x0, 0, x1, cap.y0 - 1)
        region &= clip
        if region.height < 40 or region.width * region.height < 0.025 * w * h:
            continue
        return (region + (-3, -3, 3, 0)) & clip
    return None


def _largest_image(page):
    import pymupdf

    best = None
    for i in page.get_image_info():
        r = pymupdf.Rect(i["bbox"]) & page.rect
        if r.is_empty or r.width < 120 or r.height < 60:
            continue
        if best is None or r.width * r.height > best.width * best.height:
            best = r
    if best is not None and best.width * best.height >= 0.04 * page.rect.width * page.rect.height:
        return best
    return None
