"""Rebuild the vector logo after changing the checkout SVG.

Run from project root with reportlab and svglib installed. No order data.
"""
from base64 import b64encode
from io import BytesIO
from pathlib import Path
import sys

sys.path.insert(0, str(Path('.cache/invoice-tools').resolve()))
from reportlab.graphics import renderPDF
from reportlab.pdfgen.canvas import Canvas
from svglib.svglib import svg2rlg

art = svg2rlg('public/assets/brand/posloker.svg')
data = BytesIO()
page = Canvas(data, pagesize=(art.width, art.height), invariant=True, pageCompression=1)
renderPDF.draw(art, page, 0, 0)
page.save()
Path('src/invoice-logo.mjs').write_text(
    '// Generated from public/assets/brand/posloker.svg by scripts/build-invoice-logo.py\n'
    + "export default '" + b64encode(data.getvalue()).decode('ascii') + "';\n",
    encoding='ascii',
)
